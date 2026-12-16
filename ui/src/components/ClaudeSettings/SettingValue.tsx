import { t } from '@shared/i18n'
import { Table } from '@mantine/core'
import classes from './ClaudeSettingsDialog.module.css'

type JsonObject = Record<string, unknown>

const isObject = (value: unknown): value is JsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** A bold tick, drawn to match the cross. */
function TickGlyph(): React.JSX.Element {
    return (
        <svg viewBox="0 0 10 10" fill="none" aria-hidden>
            <polyline
                points="1.4,5.4 4,8 8.6,2.6"
                stroke="currentColor"
                strokeWidth={2.8}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    )
}

/** A bold cross, drawn to match the tick. */
function CrossGlyph(): React.JSX.Element {
    return (
        <svg viewBox="0 0 10 10" fill="none" aria-hidden>
            <line x1="2.2" y1="2.2" x2="7.8" y2="7.8" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" />
            <line x1="7.8" y1="2.2" x2="2.2" y2="7.8" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" />
        </svg>
    )
}

/** A setting's value drawn by its type, read-only: booleans as checkboxes, lists and objects as tables. */
export function SettingValue({ value }: { value: unknown }): React.JSX.Element {
    if (typeof value === 'boolean') {
        // Both states are the same block: a tick for on, a cross for off.
        return (
            <span className={classes.boolean} role="img" aria-label={String(value)}>
                {value ? <TickGlyph /> : <CrossGlyph />}
            </span>
        )
    }

    if (value === null || value === undefined) {
        return <span className={classes.muted}>null</span>
    }

    if (Array.isArray(value)) {
        if (value.length === 0) return <span className={classes.muted}>{t('Empty')}</span>

        // A list of objects reads as one row per object and one column per key.
        if (value.every(isObject)) {
            const columns = [...new Set(value.flatMap((item) => Object.keys(item)))]
            return (
                <SettingTable head={columns}>
                    {value.map((item, row) => (
                        <Table.Tr key={row}>
                            {columns.map((column) => (
                                <Table.Td key={column}>
                                    {column in item && <SettingValue value={item[column]} />}
                                </Table.Td>
                            ))}
                        </Table.Tr>
                    ))}
                </SettingTable>
            )
        }

        return (
            <SettingTable>
                {value.map((item, row) => (
                    <Table.Tr key={row}>
                        <Table.Td>
                            <SettingValue value={item} />
                        </Table.Td>
                    </Table.Tr>
                ))}
            </SettingTable>
        )
    }

    if (isObject(value)) {
        const entries = Object.entries(value)
        if (entries.length === 0) return <span className={classes.muted}>{t('Empty')}</span>

        return (
            <SettingTable>
                {entries.map(([key, item]) => (
                    <Table.Tr key={key}>
                        <Table.Td className={classes.cellKey}>{key}</Table.Td>
                        <Table.Td>
                            <SettingValue value={item} />
                        </Table.Td>
                    </Table.Tr>
                ))}
            </SettingTable>
        )
    }

    return <span className={classes.text}>{String(value)}</span>
}

function SettingTable({
    head,
    children
}: {
    head?: string[]
    children: React.ReactNode
}): React.JSX.Element {
    return (
        <Table
            className={classes.table}
            withTableBorder
            withColumnBorders
            verticalSpacing={3}
            horizontalSpacing={8}
        >
            {head && (
                <Table.Thead>
                    <Table.Tr>
                        {head.map((column) => (
                            <Table.Th key={column}>{column}</Table.Th>
                        ))}
                    </Table.Tr>
                </Table.Thead>
            )}
            <Table.Tbody>{children}</Table.Tbody>
        </Table>
    )
}
