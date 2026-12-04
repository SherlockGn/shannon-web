import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import {
    ATTACHMENT_TTL_MS,
    IMAGE_EXTENSIONS,
    IMAGE_MEDIA_TYPES,
    type Attachment,
    type ImageMediaType
} from '@shared/attachments'
import { appDirectory } from './app-directory'
import { log, logWarn } from './log'

function attachmentDirectory(): string {
    const path = join(appDirectory(), 'cache', 'attachments')
    mkdirSync(path, { recursive: true })
    return path
}

export function saveClipboardImage(mediaType: string, bytes: Uint8Array): Attachment | null {
    if (!(IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
        logWarn('attachment.rejected', { mediaType, bytes: bytes.byteLength })
        return null
    }

    const extension = IMAGE_EXTENSIONS[mediaType as ImageMediaType]
    const name = `paste-${randomUUID().slice(0, 8)}.${extension}`
    const path = join(attachmentDirectory(), name)

    try {
        writeFileSync(path, bytes)
        log('attachment.saved', { name, bytes: bytes.byteLength })
        return { path, name }
    } catch (error) {
        logWarn('attachment.saveFailed', { name, message: String(error) })
        return null
    }
}

export function sweepAttachments(): void {
    const directory = attachmentDirectory()
    const cutoff = Date.now() - ATTACHMENT_TTL_MS
    let removed = 0

    try {
        for (const name of readdirSync(directory)) {
            const path = join(directory, name)
            try {
                if (statSync(path).mtimeMs >= cutoff) continue
                rmSync(path)
                removed++
            } catch {
            }
        }
    } catch (error) {
        logWarn('attachment.sweepFailed', { message: String(error) })
        return
    }

    if (removed > 0) log('attachment.swept', { removed })
}
