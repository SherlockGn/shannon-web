import { NumberInput, Stack, Switch, TextInput } from '@mantine/core'
import type { PluginConfigField } from '@shared/plugins'

export type PluginConfigValues = Record<string, string | number | boolean>

/** The value a field shows: the saved one, else the plugin's default, else empty. */
function fieldValue(
    field: PluginConfigField,
    values: PluginConfigValues,
    key: string
): string | number | boolean {
    return (
        values[key] ??
        field.default ??
        (field.type === 'number' ? 0 : field.type === 'boolean' ? false : '')
    )
}

/** A form for a plugin's `metadata.config`, one control per option. */
export function PluginConfigFields({
    fields,
    values,
    onChange
}: {
    fields: Record<string, PluginConfigField>
    values: PluginConfigValues
    onChange: (next: PluginConfigValues) => void
}): React.JSX.Element {
    return (
        <Stack gap="sm">
            {Object.entries(fields).map(([key, field]) => {
                const label = field.title ?? key
                const value = fieldValue(field, values, key)
                const set = (next: string | number | boolean): void =>
                    onChange({ ...values, [key]: next })

                if (field.type === 'boolean') {
                    return (
                        <Switch
                            key={key}
                            label={label}
                            description={field.description}
                            checked={value === true}
                            onChange={(event) => set(event.currentTarget.checked)}
                        />
                    )
                }
                if (field.type === 'number') {
                    return (
                        <NumberInput
                            key={key}
                            label={label}
                            description={field.description}
                            value={typeof value === 'number' ? value : Number(value)}
                            onChange={(next) => set(typeof next === 'number' ? next : Number(next))}
                        />
                    )
                }
                return (
                    <TextInput
                        key={key}
                        label={label}
                        description={field.description}
                        value={String(value)}
                        onChange={(event) => set(event.currentTarget.value)}
                    />
                )
            })}
        </Stack>
    )
}
