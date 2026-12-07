import { t } from '@shared/i18n'
import { useState } from 'react'
import { ActionIcon, Tooltip } from '@mantine/core'
import {
    IconArchive,
    IconLayoutSidebar,
    IconPuzzle,
    IconRefresh,
    IconSettings
} from '@tabler/icons-react'
import classes from './TitleBar.module.css'

export function TitleBar({
    isViewingSettings,
    isViewingArchive,
    onToggleSidebar,
    onOpenSettings,
    onOpenArchive,
    isViewingPlugins,
    onOpenPlugins
}: {
    isViewingSettings: boolean
    isViewingArchive: boolean
    onToggleSidebar: () => void
    onOpenSettings: () => void
    onOpenArchive: () => void
    isViewingPlugins: boolean
    onOpenPlugins: () => void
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

                <Tooltip label={t('Plugins')} openDelay={500}>
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="md"
                        radius={8}
                        className={classes.leadAction}
                        data-active={isViewingPlugins || undefined}
                        onClick={onOpenPlugins}
                        aria-label={t('Plugins')}
                    >
                        <IconPuzzle size={18} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>

                {/* An installed web app has no browser chrome, so no reload of its own. */}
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
            </div>
        </div>
    )
}
