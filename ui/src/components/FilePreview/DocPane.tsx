import { t } from '@shared/i18n'
import { Text, useMantineColorScheme } from '@mantine/core'
import DocViewer, {
    DocViewerRenderers,
    MSDocRenderer
} from '@iamjariwala/react-doc-viewer'
import '@iamjariwala/react-doc-viewer/dist/index.css'
import type { FileInfo } from '@shared/files'
import { fileUrl } from '@renderer/lib/web-bridge'
import { previewType } from '@renderer/lib/preview'
import classes from './FilePreview.module.css'

/* The Microsoft viewer would send the file to the internet; ours stay here. */
const RENDERERS = DocViewerRenderers.filter((one) => one !== MSDocRenderer)

/** The file itself, opened by the viewer. */
export default function DocPane({ file }: { file: FileInfo }): React.JSX.Element {
    const { colorScheme } = useMantineColorScheme()
    const fileType = previewType(file.name)

    if (!fileType) {
        return <Text c="dimmed">{t('This file cannot be previewed.')}</Text>
    }

    return (
        <div className={classes.pane}>
            <DocViewer
                documents={[{ uri: fileUrl(file.resolved), fileType, fileName: file.name }]}
                pluginRenderers={RENDERERS}
                config={{ header: { disableHeader: true }, themeMode: colorScheme }}
            />
        </div>
    )
}
