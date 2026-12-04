import { getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { logWarn } from './log'


export async function liveMessageIds(
    sessionId: string,
    cwd: string | null
): Promise<Set<string> | null> {
    try {
        const messages = await getSessionMessages(
            sessionId,
            cwd ? { dir: cwd, includeSystemMessages: true } : { includeSystemMessages: true }
        )
        if (messages.length === 0) return null

        const live = new Set<string>()
        for (const message of messages) {
            if (message.uuid) live.add(message.uuid)
        }
        return live.size > 0 ? live : null
    } catch (error) {
        logWarn('session.liveChainUnavailable', { sessionId, message: String(error) })
        return null
    }
}
