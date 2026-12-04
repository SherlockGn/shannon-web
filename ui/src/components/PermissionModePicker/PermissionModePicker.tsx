import { t } from '@shared/i18n'
import { Menu } from '@mantine/core'
import {
    IconAlertTriangle,
    IconCheck,
    IconHandStop,
    IconMap,
    IconPencilCheck
} from '@tabler/icons-react'
import type { PermissionMode } from '@shared/session-events'
import classes from './PermissionModePicker.module.css'

interface ModeChoice {
    value: PermissionMode
    label: string
    description: string
    icon: typeof IconHandStop
    isDangerous?: boolean
}

const MODES: ModeChoice[] = [
    {
        value: 'default',
        label: t('Manual'),
        description: t('Reads only'),
        icon: IconHandStop
    },
    {
        value: 'acceptEdits',
        label: t('Accept edits'),
        description: t('Reads, file edits, and common filesystem commands'),
        icon: IconPencilCheck
    },
    {
        value: 'plan',
        label: t('Plan mode'),
        description: t('Reads, plus classifier-approved commands'),
        icon: IconMap
    },
    {
        value: 'bypassPermissions',
        label: t('Bypass permissions'),
        description: t('Everything. Isolated containers and VMs only'),
        icon: IconAlertTriangle,
        isDangerous: true
    }
]

export function PermissionModePicker({
    mode,
    onChange
}: {
    mode: PermissionMode | null
    onChange: (mode: PermissionMode) => void
}): React.JSX.Element {
    const active = MODES.find((one) => one.value === mode) ?? MODES[0]
    const ActiveIcon = active.icon

    return (
        <Menu
            position="top-start"
            offset={6}
            radius="md"
            width={330}
            withinPortal
            classNames={{ dropdown: classes.dropdown }}
        >
            <Menu.Target>
                <button
                    type="button"
                    className={classes.trigger}
                    data-dangerous={active.isDangerous || undefined}
                    aria-label={t('Change what Claude may do without asking')}
                >
                    <ActiveIcon size={14} stroke={1.7} />
                    <span className={classes.label}>{active.label}</span>
                </button>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>{t('What runs without asking')}</Menu.Label>
                {MODES.map((choice) => {
                    const Icon = choice.icon
                    const isActive = choice.value === active.value
                    return (
                        <Menu.Item
                            key={choice.value}
                            onClick={() => onChange(choice.value)}
                            data-dangerous={choice.isDangerous || undefined}
                            className={classes.item}
                        >
                            <span className={classes.row}>
                                <Icon size={16} stroke={1.7} className={classes.itemIcon} />
                                <span className={classes.itemName}>{choice.label}</span>
                                {isActive && (
                                    <IconCheck
                                        size={15}
                                        stroke={2.2}
                                        className={classes.itemCheck}
                                    />
                                )}
                                <span className={classes.itemDescription}>
                                    {choice.description}
                                </span>
                            </span>
                        </Menu.Item>
                    )
                })}
            </Menu.Dropdown>
        </Menu>
    )
}
