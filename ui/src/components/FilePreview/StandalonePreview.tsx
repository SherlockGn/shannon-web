import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { Loader, Text } from '@mantine/core'
import type { FileInfo } from '@shared/files'
import { PreviewBody } from './PreviewBody'
import classes from './FilePreview.module.css'

/** The page a file opens in on “Preview in new window”. */
export function StandalonePreview(): React.JSX.Element {
    const path = new URLSearchParams(window.location.search).get('preview') ?? ''
    const [file, setFile] = useState<FileInfo | null>(null)
    const [missing, setMissing] = useState(false)

    useEffect(() => {
        if (!path) {
            setMissing(true)
            return
        }
        let isStale = false
        window.api.files
            .check([path], null)
            .then((files) => {
                if (isStale) return
                if (files[0]) setFile(files[0])
                else setMissing(true)
            })
            .catch(() => !isStale && setMissing(true))
        return () => {
            isStale = true
        }
    }, [path])

    useEffect(() => {
        if (file) document.title = file.name
    }, [file])

    return (
        <div className={classes.page}>
            {file ? (
                <PreviewBody key={file.resolved} file={file} />
            ) : missing ? (
                <Text c="dimmed">{t('This file cannot be previewed.')}</Text>
            ) : (
                <Loader size="sm" />
            )}
        </div>
    )
}
