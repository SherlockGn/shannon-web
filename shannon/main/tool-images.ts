import { createHash } from 'crypto'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { ToolImage } from '@shared/session-events'
import { appDirectory } from './app-directory'
import { logWarn } from './log'

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024

/* The types a browser shows safely in an <img>. SVG is left out: opened on its
   own it is a document that runs script. */
const EXTENSIONS: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp'
}

const IMAGE_ID = /^[a-f0-9]{64}$/

interface MediaBlock {
    type?: string
    text?: string
    media_type?: string
    data?: string
    source?: {
        type?: string
        media_type?: string
        data?: string
    }
}

function imagesDirectory(): string {
    const directory = join(appDirectory(), 'images')
    mkdirSync(directory, { recursive: true })
    return directory
}

function sniffMediaType(data: string): string | null {
    if (data.startsWith('iVBORw0KGgo')) return 'image/png'
    if (data.startsWith('/9j/')) return 'image/jpeg'
    if (data.startsWith('R0lGOD')) return 'image/gif'
    if (data.startsWith('UklGR')) return 'image/webp'
    return null
}

/* Saved once under the hash of its bytes, so events and transcripts carry an
   id rather than megabytes of base64, and the same picture is one file. */
function storeImage(block: MediaBlock): ToolImage | null {
    const data = block.source?.data ?? block.data
    if (typeof data !== 'string' || data.length === 0 || data.length > MAX_IMAGE_BASE64) return null

    const declared = block.source?.media_type ?? block.media_type
    const mediaType = declared && EXTENSIONS[declared] ? declared : sniffMediaType(data)
    if (!mediaType) return null

    const bytes = Buffer.from(data, 'base64')
    const id = createHash('sha256').update(bytes).digest('hex')
    const path = join(imagesDirectory(), `${id}.${EXTENSIONS[mediaType]}`)

    try {
        if (!existsSync(path)) writeFileSync(path, bytes)
    } catch (error) {
        logWarn('image.saveFailed', { id, message: String(error) })
        return null
    }

    return { id, mediaType }
}

/** Where a stored image is, for the server to send. Null for an unknown id. */
export function findImage(id: string): { path: string; mediaType: string } | null {
    if (!IMAGE_ID.test(id)) return null

    for (const [mediaType, extension] of Object.entries(EXTENSIONS)) {
        const path = join(imagesDirectory(), `${id}.${extension}`)
        if (existsSync(path)) return { path, mediaType }
    }
    return null
}

// A tool result can carry images next to its text. Splitting them lets the
// transcript render the picture instead of a bare "[image]" placeholder.
export function splitToolResult(content: unknown): { text: string; images: ToolImage[] } {
    if (typeof content === 'string') return { text: content, images: [] }
    if (!Array.isArray(content)) return { text: '', images: [] }

    const images: ToolImage[] = []
    const parts: string[] = []

    for (const block of content as MediaBlock[]) {
        if (!block) continue

        if (block.type === 'image') {
            const image = storeImage(block)
            if (image) {
                images.push(image)
                continue
            }
        }

        parts.push(block.type === 'text' ? (block.text ?? '') : `[${block.type}]`)
    }

    return { text: parts.join('\n'), images }
}
