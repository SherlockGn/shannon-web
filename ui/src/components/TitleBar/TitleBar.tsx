import { t } from '@shared/i18n'
import { useState } from 'react'
import { ActionIcon, Tooltip } from '@mantine/core'
import { IconArchive, IconLayoutSidebar, IconRefresh, IconSettings } from '@tabler/icons-react'
import type { UpdateState } from '@shared/settings'
import classes from './TitleBar.module.css'

function updateBadge(state: UpdateState, onAction: () => void): React.ReactNode {
    switch (state.phase) {
        case 'available':
            return (
                <button
                    type="button"
                    className={classes.updateBadge}
                    data-phase="available"
                    onClick={onAction}
                    title={t('Version {0} available — click to download', { 0: state.version })}
                >
                    {t('Update')}
                </button>
            )

        case 'downloading':
            return (
                <span className={classes.updateBadge} data-phase="downloading" title={state.detail}>
                    Updating…
                </span>
            )

        case 'ready':
            return (
                <button
                    type="button"
                    className={classes.updateBadge}
                    data-phase="ready"
                    onClick={onAction}
                    title={t('Version {0} ready — click to restart', { 0: state.version })}
                >
                    {t('Restart to update')}
                </button>
            )

        case 'error':
            return (
                <button
                    type="button"
                    className={classes.updateBadge}
                    data-phase="error"
                    onClick={onAction}
                    title={state.message}
                >
                    {t('Update failed — retry')}
                </button>
            )

        default:
            return null
    }
}

export function TitleBar({
    isMaximized,
    isViewingSettings,
    isViewingArchive,
    onToggleSidebar,
    onOpenSettings,
    onOpenArchive,
    updateState,
    onUpdateAction
}: {
    isMaximized: boolean
    isViewingSettings: boolean
    isViewingArchive: boolean
    onToggleSidebar: () => void
    onOpenSettings: () => void
    onOpenArchive: () => void
    updateState: UpdateState
    onUpdateAction: () => void
}): React.JSX.Element {
    const [isTipSilenced, silenceTip] = useState(false)

    return (
        <div className={classes.bar}>
            <div className={classes.lead}>
                <Tooltip
                    label={t('Toggle sidebar')}
                    openDelay={500}
                    disabled={isTipSilenced}
                >
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="md"
                        radius={8}
                        className={classes.sidebarToggle}
                        onClick={() => {
                            silenceTip(true)
                            onToggleSidebar()
                        }}
                        onMouseLeave={() => silenceTip(false)}
                        aria-label={t('Toggle sidebar')}
                    >
                        <IconLayoutSidebar size={18} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>

                <Tooltip label={t('Settings')} openDelay={500}>
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="md"
                        radius={8}
                        className={classes.leadAction}
                        data-active={isViewingSettings || undefined}
                        onClick={onOpenSettings}
                        aria-label={t('Settings')}
                    >
                        <IconSettings size={18} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>

                <Tooltip label={t('Archived sessions')} openDelay={500}>
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="md"
                        radius={8}
                        className={classes.leadAction}
                        data-active={isViewingArchive || undefined}
                        onClick={onOpenArchive}
                        aria-label={t('Archived sessions')}
                    >
                        <IconArchive size={18} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>

                {window.api.isBrowser && (
                    <Tooltip label={t('Reload page')} openDelay={500}>
                        <ActionIcon
                            variant="subtle"
                            color="neutral"
                            size="md"
                            radius={8}
                            className={classes.leadAction}
                            onClick={() => window.location.reload()}
                            aria-label={t('Reload page')}
                        >
                            <IconRefresh size={18} stroke={1.6} />
                        </ActionIcon>
                    </Tooltip>
                )}

                {updateBadge(updateState, onUpdateAction)}
            </div>

            <div className={classes.controls}>
                <button
                    type="button"
                    className={classes.control}
                    onClick={() => window.api.window.minimize()}
                    aria-label={t('Minimise')}
                >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
                    </svg>
                </button>

                <button
                    type="button"
                    className={classes.control}
                    onClick={() => window.api.window.toggleMaximize()}
                    aria-label={isMaximized ? t('Restore') : t('Maximise')}
                >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                        {isMaximized ? (
                            <>
                                <path
                                    d="M2.5 0.5h7v7"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1"
                                />
                                <rect
                                    x="0.5"
                                    y="2.5"
                                    width="7"
                                    height="7"
                                    rx="1"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1"
                                />
                            </>
                        ) : (
                            <rect
                                x="0.5"
                                y="0.5"
                                width="9"
                                height="9"
                                rx="1"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1"
                            />
                        )}
                    </svg>
                </button>

                <button
                    type="button"
                    className={`${classes.control} ${classes.close}`}
                    onClick={() => window.api.window.close()}
                    aria-label={t('Close')}
                >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" />
                    </svg>
                </button>
            </div>
        </div>
    )
}
