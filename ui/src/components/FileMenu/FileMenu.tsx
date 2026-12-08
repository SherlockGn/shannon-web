import { t } from '@shared/i18n'
import type { ReactElement } from 'react'
import { Menu } from '@mantine/core'
import { IconDownload, IconExternalLink, IconEye } from '@tabler/icons-react'
import type { FileInfo } from '@shared/files'
import { fileUrl } from '@renderer/lib/web-bridge'
import { openPreview, previewInNewWindow, canPreview } from '@renderer/lib/preview'

/** Takes the file away, without leaving the page. */
export function downloadFile(file: FileInfo): void {
    const anchor = document.createElement('a')
    anchor.href = fileUrl(file.resolved)
    anchor.download = file.name
    anchor.click()
}

/**
 * What a file opens on a right click, or on a long press on a phone: the two
 * things one does with a file, taken away or looked at.
 */
export function FileMenu({
    file,
    children
}: {
    file: FileInfo
    children: ReactElement
}): React.JSX.Element {
    const viewable = canPreview(file)

    return (
        <Menu radius="md" shadow="md" width={170} position="bottom-start">
            <Menu.ContextMenu>{children}</Menu.ContextMenu>
            <Menu.Dropdown>
                <Menu.Item
                    leftSection={<IconDownload size={15} stroke={1.7} />}
                    onClick={() => downloadFile(file)}
                >
                    {t('Download')}
                </Menu.Item>
                <Menu.Item
                    leftSection={<IconEye size={15} stroke={1.7} />}
                    disabled={!viewable}
                    onClick={() => openPreview(file)}
                >
                    {t('Preview')}
                </Menu.Item>
                <Menu.Item
                    leftSection={<IconExternalLink size={15} stroke={1.7} />}
                    disabled={!viewable}
                    onClick={() => previewInNewWindow(file)}
                >
                    {t('Preview in new window')}
                </Menu.Item>
            </Menu.Dropdown>
        </Menu>
    )
}
