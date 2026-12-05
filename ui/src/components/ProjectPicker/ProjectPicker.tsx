import { t } from '@shared/i18n'
import { useState } from 'react'
import { Button, Modal, Text } from '@mantine/core'
import { IconFolder } from '@tabler/icons-react'
import { FolderBrowser } from './FolderBrowser'
import classes from './ProjectPicker.module.css'

export interface ProjectFolder {
    path: string
    name: string
    lastActive: number
}

export function ProjectPicker({
    cwd,
    folders,
    onChoose
}: {
    cwd: string
    folders: ProjectFolder[]
    onChoose: (path: string) => void
}): React.JSX.Element {
    const [isOpen, setIsOpen] = useState(false)
    const [isBrowsing, setIsBrowsing] = useState(false)

    const close = (): void => {
        setIsOpen(false)
        setIsBrowsing(false)
    }

    return (
        <>
            <button type="button" className={classes.trigger} onClick={() => setIsOpen(true)}>
                <IconFolder size={15} stroke={1.6} className={classes.triggerIcon} />
                <span className={classes.triggerPath}>{cwd}</span>
            </button>

            <Modal
                opened={isOpen}
                onClose={close}
                title={t('Project folder')}
                centered
                size="lg"
                portalProps={{ target: '#root' }}
                lockScroll={false}
                classNames={{ content: classes.modal, title: classes.modalTitle }}
            >
                {isBrowsing ? (
                    <FolderBrowser
                        start={cwd}
                        onBack={() => setIsBrowsing(false)}
                        onChoose={(path) => {
                            onChoose(path)
                            close()
                        }}
                    />
                ) : (
                    <>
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
                                            close()
                                        }}
                                    >
                                        <span className={classes.rowName}>{folder.name}</span>
                                        <span className={classes.rowPath}>{folder.path}</span>
                                    </button>
                                ))
                            )}
                        </div>

                        <Button
                            variant="subtle"
                            color="neutral"
                            size="xs"
                            fullWidth
                            leftSection={<IconFolder size={14} stroke={1.6} />}
                            onClick={() => setIsBrowsing(true)}
                        >
                            {t('Browse for a folder…')}
                        </Button>
                    </>
                )}
            </Modal>
        </>
    )
}
