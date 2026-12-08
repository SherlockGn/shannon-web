import { t } from '@shared/i18n'
import { useCallback } from 'react'
import { notifications } from '@mantine/notifications'
import { ATTACHMENT_MAX_BYTES, type Attachment } from '@shared/attachments'
import { useKeptState } from '@renderer/hooks/useKeptState'

const THUMBNAIL_PX = 128

export interface DraftAttachment extends Attachment {
    preview?: string
}

function isImage(file: File): boolean {
    return file.type.startsWith('image/')
}

async function thumbnail(file: File): Promise<string | undefined> {
    if (!isImage(file)) return undefined

    return new Promise((resolve) => {
        const reader = new FileReader()
        reader.onerror = () => resolve(undefined)
        reader.onload = () => {
            const image = new Image()
            image.onerror = () => resolve(undefined)
            image.onload = () => {
                const scale = Math.min(1, THUMBNAIL_PX / Math.max(image.width, image.height))
                const canvas = document.createElement('canvas')
                canvas.width = Math.max(1, Math.round(image.width * scale))
                canvas.height = Math.max(1, Math.round(image.height * scale))

                const context = canvas.getContext('2d')
                if (!context) return resolve(undefined)
                context.drawImage(image, 0, 0, canvas.width, canvas.height)

                resolve(canvas.toDataURL('image/jpeg', 0.75))
            }
            image.src = String(reader.result)
        }
        reader.readAsDataURL(file)
    })
}

export function useAttachments(sessionKey: string): {
    attachments: DraftAttachment[]
    add: (files: readonly File[]) => Promise<void>
    remove: (path: string) => void
    clear: () => void
} {
    const [attachments, setAttachments] = useKeptState<DraftAttachment[]>(
        'attachments:' + sessionKey,
        []
    )

    const add = useCallback(
        async (files: readonly File[]): Promise<void> => {
            const added = await Promise.all(
                files.map(async (file): Promise<DraftAttachment | null> => {
                    const preview = await thumbnail(file)
                    const path = window.api.attachments.pathForFile(file)

                    if (path) return { path, name: file.name, image: isImage(file), preview }
                    if (file.size > ATTACHMENT_MAX_BYTES) {
                        notifications.show({
                            color: 'red',
                            message: t('{0} is larger than 10 MB, so it was not attached.', {
                                0: file.name
                            })
                        })
                        return null
                    }

                    const bytes = new Uint8Array(await file.arrayBuffer())
                    if (isImage(file)) {
                        const saved = await window.api.attachments.saveImage(file.type, bytes)
                        if (saved) return { ...saved, preview }
                    }
                    const saved = await window.api.attachments.saveFile(file.name, bytes)
                    return saved ? { ...saved, preview } : null
                })
            )

            const staged = added.filter((one): one is DraftAttachment => one !== null)

            setAttachments((current) => {
                const known = new Set(current.map((one) => one.path))
                return [...current, ...staged.filter((one) => !known.has(one.path))]
            })
        },
        [setAttachments]
    )

    const remove = useCallback(
        (path: string): void => {
            setAttachments((current) => current.filter((one) => one.path !== path))
        },
        [setAttachments]
    )

    const clear = useCallback((): void => setAttachments([]), [setAttachments])

    return { attachments, add, remove, clear }
}

export function withMentions(text: string, attachments: readonly Attachment[]): string {
    if (attachments.length === 0) return text

    // An image is handed over as a mention, so the model gets the picture itself; any
    // other file is handed over as its path alone, and the model reads it when it needs it.
    const mentions = attachments
        .filter((one) => one.image !== false)
        .map((one) => `@"${one.path}"`)
        .join(' ')
    const paths = attachments
        .filter((one) => one.image === false)
        .map((one) => one.path)
        .join('\n')
    const refs = [paths, mentions].filter(Boolean).join('\n')

    return text.trim() ? `${refs}\n\n${text}` : refs
}

export function splitMentions(prompt: string): { paths: string[]; text: string } {
    const paths: string[] = []
    let index = 0

    const mention = /^@"([^"]+)"\s*/
    for (;;) {
        const found = mention.exec(prompt.slice(index))
        if (!found) break
        paths.push(found[1])
        index += found[0].length
    }

    if (paths.length === 0) return { paths: [], text: prompt }
    return { paths, text: prompt.slice(index) }
}
