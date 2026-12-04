
export interface Attachment {
    path: string

    name: string
}

export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const

export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number]

export const IMAGE_EXTENSIONS: Record<ImageMediaType, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp'
}

export const ATTACHMENT_TTL_MS = 7 * 24 * 60 * 60 * 1000

export const AttachmentChannel = {
    saveImage: 'attachment:save-image'
} as const
