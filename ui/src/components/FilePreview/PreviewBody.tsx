import { t } from '@shared/i18n'
import { Suspense, lazy } from 'react'
import { Loader, Text } from '@mantine/core'
import type { FileInfo } from '@shared/files'
import { previewKind } from '@renderer/lib/preview'
import { MarkdownPane } from './MarkdownPane'
import { TextPane } from './TextPane'

/* The document viewer is megabytes; it arrives when a document needs it. */
const DocPane = lazy(() => import('./DocPane'))

/** The file itself, shown by the way its kind asks for. */
export function PreviewBody({ file }: { file: FileInfo }): React.JSX.Element {
    const kind = previewKind(file.name)

    if (kind === null) return <Text c="dimmed">{t('This file cannot be previewed.')}</Text>
    if (kind === 'markdown') return <MarkdownPane file={file} />
    if (kind !== 'doc') return <TextPane file={file} />

    return (
        <Suspense fallback={<Loader size="sm" />}>
            <DocPane file={file} />
        </Suspense>
    )
}
