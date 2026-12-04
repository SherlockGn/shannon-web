import type { ToolImage } from '@shared/session-events'

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024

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

function sniffMediaType(data: string): string {
    if (data.startsWith('iVBORw0KGgo')) return 'image/png'
    if (data.startsWith('/9j/')) return 'image/jpeg'
    if (data.startsWith('R0lGOD')) return 'image/gif'
    if (data.startsWith('UklGR')) return 'image/webp'
    return 'image/png'
}

function imageFromBlock(block: MediaBlock): ToolImage | null {
    const source = block.source
    const data = source?.data ?? block.data
    if (typeof data !== 'string' || data.length === 0) return null
    if (data.length > MAX_IMAGE_BASE64) return null

    const mediaType = source?.media_type ?? block.media_type ?? sniffMediaType(data)
    return { mediaType, data }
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
            const image = imageFromBlock(block)
            if (image) {
                images.push(image)
                continue
            }
        }

        parts.push(block.type === 'text' ? (block.text ?? '') : `[${block.type}]`)
    }

    return { text: parts.join('\n'), images }
}
