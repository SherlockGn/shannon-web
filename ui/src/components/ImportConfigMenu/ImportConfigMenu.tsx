import { t } from '@shared/i18n'
import { Button, Menu, Text } from '@mantine/core'
import { IconFileImport } from '@tabler/icons-react'

export interface ImportConfigItem {
    id: string
    label: string
    detail: string
}

export function ImportConfigMenu({
    items,
    onImport
}: {
    items: ImportConfigItem[]
    onImport: (id: string) => void
}): React.JSX.Element {
    return (
        <Menu withinPortal position="bottom-start" width={340}>
            <Menu.Target>
                <Button
                    variant="transparent"
                    color="gray"
                    size="compact-xs"
                    fz="xs"
                    w="fit-content"
                    px={4}
                    leftSection={<IconFileImport size={12} stroke={1.7} />}
                    disabled={items.length === 0}
                    title={
                        items.length === 0
                            ? t('No other session has this configured')
                            : t('Import from another session')
                    }
                >
                    {t('Import from another session')}
                </Button>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>{t("Replaces this conversation's settings")}</Menu.Label>
                {items.map((item) => (
                    <Menu.Item key={item.id} onClick={() => onImport(item.id)}>
                        <div>
                            <Text size="sm" lineClamp={1}>
                                {item.label}
                            </Text>
                            <Text size="xs" c="dimmed" lineClamp={1}>
                                {item.detail}
                            </Text>
                        </div>
                    </Menu.Item>
                ))}
            </Menu.Dropdown>
        </Menu>
    )
}
