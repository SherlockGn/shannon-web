import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import {
    ATTACHMENT_MAX_BYTES,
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
        return { path, name, image: true }
    } catch (error) {
        logWarn('attachment.saveFailed', { name, message: String(error) })
        return null
    }
}

// A file that is not an image is kept as it is; the model reads it by its path.
export function saveAttachedFile(name: string, bytes: Uint8Array): Attachment | null {
    if (bytes.byteLength > ATTACHMENT_MAX_BYTES) {
        logWarn('attachment.rejected', { name, bytes: bytes.byteLength })
        return null
    }

    const safe = name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120)
    const extension = /\.([A-Za-z0-9]{1,10})$/.exec(safe)?.[0] ?? ''
    const stored = `file-${randomUUID().slice(0, 8)}${extension}`
    const path = join(attachmentDirectory(), stored)

    try {
        writeFileSync(path, bytes)
        log('attachment.saved', { name: safe, bytes: bytes.byteLength })
        return { path, name: safe, image: false }
    } catch (error) {
        logWarn('attachment.saveFailed', { name: safe, message: String(error) })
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
