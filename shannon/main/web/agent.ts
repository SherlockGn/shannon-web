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
const agents = new Set<string>()
let browser: string | undefined

export function takeBrowserWork(clientId: string | undefined): void {
    if (!clientId) return
    browser = clientId
    log('agent.browserReady', { clientId })
}

export function serveAgentEvents(
    clientId: string,
    request: IncomingMessage,
    response: ServerResponse
): void {
    response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
    })
    response.write(': connected\n\n')
    agents.add(clientId)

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
