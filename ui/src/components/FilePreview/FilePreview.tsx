import { t } from '@shared/i18n'
import { Modal } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { closePreview, usePreviewTarget } from '@renderer/lib/preview'
import { MOBILE_MEDIA_QUERY } from '@renderer/lib/mobile'
import { PreviewBody } from './PreviewBody'
import classes from './FilePreview.module.css'

/** The file being looked at, in a window of its own. */
export function FilePreview(): React.JSX.Element {
    const file = usePreviewTarget()
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)

    return (
        <Modal
            opened={file !== null}
            onClose={closePreview}
            title={file ? t('Preview {0}', { 0: file.name }) : ''}
            size="xl"
            fullScreen={isMobile}
            classNames={{ content: classes.content, body: classes.body }}
        >
            {file && <PreviewBody key={file.resolved} file={file} />}
        </Modal>
    )
}
