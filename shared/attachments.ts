
export interface Attachment {
    path: string

    name: string

    /** False for a file that is not an image; it is handed to the model as a plain path. */
    image: boolean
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

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

export const AttachmentChannel = {
    saveImage: 'attachment:save-image',
    saveFile: 'attachment:save-file'
} as const
