import { t } from '@shared/i18n'
import { ActionIcon, Text, Tooltip } from '@mantine/core'
import { IconChevronLeft, IconRefresh, IconX } from '@tabler/icons-react'
import classes from './SidePane.module.css'

interface SidePaneProps {
    title: string
    subtitle?: string
    onBack?: () => void
    onRefresh?: () => void
    isRefreshing?: boolean
    onClose: () => void
    flush?: boolean
    children: React.ReactNode
}

export function SidePane({
    title,
    subtitle,
    onBack,
    onRefresh,
    isRefreshing,
    onClose,
    flush,
    children
}: SidePaneProps): React.JSX.Element {
    return (
        <aside className={classes.pane} aria-label={title}>
            <header className={classes.header}>
                {onBack && (
                    <Tooltip label={t('Back')} openDelay={500} position="bottom">
                        <ActionIcon
                            variant="transparent"
                            color="neutral"
                            size="md"
                            className={classes.action}
                            onClick={onBack}
                            aria-label={t('Back')}
                        >
                            <IconChevronLeft size={17} stroke={1.6} />
                        </ActionIcon>
                    </Tooltip>
                )}

                <div className={classes.headerText}>
                    <Text component="h2" className={classes.title}>
                        {title}
                    </Text>
                    {subtitle && (
                        <Text component="span" className={classes.subtitle}>
                            {subtitle}
                        </Text>
                    )}
                </div>

                {onRefresh && (
                    <Tooltip label={t('Refresh')} openDelay={500} position="bottom">
                        <ActionIcon
                            variant="transparent"
                            color="neutral"
                            size="md"
                            className={classes.action}
                            onClick={onRefresh}
                            loading={isRefreshing}
                            aria-label={t('Refresh')}
                        >
                            <IconRefresh size={16} stroke={1.6} />
                        </ActionIcon>
                    </Tooltip>
                )}

                <ActionIcon
                    variant="transparent"
                    color="neutral"
                    size="md"
                    className={classes.action}
                    onClick={onClose}
                    aria-label={t('Close {0}', { 0: title })}
                >
                    <IconX size={17} stroke={1.6} />
                </ActionIcon>
            </header>

            <div className={classes.body} data-flush={flush || undefined}>
                {children}
            </div>
        </aside>
    )
}
