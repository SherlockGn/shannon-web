import { t } from '@shared/i18n'
import { useState } from 'react'
import { Button, Modal, Text } from '@mantine/core'
import { IconFolder, IconFolderOpen } from '@tabler/icons-react'
import classes from './ProjectPicker.module.css'

export interface ProjectFolder {
    path: string
    name: string
    lastActive: number
}

export function ProjectPicker({
    cwd,
    folders,
    onChoose,
    onBrowse
}: {
    cwd: string
    folders: ProjectFolder[]
    onChoose: (path: string) => void
    onBrowse?: () => void
}): React.JSX.Element {
    const [isOpen, setIsOpen] = useState(false)

    return (
        <>
            <button type="button" className={classes.trigger} onClick={() => setIsOpen(true)}>
                <IconFolder size={15} stroke={1.6} className={classes.triggerIcon} />
                <span className={classes.triggerPath}>{cwd}</span>
            </button>

            <Modal
                opened={isOpen}
                onClose={() => setIsOpen(false)}
                title={t('Project folder')}
                centered
                size="lg"
                portalProps={{ target: '#root' }}
                lockScroll={false}
                classNames={{ content: classes.modal, title: classes.modalTitle }}
            >
                <div className={classes.list}>
                    {folders.length === 0 ? (
                        <Text className={classes.empty}>
                            {t('No projects yet. Browse for a folder to start one.')}
                        </Text>
                    ) : (
                        folders.map((folder) => (
                            <button
                                key={folder.path}
                                type="button"
                                className={classes.row}
                                data-current={folder.path === cwd || undefined}
                                onClick={() => {
                                    onChoose(folder.path)
                                    setIsOpen(false)
                                }}
                            >
                                <span className={classes.rowName}>{folder.name}</span>
                                <span className={classes.rowPath}>{folder.path}</span>
                            </button>
                        ))
                    )}
                </div>

                {onBrowse && (
                    <Button
                        className={classes.browse}
                        variant="default"
                        leftSection={<IconFolderOpen size={16} stroke={1.6} />}
                        onClick={() => {
                            setIsOpen(false)
                            onBrowse()
                        }}
                    >
                        {t('Browse…')}
                    </Button>
                )}
            </Modal>
        </>
    )
}
