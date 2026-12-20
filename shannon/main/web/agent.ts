import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'http'
import { log } from '../log'
import { onEvents, sendToClient } from './bus'
import { AgentChannel, type AgentAnswer } from '@shared/agent'

const TIMEOUT_MS = 28_000

interface Waiting {
    resolve: (answer: AgentAnswer) => void
    timer: NodeJS.Timeout
}

const waiting = new Map<string, Waiting>()
const agents = new Map<string, AgentInfo>()
let browser: string | undefined

/** What a dialled-in agent can tell us about the machine it runs on. */
export interface AgentInfo {
    id: string
    name: string
    system: string
    user: string
    shell: string
}

/** The agents that have dialled in, with the machine each one runs on. */
export async function agentInfos(): Promise<AgentInfo[]> {
    await Promise.all(
        [...agents.values()].map(async (info) => {
            if (info.name) return
            agents.set(info.id, { ...info, ...(await probeAgent(info.id)) })
        })
    )
    return [...agents.values()]
}

// An agent that says nothing about its machine is asked, once, and the answer is kept.
async function probeAgent(id: string): Promise<AgentInfo> {
    const info: AgentInfo = { id, name: '', system: '', user: '', shell: '' }
    const session = await forwardToAgent(id, 'GET', '/api/exec/session', '', undefined)
    if (session.status === 200) {
        const parsed = parseJson(session.body)
        if (parsed) {
            info.shell = String(parsed.shell ?? '')
            info.user = String(parsed.user ?? '')
        }
    }
    const command = info.shell === 'cmd' ? 'hostname && ver' : 'hostname && uname -sr'
    const run = await forwardToAgent(id, 'POST', '/api/exec', '', JSON.stringify({ command }))
    if (run.status === 200) {
        const parsed = parseJson(run.body)
        const lines = String(parsed?.stdout ?? '')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        info.name = lines[0] ?? ''
        info.system = systemName(lines.slice(1).join(' '))
    }
    return info
}

// The machine answers with whatever its shell knows: "MINGW64_NT-10.0-19045" under
// bash, "Microsoft Windows [Version 10.0.19045.4046]" under cmd.exe.
function systemName(raw: string): string {
    if (!raw) return ''
    const windows = raw.match(/Windows \[Version ([^\]]+)\]/) ?? raw.match(/MINGW\w*_NT-([\d.-]+)/)
    if (windows) return 'Windows ' + windows[1].replace('-', '.')
    return raw
}

function parseJson(body: string): Record<string, unknown> | undefined {
    try {
        const value = JSON.parse(body)
        return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
    } catch {
        return undefined
    }
}

export function takeBrowserWork(clientId: string | undefined): void {
    if (!clientId) return
    browser = clientId
    log('agent.browserReady', { clientId })
}

export function serveAgentEvents(
    clientId: string,
    request: IncomingMessage,
    response: ServerResponse,
    info: Partial<AgentInfo> = {}
): void {
    response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
    })
    response.write(': connected\n\n')
    agents.set(clientId, { id: clientId, name: '', system: '', user: '', shell: '', ...info })

    const stop = onEvents(clientId, (channel, payload) => {
        if (channel !== AgentChannel.agentWork) return
        response.write(`data: ${JSON.stringify({ channel, payload: payload ?? null })}\n\n`)
    })

    request.on('close', () => {
        agents.delete(clientId)
        stop()
    })
}

export function forwardToBrowser(
    target: string,
    method: string,
    path: string,
    query: string,
    body: string | undefined
): Promise<AgentAnswer> {
    if (!browser) {
        return Promise.resolve({
            id: '',
            status: 503,
            body: JSON.stringify({ error: 'no browser on this machine is ready to run the command' })
        })
    }
    const url = target + path + (query ? `?${query}` : '')
    return ask(browser, AgentChannel.browserWork, { method, url, body })
}

export function forwardToAgent(
    agentId: string,
    method: string,
    path: string,
    query: string,
    body: string | undefined
): Promise<AgentAnswer> {
    if (!agents.has(agentId)) {
        return Promise.resolve({
            id: '',
            status: 503,
            body: JSON.stringify({ error: 'the agent is not connected' })
        })
    }
    return ask(agentId, AgentChannel.agentWork, { method, path, query, body })
}

export function answerWork(answer: AgentAnswer): boolean {
    const entry = waiting.get(answer.id)
    if (!entry) return false
    waiting.delete(answer.id)
    clearTimeout(entry.timer)
    entry.resolve(answer)
    return true
}

function ask(
    clientId: string,
    channel: string,
    payload: Record<string, unknown>
): Promise<AgentAnswer> {
    return new Promise((resolve) => {
        const id = randomUUID()
        const timer = setTimeout(() => {
            waiting.delete(id)
            resolve({
                id,
                status: 503,
                body: JSON.stringify({ error: 'the remote machine did not answer in time' })
            })
        }, TIMEOUT_MS)
        waiting.set(id, { resolve, timer })
        sendToClient(clientId, channel, { id, ...payload })
    })
}
