import { t } from '@shared/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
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
    const [failure, setFailure] = useState<string | null>(null)
    // Only the latest request may land: a slow listing must not replace a newer one.
    const latest = useRef(0)

    const go = useCallback(async (path: string | null): Promise<void> => {
        const request = ++latest.current
        setIsLoading(true)
        try {
            const next = await window.api.listDirectories(path)
            if (request !== latest.current) return
            setListing(next)
            setTyped(next.path)
            setIsAtRoot(false)
            setFailure(null)
        } catch (error) {
            if (request === latest.current) setFailure(String(error))
        } finally {
            if (request === latest.current) setIsLoading(false)
        }
    }, [])

    useEffect(() => {
        void go(start || null)
    }, [go, start])

    const drives = listing?.drives ?? []

    const problem =
        failure ??
        (listing?.error === 'missing'
            ? t('That folder does not exist.')
            : listing?.error === 'not-a-folder'
              ? t('That path is not a folder.')
              : listing?.error === 'denied'
                ? t('You do not have access to that folder.')
                : listing?.error === 'unreadable'
                  ? t('That folder could not be read.')
                  : null)

    // A path typed but not yet opened with Enter is not the one on screen.
    const canUse = listing !== null && !problem && typed.trim() === listing.path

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

                {problem && <Text className={classes.empty}>{problem}</Text>}

                {!isLoading && !problem && listing?.directories.length === 0 && (
                    <Text className={classes.empty}>{t('No subfolders here.')}</Text>
                )}
            </div>

            <Group justify="space-between" gap="xs">
                <Button variant="subtle" color="neutral" size="xs" onClick={onBack}>
                    {t('Back')}
                </Button>
                <Button
                    size="xs"
                    disabled={!canUse}
                    onClick={() => listing && onChoose(listing.path)}
                >
                    {t('Use this folder')}
                </Button>
            </Group>
        </div>
    )
}
