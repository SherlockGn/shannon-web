/** A file on the machine, as the browser may download it. */
export interface FileInfo {
    /** The path as it was written. */
    path: string

    /** The path on disk, with ~ and relative paths resolved. */
    resolved: string

    name: string

    size: number
}

export const FileChannel = {
    check: 'file:check'
} as const
