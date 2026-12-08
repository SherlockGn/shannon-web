import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { Button, Text } from '@mantine/core'
import type { CurrentBuild, UpdateState } from '@shared/update'
import { reloadAfterRestart } from '@renderer/lib/web-bridge'
import classes from './SettingsPage.module.css'

/** The latest release against this build: its state, Check now, and Update and restart. */
export function SoftwareUpdate(): React.JSX.Element {
    const [state, setState] = useState<UpdateState>({ phase: 'idle' })
    const [failure, setFailure] = useState<string | null>(null)
    const [current, setCurrent] = useState<CurrentBuild | null>(null)

    useEffect(() => {
        void window.api.update.current().then(setCurrent)
    }, [])

    const check = (): void => {
        setFailure(null)
        setState({ phase: 'checking' })
        window.api.update
            .check()
            .then(setState)
            .catch((error: unknown) => {
                setState({ phase: 'idle' })
                setFailure(String(error))
            })
    }

    const apply = (): void => {
        setFailure(null)
        setState({ phase: 'applying' })
        window.api.update
            .apply()
            .then(() => reloadAfterRestart())
            .catch((error: unknown) =>
                setFailure(error instanceof Error ? error.message : String(error))
            )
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
                  ? t('Build {0} is available.', { 0: state.commit })
                  : state.phase === 'applying'
                    ? t('Updating… the page reloads when the server is back.')
                    : state.phase === 'unavailable'
                      ? state.reason
                      : state.message

    return (
        <div className={classes.row} style={{ alignItems: 'center' }}>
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
                <Text component="span" className={classes.description}>
                    {status}
                </Text>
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

            {state.phase === 'available' ? (
                <Button size="xs" onClick={apply}>
                    {t('Update and restart')}
                </Button>
            ) : (
                <Button
                    size="xs"
                    variant="default"
                    loading={state.phase === 'checking' || state.phase === 'applying'}
                    onClick={check}
                >
                    {t('Check now')}
                </Button>
            )}
        </div>
    )
}
