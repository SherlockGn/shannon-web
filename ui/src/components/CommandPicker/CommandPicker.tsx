import { t } from '@shared/i18n'
import { useEffect, useRef } from 'react'
import { Text } from '@mantine/core'
import type { SlashCommand } from '@shared/session-events'
import classes from './CommandPicker.module.css'

interface CommandPickerProps {
    commands: SlashCommand[]
    highlighted: number
    onHighlight: (index: number) => void
    onChoose: (command: SlashCommand) => void
}

export function CommandPicker({
    commands,
    highlighted,
    onHighlight,
    onChoose
}: CommandPickerProps): React.JSX.Element {
    const list = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const row = list.current?.querySelector<HTMLElement>('[data-highlighted]')
        row?.scrollIntoView({ block: 'nearest' })
    }, [highlighted])

    return (
        <div className={classes.panel} ref={list} role="listbox" aria-label={t('Slash commands')}>
            {commands.map((command, index) => (
                <button
                    key={command.name}
                    type="button"
                    role="option"
                    aria-selected={index === highlighted}
                    data-highlighted={index === highlighted || undefined}
                    className={classes.row}
                    onMouseDown={(event) => {
                        event.preventDefault()
                        onChoose(command)
                    }}
                    onMouseMove={() => onHighlight(index)}
                >
                    <Text component="span" className={classes.name}>
                        /{command.name}
                    </Text>
                    {command.argumentHint && (
                        <Text component="span" className={classes.hint}>
                            {command.argumentHint}
                        </Text>
                    )}
                    <Text component="span" className={classes.description}>
                        {firstLine(command.description)}
                    </Text>
                </button>
            ))}
        </div>
    )
}

function firstLine(description: string): string {
    return description.split('\n')[0]
}
