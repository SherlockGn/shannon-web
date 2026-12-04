import type { SlashCommand } from '@shared/session-events'

export function matchCommands(commands: SlashCommand[], query: string): SlashCommand[] {
    const needle = query.trim().toLowerCase()
    if (needle === '') return commands

    const tiers: SlashCommand[][] = [[], [], [], []]

    for (const command of commands) {
        const name = command.name.toLowerCase()
        const aliases = (command.aliases ?? []).map((one) => one.toLowerCase())

        if (name.startsWith(needle)) tiers[0].push(command)
        else if (aliases.some((one) => one.startsWith(needle))) tiers[1].push(command)
        else if (name.includes(needle)) tiers[2].push(command)
        else if (command.description.toLowerCase().includes(needle)) tiers[3].push(command)
    }

    return tiers.flat()
}
