import { t } from '@shared/i18n'
import { Button, Text } from '@mantine/core'
import type { McpServer } from '@shared/session-events'
import { SidePane } from '@renderer/components/SidePane'
import classes from './StatusPanes.module.css'

export function McpPane({
    servers,
    onClose,
    onReconnect,
    onToggle
}: {
    servers: McpServer[] | null
    onClose: () => void
    onReconnect: (name: string) => void
    onToggle: (name: string, enabled: boolean) => void
}): React.JSX.Element {
    return (
        <SidePane title={t('MCP servers')} onClose={onClose}>
            {servers === null ? (
                <Text className={classes.empty}>
                    {t(
                        'Send a message to start this session, and its MCP servers will be listed here.'
                    )}
                </Text>
            ) : servers.length === 0 ? (
                <Text className={classes.empty}>{t('No MCP servers are configured.')}</Text>
            ) : (
                <div className={classes.list}>
                    {servers.map((server) => (
                        <div key={server.name} className={classes.row}>
                            <div className={classes.rowHead}>
                                <span
                                    className={classes.dot}
                                    data-status={server.status}
                                    aria-hidden
                                />
                                <Text component="span" className={classes.name}>
                                    {server.name}
                                </Text>

                                <Text component="span" className={classes.state}>
                                    {server.status === 'connected'
                                        ? server.toolCount === undefined
                                            ? ''
                                            : `${server.toolCount} tool${server.toolCount === 1 ? '' : 's'}`
                                        : server.status}
                                </Text>
                            </div>

                            {server.scope && server.status === 'connected' && (
                                <Text className={classes.detail}>{server.scope}</Text>
                            )}
                            {server.error && <Text className={classes.error}>{server.error}</Text>}

                            <div className={classes.actions}>
                                {server.status !== 'disabled' && (
                                    <Button
                                        variant="default"
                                        size="compact-xs"
                                        onClick={() => onReconnect(server.name)}
                                    >
                                        {t('Reconnect')}
                                    </Button>
                                )}
                                <Button
                                    variant="default"
                                    size="compact-xs"
                                    onClick={() =>
                                        onToggle(server.name, server.status === 'disabled')
                                    }
                                >
                                    {server.status === 'disabled' ? t('Enable') : t('Disable')}
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </SidePane>
    )
}
