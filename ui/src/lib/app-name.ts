export function appName(): string {
    const channel = window.api.channel
    if (!channel) return 'Shannon'

    return `Shannon ${channel.charAt(0).toUpperCase()}${channel.slice(1)}`
}
