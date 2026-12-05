import { t } from '@shared/i18n'
import { useCallback, useEffect, useState } from 'react'
import { Button, Group, Text, TextInput } from '@mantine/core'
import { IconDeviceFloppy, IconFolder } from '@tabler/icons-react'
import type { DirectoryListing } from '@shared/types'
import classes from './ProjectPicker.module.css'

export function FolderBrowser({
    start,
    onChoose,
    onBack
}: {
    start: string
    onChoose: (path: string) => void
    onBack: () => void
}): React.JSX.Element {
    const [listing, setListing] = useState<DirectoryListing | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [typed, setTyped] = useState('')
    /* The root of the machine is not a directory, so it is a level of its own:
       the drives themselves. Reached by going up from a drive root. */
    const [isAtRoot, setIsAtRoot] = useState(false)

    const go = useCallback(async (path: string | null): Promise<void> => {
        setIsLoading(true)
        try {
            const next = await window.api.listDirectories(path)
            setListing(next)
            setTyped(next.path)
            setIsAtRoot(false)
        } finally {
            setIsLoading(false)
        }
    }, [])

    useEffect(() => {
        void go(start || null)
    }, [go, start])

    const drives = listing?.drives ?? []

    if (isAtRoot) {
        return (
            <div className={classes.browser}>
                <div className={classes.list}>
                    {drives.map((drive) => (
                        <button
                            key={drive}
                            type="button"
                            className={classes.folderRow}
                            onClick={() => void go(drive)}
                        >
                            <IconDeviceFloppy size={15} stroke={1.6} className={classes.folderIcon} />
                            <span className={classes.rowName}>{drive}</span>
                        </button>
                    ))}
                </div>

                <Group justify="flex-end" gap="xs">
                    <Button variant="subtle" color="neutral" size="xs" onClick={onBack}>
                        {t('Back')}
                    </Button>
                </Group>
            </div>
        )
    }

    return (
        <div className={classes.browser}>
            <TextInput
                size="xs"
                value={typed}
                onChange={(event) => setTyped(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    void go(typed)
                }}
                placeholder={t('Type a path…')}
                classNames={{ input: classes.browserPath }}
            />

            <div className={classes.list}>
                {listing?.parent ? (
                    <button
                        type="button"
                        className={classes.row}
                        onClick={() => void go(listing.parent)}
                    >
                        <span className={classes.rowPath}>{listing.parent}</span>
                    </button>
                ) : (
                    <button type="button" className={classes.row} onClick={() => setIsAtRoot(true)}>
                        <span className={classes.rowName}>{t('Drives')}</span>
                    </button>
                )}

                {listing?.directories.map((directory) => (
                    <button
                        key={directory.path}
                        type="button"
                        className={classes.folderRow}
                        onClick={() => void go(directory.path)}
                    >
                        <IconFolder size={15} stroke={1.6} className={classes.folderIcon} />
                        <span className={classes.rowName}>{directory.name}</span>
                    </button>
                ))}

                {!isLoading && listing?.directories.length === 0 && (
                    <Text className={classes.empty}>{t('No subfolders here.')}</Text>
                )}
            </div>

            <Group justify="space-between" gap="xs">
                <Button variant="subtle" color="neutral" size="xs" onClick={onBack}>
                    {t('Back')}
                </Button>
                <Button
                    size="xs"
                    disabled={!listing}
                    onClick={() => listing && onChoose(listing.path)}
                >
                    {t('Use this folder')}
                </Button>
            </Group>
        </div>
    )
}
