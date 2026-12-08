import { t } from '@shared/i18n'
import { Loader, Text } from '@mantine/core'
import type { FileInfo } from '@shared/files'
import { CodeBlock } from '@renderer/components/Markdown/CodeBlock'
import { previewLanguage } from '@renderer/lib/preview'
import { useFileText } from './useFileText'
import classes from './FilePreview.module.css'

/** A text file, as it is written: code highlighted, everything else kept as lines. */
export function TextPane({ file }: { file: FileInfo }): React.JSX.Element {
    const { text, failed } = useFileText(file)

    if (failed) return <Text c="dimmed">{t('This file cannot be previewed.')}</Text>
    if (text === null) return <Loader size="sm" />

    const language = previewLanguage(file.name)
    if (language) {
        return (
            <div className={classes.pane}>
                <CodeBlock code={text} language={language} />
            </div>
        )
    }

    return <pre className={classes.plain}>{text}</pre>
}
