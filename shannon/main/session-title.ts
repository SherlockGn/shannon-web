import { query } from '@anthropic-ai/claude-agent-sdk'
import { listSessions, transcriptPath } from './indexer'
import { resolveClaudeBinary } from './sdk-options'
import { readTranscript } from './transcript-reader'

const TAIL_BYTES = 512 * 1024
const RECENT_PROMPTS = 5
const PROMPT_CHARS = 600

// Asks Claude for a short name from the first prompt and the most recent ones.
export async function generateTitle(
    projectId: string,
    sessionId: string,
    cwd: string
): Promise<string> {
    const session = (await listSessions(projectId)).find((one) => one.id === sessionId)
    const read = await readTranscript(transcriptPath(projectId, sessionId), {
        tailBytes: TAIL_BYTES
    })
    const recent = read.events
        .flatMap((event) => (event.kind === 'userPrompt' ? [event.text] : []))
        .slice(-RECENT_PROMPTS)
    const prompts = [...new Set([session?.firstPrompt, ...recent])]
        .filter((text): text is string => Boolean(text?.trim()))
        .map((text) => text.trim().slice(0, PROMPT_CHARS))
    if (prompts.length === 0) throw new Error('This session has no prompts to name it by.')

    const claudeBinary = resolveClaudeBinary()
    if (!claudeBinary) {
        throw new Error('Claude Code was not found. Install it, or put `claude` on PATH.')
    }

    const ask = [
        'Name this coding session in at most six words, from what the user asked:',
        '',
        ...prompts.map((text) => `- ${text}`),
        '',
        'Reply with the name only.'
    ].join('\n')

    let reply = ''
    for await (const message of query({
        prompt: ask,
        options: {
            cwd,
            pathToClaudeCodeExecutable: claudeBinary,
            systemPrompt: 'You name coding sessions. Reply with a short title and nothing else.',
            tools: [],
            // The user's settings carry auth, env and model; their hooks and
            // MCP servers have no business running for a one-turn name.
            settingSources: ['user'],
            settings: { disableAllHooks: true },
            strictMcpConfig: true,
            maxTurns: 1,
            persistSession: false
        }
    })) {
        if (message.type !== 'result') continue
        if (message.subtype !== 'success' || message.is_error) {
            throw new Error('Claude could not name this session.')
        }
        reply = message.result
    }

    const title = (reply.trim().split('\n')[0] ?? '').replace(/^["'“”]+|["'“”.]+$/g, '').trim()
    if (!title) throw new Error('Claude could not name this session.')
    return title
}
