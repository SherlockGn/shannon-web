import { t } from '@shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { Button, Text, TextInput, UnstyledButton } from '@mantine/core'
import type { CurrentBuild, UpdateProgress, UpdateState } from '@shared/update'
import { bytes } from '@renderer/lib/format'
import { reloadAfterRestart } from '@renderer/lib/web-bridge'
import classes from './SettingsPage.module.css'

/** The latest release against this build: its state, Check now, and Update and restart. */
export function SoftwareUpdate({
    proxy,
    onProxyChange
}: {
    proxy: string
    onProxyChange: (value: string) => void
}): React.JSX.Element {
    const [state, setState] = useState<UpdateState>({ phase: 'idle' })
    const [failure, setFailure] = useState<string | null>(null)
    const [current, setCurrent] = useState<CurrentBuild | null>(null)
    const [progress, setProgress] = useState<UpdateProgress | null>(null)
    const [forced, setForced] = useState(false)
    const [editingProxy, setEditingProxy] = useState(false)
    // Set when the update was stopped on request, so its ending is not read as a failure.
    const cancelled = useRef(false)

    useEffect(() => {
        void window.api.update.current().then((build) => {
            setCurrent(build)
            // An update that is already running keeps its state over a reload of the page.
            if (!build.applying) return
            setState({ phase: 'applying' })
            setProgress(build.progress)
            void reloadAfterRestart()
        })
    }, [])

    // The download is slow through a proxy, so what has arrived is worth showing.
    useEffect(() => window.api.update.onProgress(setProgress), [])

    // The update that was running has ended without a restart.
    useEffect(
        () =>
            window.api.update.onEnded((ended) => {
                setState(ended.reason === 'cancelled' ? { phase: 'cancelled' } : { phase: 'idle' })
                setProgress(null)
                if (ended.reason === 'failed') setFailure(ended.message ?? '')
            }),
        []
    )

    /*
     * A check made with a modifier held pretends a newer build is out, so the update
     * flow can be tried when there is no release to wait for.
     */
    const pretendNewer = (result: UpdateState): UpdateState => ({
        phase: 'available',
        commit: 'commit' in result ? result.commit : (current?.commit.slice(0, 7) ?? ''),
        publishedAt: 'publishedAt' in result ? result.publishedAt : null
    })

    const check = (pretend: boolean): void => {
        setFailure(null)
        setState({ phase: 'checking' })
        window.api.update
            .check(proxy, pretend)
            .then((result) => {
                setForced(pretend)
                setState(result)
            })
            .catch((error: unknown) => {
                if (pretend) {
                    setForced(true)
                    setState(pretendNewer({ phase: 'idle' }))
                    return
                }
                setState({ phase: 'idle' })
                setFailure(String(error))
            })
    }

    const apply = (): void => {
        setFailure(null)
        setProgress(null)
        cancelled.current = false
        setState({ phase: 'applying' })
        window.api.update
            .apply(proxy, forced)
            .then(() => reloadAfterRestart())
            .catch((error: unknown) => {
                if (cancelled.current) {
                    setState({ phase: 'cancelled' })
                    return
                }
                setState({ phase: 'idle' })
                setFailure(error instanceof Error ? error.message : String(error))
            })
    }

    const cancel = (): void => {
        cancelled.current = true
        void window.api.update.cancel().catch(() => undefined)
    }

    const release = state.phase === 'current' || state.phase === 'available' ? state : null

    const downloading = (): string => {
        if (!progress) return t('Updating… the page reloads when the server is back.')
        if (progress.total > 0) {
            return t('Downloading {0} of {1}. The page reloads when the server is back.', {
                0: bytes(progress.received),
                1: bytes(progress.total)
            })
        }
        return t('Downloaded {0}. The page reloads when the server is back.', {
            0: bytes(progress.received)
        })
    }

    const status =
        state.phase === 'idle'
            ? t('Not checked yet.')
            : state.phase === 'checking'
              ? t('Checking…')
              : state.phase === 'current'
                ? t('Up to date. Last checked {0}.', {
                      0: new Date(state.checkedAt).toLocaleTimeString()
                  })
                : state.phase === 'available'
                  ? t('A newer build is available.')
                  : state.phase === 'applying'
                    ? downloading()
                    : state.phase === 'cancelled'
                      ? t('The update was cancelled.')
                      : state.phase === 'unavailable'
                        ? state.reason
                        : state.message

    return (
        <div className={`${classes.row} ${classes.updateRow}`}>
            <div className={classes.label}>
                <Text component="span" className={classes.name}>
                    {t('Software update')}
                </Text>
                {current && (
                    <Text component="span" className={classes.description}>
                        {current.commit
                            ? t('Current build {0}, built {1}.', {
                                  0: current.commit.slice(0, 7),
                                  1: new Date(current.builtAt).toLocaleString()
                              })
                            : t('This build has no commit stamped.')}
                    </Text>
                )}
                {release && (
                    <Text component="span" className={classes.description}>
                        {release.publishedAt
                            ? t('Latest release on GitHub: {0}, published {1}.', {
                                  0: release.commit,
                                  1: new Date(release.publishedAt).toLocaleString()
                              })
                            : t('Latest release on GitHub: {0}.', { 0: release.commit })}
                    </Text>
                )}
                <Text component="span" className={classes.description}>
                    {status}
                </Text>
                <Text component="span" className={classes.description}>
                    {proxy === '' ? t('No proxy.') : proxy}{' '}
                    <UnstyledButton
                        className={classes.link}
                        onClick={() => setEditingProxy((one) => !one)}
                    >
                        {t('Configure proxy')}
                    </UnstyledButton>
                </Text>
                {editingProxy && (
                    <TextInput
                        className={classes.proxyInput}
                        size="xs"
                        value={proxy}
                        placeholder={t('Proxy address, e.g. https://gh-proxy.com')}
                        onChange={(event) => onProxyChange(event.currentTarget.value)}
                        aria-label={t('Proxy address')}
                    />
                )}
                {state.phase === 'available' && (
                    <Text component="span" className={classes.description}>
                        {t('Running sessions stop and are offered back after the restart.')}
                    </Text>
                )}
                {failure && (
                    <Text component="span" className={classes.description}>
                        {failure}
                    </Text>
                )}
            </div>

            <div className={classes.updateControl}>
                {state.phase === 'available' ? (
                    <Button size="xs" className={classes.updateButton} onClick={apply}>
                        {t('Update and restart')}
                    </Button>
                ) : state.phase === 'applying' ? (
                    <Button
                        size="xs"
                        variant="default"
                        className={classes.updateButton}
                        onClick={cancel}
                    >
                        {t('Cancel')}
                    </Button>
                ) : (
                    <Button
                        size="xs"
                        variant="default"
                        className={classes.updateButton}
                        loading={state.phase === 'checking'}
                        onClick={(event) =>
                            check(
                                event.ctrlKey ||
                                    event.altKey ||
                                    event.metaKey ||
                                    event.shiftKey
                            )
                        }
                    >
                        {t('Check now')}
                    </Button>
                )}
            </div>
        </div>
    )
}
