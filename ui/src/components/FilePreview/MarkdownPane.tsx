import { t } from '@shared/i18n'
import { Loader, Text } from '@mantine/core'
import type { FileInfo } from '@shared/files'
import { Markdown } from '@renderer/components/Markdown'
import { SessionCwdContext } from '@renderer/lib/file-links'
import { useFileText } from './useFileText'
import classes from './FilePreview.module.css'

/** A Markdown file, rendered as the transcript renders it: tables, code and all. */
export function MarkdownPane({ file }: { file: FileInfo }): React.JSX.Element {
    const { text, failed } = useFileText(file)

    if (failed) return <Text c="dimmed">{t('This file cannot be previewed.')}</Text>
    if (text === null) return <Loader size="sm" />

    // Links inside the file resolve against the folder it is in.
    const folder = file.resolved.replace(/[\\/][^\\/]*$/, '')

    return (
        <div className={classes.pane}>
            <div className={classes.markdown}>
                <SessionCwdContext.Provider value={folder}>
                    <Markdown text={text} />
                </SessionCwdContext.Provider>
            </div>
        </div>
    )
}
