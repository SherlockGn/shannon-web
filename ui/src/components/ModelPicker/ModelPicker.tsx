import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { Menu } from '@mantine/core'
import { IconCheck, IconRefresh } from '@tabler/icons-react'
import type { ModelChoice } from '@shared/session-events'
import { humaniseModelId } from '@renderer/lib/model-name'
import classes from './ModelPicker.module.css'
import { useLongPress } from '@renderer/hooks/useLongPress'

interface ModelPickerProps {
    currentModel: string | null
}

function matchModel(models: ModelChoice[], current: string | null): ModelChoice | undefined {
    if (!current) return undefined
    return (
        models.find((model) => model.value === current) ??
        models.find((model) => model.resolvedModel === current && model.value === current) ??
        models.find((model) => model.resolvedModel === current)
    )
}

function triggerLabel(running: ModelChoice | undefined, current: string | null): string {
    if (running) return running.displayName
    if (!current) return t('Model')
    return humaniseModelId(current)
}

export function ModelPicker({ currentModel }: ModelPickerProps): React.JSX.Element | null {
    const [models, setModels] = useState<ModelChoice[]>([])
    const [refreshing, setRefreshing] = useState(false)
    const [menuOpen, setMenuOpen] = useState(false)
    const [menuMode, setMenuMode] = useState<'models' | 'context'>('models')

    const refresh = async (): Promise<void> => {
        if (refreshing) return
        setRefreshing(true)
        try {
            const available = await window.api.session.refreshModels()
            if (available.length > 0) setModels(available)
        } catch {
        } finally {
            setRefreshing(false)
        }
    }

    useEffect(() => {
        let isStale = false
        window.api.session
            .listModels()
            .then((available) => !isStale && setModels(available))
            .catch(() => undefined)
        return () => {
            isStale = true
        }
    }, [currentModel])

    const running = matchModel(models, currentModel)
    const longPress = useLongPress()

    if (models.length < 2) {
        return currentModel ? (
            <Menu withinPortal position="top-start" offset={6} radius="md" width={220}>
                <Menu.ContextMenu>
                    <span {...longPress} className={classes.staticLabel}>
                        <span className={classes.label}>
                            {refreshing ? t('Refreshing…') : triggerLabel(running, currentModel)}
                        </span>
                    </span>
                </Menu.ContextMenu>
                <Menu.Dropdown>
                    <Menu.Item
                        leftSection={<IconRefresh size={14} stroke={1.6} />}
                        onClick={() => void refresh()}
                    >
                        {t('Refresh model list')}
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>
        ) : null
    }

    const choose = (model: ModelChoice): void => {
        void window.api.session.setModel(model.value)
    }

    return (
        <Menu
            opened={menuOpen}
            onChange={setMenuOpen}
            position="top-start"
            offset={6}
            radius="md"
            width={menuMode === 'context' ? 220 : 380}
            withinPortal
            classNames={{ dropdown: classes.dropdown }}
        >
            <Menu.Target>
                <button
                    {...longPress}
                    type="button"
                    className={classes.trigger}
                    onClick={() => setMenuMode('models')}
                    onContextMenu={(event) => {
                        event.preventDefault()
                        setMenuMode('context')
                        setMenuOpen(true)
                    }}
                >
                    <span className={classes.label}>
                        {refreshing ? t('Refreshing…') : triggerLabel(running, currentModel)}
                    </span>
                </button>
            </Menu.Target>

            <Menu.Dropdown
                onContextMenu={(event) => {
                    event.preventDefault()
                    setMenuMode('context')
                }}
            >
                {menuMode === 'context' ? (
                    <Menu.Item
                        leftSection={<IconRefresh size={14} stroke={1.6} />}
                        onClick={() => void refresh()}
                    >
                        {t('Refresh model list')}
                    </Menu.Item>
                ) : (
                    <>
                        {refreshing && <Menu.Label>{t('Refreshing models…')}</Menu.Label>}
                        {models.map((model) => (
                            <Menu.Item key={model.value} onClick={() => choose(model)}>
                                <span className={classes.row}>
                                    <span className={classes.itemName}>{model.displayName}</span>
                                    {model.value === running?.value && (
                                        <IconCheck
                                            size={15}
                                            stroke={2.2}
                                            className={classes.itemCheck}
                                        />
                                    )}
                                    {model.description && (
                                        <span className={classes.itemDescription}>
                                            {model.description}
                                        </span>
                                    )}
                                </span>
                            </Menu.Item>
                        ))}
                    </>
                )}
            </Menu.Dropdown>
        </Menu>
    )
}
