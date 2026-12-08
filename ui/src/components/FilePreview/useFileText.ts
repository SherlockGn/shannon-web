import { useEffect, useState } from 'react'
import type { FileInfo } from '@shared/files'
import { fileUrl } from '@renderer/lib/web-bridge'

/** The file's text, fetched when the file changes. */
export function useFileText(file: FileInfo): { text: string | null; failed: boolean } {
    const [text, setText] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let isStale = false
        setText(null)
        setFailed(false)
        fetch(fileUrl(file.resolved))
            .then((response) => (response.ok ? response.text() : Promise.reject(response.status)))
            .then((body) => !isStale && setText(body))
            .catch(() => !isStale && setFailed(true))
        return () => {
            isStale = true
        }
    }, [file.resolved])

    return { text, failed }
}
