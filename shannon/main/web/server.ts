import { createReadStream, existsSync, statSync } from 'fs'
import {
    createServer,
    type IncomingMessage,
    type OutgoingHttpHeaders,
    type ServerResponse
} from 'http'
import { networkInterfaces } from 'os'
import { extname, join, normalize, resolve, sep, basename } from 'path'
import { app } from '../app'
import { log, logError, logWarn } from '../log'
import { settings } from '../settings'
import { findPlugin } from '../plugins/catalog'
import { runConfig, runSql, processEnvironment } from '../plugins/host'
import { findImage } from '../tool-images'
import { resolvePath } from '../files'
import type { AgentAnswer } from '@shared/agent'
import { onEvents } from './bus'
import { isClientId, runAsClient } from './client'
import { agentInfos, answerWork, forwardToAgent, forwardToBrowser, serveAgentEvents, type AgentInfo } from './agent'
import { rpcHandler } from './registry'
import {
    WEB_AGENT_EVENTS_PATH,
    WEB_AGENT_PATH,
    WEB_AGENT_PROXY_PATH,
    WEB_AGENT_RESULT_PATH,
    WEB_AGENTS_PATH,
    WEB_CLIENT_HEADER,
    WEB_CLIENT_PARAM,
    WEB_EVENTS_PATH,
    WEB_FILE_PATH,
    WEB_IMAGE_PATH,
    WEB_INFO_PATH,
    WEB_PORT,
    WEB_PROXY_PATH,
    WEB_RPC_PATH
} from '@shared/web'

function rendererRoot(): string {
    return resolve(app.getAppPath(), 'public')
}

const CONTENT_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2'
}

/** Where the bundled plugins' pages and hook endpoints live. */
const PLUGIN_PATH = '/p'

/** How long a proxied request may take. */
const PROXY_TIMEOUT_MS = 120_000

export function startWebServer(): void {
    const server = createServer((request, response) => {
        serve(request, response).catch((error: unknown) => {
            // A request that fails answers 500; it must not take the server down.
            logError('web.requestFailed', error, { url: request.url })
            if (!response.headersSent) json(response, 500, { ok: false, error: String(error) })
            else response.end()
        })
    })

    server.on('error', (error) => logWarn('web.serverFailed', { error: String(error) }))

    const port = listenPort()
    server.listen(port, () => {
        const addresses = reachableAddresses(port)
        log('web.listening', { port, addresses, renderer: rendererRoot() })
        console.log('Shannon Web:')
        for (const address of addresses) console.log(`  ${address}`)
    })
}

// --port 6000 or --port=6000, then PORT, then the default.
function listenPort(): number {
    const args = process.argv
    const at = args.findIndex((arg) => arg === '--port' || arg.startsWith('--port='))
    const given =
        at < 0 ? process.env.PORT : args[at].includes('=') ? args[at].split('=')[1] : args[at + 1]
    if (given === undefined) return WEB_PORT

    const port = Number(given)
    if (Number.isInteger(port) && port > 0 && port < 65536) return port
    logWarn('web.badPort', { given })
    return WEB_PORT
}

function reachableAddresses(port: number): string[] {
    const addresses = [`http://127.0.0.1:${port}`]

    for (const list of Object.values(networkInterfaces())) {
        for (const entry of list ?? []) {
            if (entry.family !== 'IPv4' || entry.internal) continue
            addresses.push(`http://${entry.address}:${port}`)
        }
    }

    return addresses
}

async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', `content-type, ${WEB_CLIENT_HEADER}`)

    if (request.method === 'OPTIONS') {
        response.writeHead(204)
        response.end()
        return
    }

    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname

    if (path === WEB_INFO_PATH && request.method === 'GET') {
        json(response, 200, {
            colorScheme: settings().appearance.colorScheme,
            commit: app.getCommit() || null
        })
        return
    }

    // The agents that have dialled in; a plugin's page has no client id of its own.
    if (path === WEB_AGENTS_PATH && request.method === 'GET') {
        json(response, 200, { agents: await agentInfos() })
        return
    }

    // Plugins' hooks and pages, which are not tabs and send no client id.
    if (path === PLUGIN_PATH || path.startsWith(`${PLUGIN_PATH}/`)) {
        await servePlugin(path, request, response)
        return
    }

    if (path.startsWith(`${WEB_IMAGE_PATH}/`) && request.method === 'GET') {
        serveImage(path.slice(WEB_IMAGE_PATH.length + 1), response)
        return
    }

    if (path === WEB_FILE_PATH && request.method === 'GET') {
        serveFile(url.searchParams.get('path'), url.searchParams.get('cwd'), response)
        return
    }

    if (path === WEB_EVENTS_PATH && request.method === 'GET') {
        const clientId = url.searchParams.get(WEB_CLIENT_PARAM)
        if (!isClientId(clientId)) {
            json(response, 400, { ok: false, error: 'missing or invalid client id' })
            return
        }
        serveEvents(clientId, request, response)
        return
    }

    if (path === WEB_AGENT_EVENTS_PATH && request.method === 'GET') {
        const clientId = url.searchParams.get(WEB_CLIENT_PARAM)
        if (!isClientId(clientId)) {
            json(response, 400, { ok: false, error: 'missing or invalid client id' })
            return
        }
        const said: Partial<AgentInfo> = {}
        const name = url.searchParams.get('name')
        const os = url.searchParams.get('os')
        const user = url.searchParams.get('user')
        const shell = url.searchParams.get('shell')
        if (name) said.name = name
        if (os) said.system = os
        if (user) said.user = user
        if (shell) said.shell = shell
        serveAgentEvents(clientId, request, response, said)
        return
    }

    if (path === WEB_AGENT_RESULT_PATH && request.method === 'POST') {
        const body = await readJson(request)
        json(response, 200, { ok: answerWork(toAnswer(body)) })
        return
    }

    if (path.startsWith(`${WEB_AGENT_PROXY_PATH}/`)) {
        await serveAgentProxy(path, url, request, response)
        return
    }

    if (path.startsWith(`${WEB_PROXY_PATH}/`)) {
        await serveProxy(path, url, request, response)
        return
    }

    if (path.startsWith(`${WEB_AGENT_PATH}/`)) {
        await serveAgentRequest(path, url, request, response)
        return
    }

    if (path.startsWith(`${WEB_RPC_PATH}/`) && request.method === 'POST') {
        const clientId = request.headers[WEB_CLIENT_HEADER]
        if (!isClientId(clientId)) {
            json(response, 400, { ok: false, error: 'missing or invalid client id' })
            return
        }
        await serveRpc(clientId, path, request, response)
        return
    }

    serveStatic(path, response)
}

function serveEvents(clientId: string, request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
    })
    response.write(': connected\n\n')

    const stop = onEvents(clientId, (channel, payload) => {
        let line: string
        try {
            line = JSON.stringify({ channel, payload: payload ?? null })
        } catch (error) {
            logWarn('web.eventNotSerialisable', { channel, error: String(error) })
            return
        }
        response.write(`data: ${line}\n\n`)
    })

    request.on('close', stop)
}

async function serveAgentProxy(
    path: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const rest = path.slice(WEB_AGENT_PROXY_PATH.length + 1)
    const slash = rest.indexOf('/')
    if (slash < 0) {
        json(response, 404, { error: 'not found' })
        return
    }
    const target = decodeURIComponent(rest.slice(0, slash))
    const body = await readBody(request)
    const answer = await forwardToBrowser(
        target,
        request.method ?? 'GET',
        rest.slice(slash),
        url.search.slice(1),
        body
    )
    answerWith(response, answer)
}

// A request the browser cannot make itself: an https page may not talk to an http
// server, so the server makes it.
async function serveProxy(
    path: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const rest = path.slice(WEB_PROXY_PATH.length + 1)
    const slash = rest.indexOf('/')
    if (slash < 0) {
        json(response, 404, { error: 'not found' })
        return
    }
    const base = decodeURIComponent(rest.slice(0, slash))
    const target = base + rest.slice(slash) + url.search
    const body = await readBody(request)
    try {
        const answer = await fetch(target, {
            method: request.method ?? 'GET',
            headers: body ? { 'content-type': request.headers['content-type'] ?? 'application/json' } : undefined,
            body,
            signal: AbortSignal.timeout(PROXY_TIMEOUT_MS)
        })
        const text = await answer.text()
        response.writeHead(answer.status, {
            'Content-Type': answer.headers.get('content-type') ?? 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
        })
        response.end(text)
    } catch (error) {
        json(response, 502, { error: `${base} did not answer: ${String(error)}` })
    }
}

async function serveAgentRequest(
    path: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const rest = path.slice(WEB_AGENT_PATH.length + 1)
    const slash = rest.indexOf('/')
    if (slash < 0) {
        json(response, 404, { error: 'not found' })
        return
    }
    const agentId = rest.slice(0, slash)
    if (!isClientId(agentId)) {
        json(response, 400, { error: 'bad agent id' })
        return
    }
    const body = await readBody(request)
    const answer = await forwardToAgent(
        agentId,
        request.method ?? 'GET',
        rest.slice(slash),
        url.search.slice(1),
        body
    )
    answerWith(response, answer)
}

function answerWith(response: ServerResponse, answer: AgentAnswer): void {
    response.writeHead(answer.status, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(answer.body)
}

async function serveRpc(
    clientId: string,
    path: string,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    let channel: string
    try {
        channel = decodeURIComponent(path.slice(WEB_RPC_PATH.length + 1))
    } catch {
        json(response, 400, { ok: false, error: 'malformed method name' })
        return
    }

    const handler = rpcHandler(channel)
    if (!handler) {
        json(response, 404, { ok: false, error: `nothing answers ${channel}` })
        return
    }

    const body = await readJson(request)
    const args = Array.isArray((body as { args?: unknown[] })?.args)
        ? (body as { args: unknown[] }).args
        : []

    try {
        const value = await runAsClient(clientId, () => handler(...args))
        json(response, 200, { ok: true, value: value ?? null })
    } catch (error) {
        json(response, 200, { ok: false, error: String(error) })
    }
}

/*
 * A bundled plugin's endpoints:
 *   GET  /p/<plugin>          its page (metadata.ui); any other GET under it redirects here
 *   POST /p/<plugin>/config   {"session"?} -> {"enabled", "config"} for that session
 *   POST /p/<plugin>/sql      {"sql", "params"?} -> {"rows", "changes"} on its own database
 * The POSTs take only application/json, which a page elsewhere cannot send without a preflight.
 */
async function servePlugin(
    path: string,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const [, , name = '', action, ...rest] = path.split('/')
    const plugin = findPlugin(name)
    if (!plugin) {
        json(response, 404, { error: 'no such plugin' })
        return
    }

    if ((action === 'config' || action === 'sql' || action === 'env') && rest.length === 0) {
        if (request.method !== 'POST') {
            json(response, 405, { error: 'use POST' })
            return
        }
        if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
            json(response, 415, { error: 'send application/json' })
            return
        }
        const body = await readJson(request)
        const fields =
            typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}

        if (action === 'config') {
            const session =
                typeof fields.session === 'string' && fields.session ? fields.session : undefined
            json(response, 200, runConfig(plugin, session))
            return
        }

        if (action === 'env') {
            // The environment holds secrets, so only a plugin on this machine may read it.
            if (!isLocal(request)) {
                json(response, 403, { error: 'only a local plugin may read the environment' })
                return
            }
            json(response, 200, { env: processEnvironment() })
            return
        }

        if (typeof fields.sql !== 'string') {
            json(response, 400, { error: 'missing sql' })
            return
        }
        try {
            json(response, 200, runSql(plugin, fields.sql, fields.params))
        } catch (error) {
            json(response, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        return
    }

    if (request.method !== 'GET') {
        json(response, 405, { error: 'use GET' })
        return
    }
    if (!plugin.ui) {
        json(response, 404, { error: 'this plugin has no page' })
        return
    }
    if (action !== undefined) {
        response.writeHead(302, { Location: `${PLUGIN_PATH}/${encodeURIComponent(plugin.name)}` })
        response.end()
        return
    }

    // The file metadata.ui names, as long as it stays inside the plugin's folder.
    const root = resolve(plugin.dir)
    const file = resolve(root, plugin.ui)
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
        json(response, 404, { error: 'not found' })
        return
    }
    pipeFile(file, response, {
        'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store'
    })
}

function serveFile(path: string | null, cwd: string | null, response: ServerResponse): void {
    const file = path ? resolvePath(path, cwd) : ''
    let info: ReturnType<typeof statSync> | null = null
    try {
        info = statSync(file)
    } catch {
        info = null
    }

    if (!file || !info?.isFile()) {
        json(response, 404, { ok: false, error: 'no such file' })
        return
    }

    const name = basename(file)
    // The plain name for old clients: ASCII only, without the quote and backslash that would
    // end or escape it; filename* carries the real one.
    const plain = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
    pipeFile(file, response, {
        'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'Content-Disposition':
            `attachment; filename="${plain}"; ` +
            `filename*=UTF-8''${encodeURIComponent(name)}`
    })
}

function serveImage(id: string, response: ServerResponse): void {
    const image = findImage(id)
    if (!image) {
        json(response, 404, { ok: false, error: 'no such image' })
        return
    }

    pipeFile(image.path, response, {
        'Content-Type': image.mediaType,
        // Named by the hash of its bytes, so it never changes.
        'Cache-Control': 'public, max-age=31536000, immutable'
    })
}

function serveStatic(path: string, response: ServerResponse): void {
    const root = rendererRoot()
    const relative = normalize(path === '/' ? 'index.html' : path.replace(/^\/+/, ''))
    const file = join(root, relative)

    // With the separator, so a sibling folder whose name starts with the root's is not inside it.
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
        json(response, 404, { ok: false, error: `not found: ${path}` })
        return
    }

    pipeFile(file, response, {
        'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream'
    })
}

// A request from this machine, which is where the plugins run.
function isLocal(request: IncomingMessage): boolean {
    const address = request.socket.remoteAddress ?? ''
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

async function readJson(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    if (chunks.length === 0) return undefined
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
        return undefined
    }
}

async function readBody(request: IncomingMessage): Promise<string | undefined> {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    if (chunks.length === 0) return undefined
    return Buffer.concat(chunks).toString('utf8')
}

function toAnswer(value: unknown): AgentAnswer {
    const fields =
        typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    return {
        id: typeof fields.id === 'string' ? fields.id : '',
        status: typeof fields.status === 'number' ? fields.status : 500,
        body: typeof fields.body === 'string' ? fields.body : ''
    }
}

/*
 * Streams a file once it is open. A file that cannot be read (locked, denied, gone since it
 * was checked) answers 500, or ends a response already under way; an unhandled stream error
 * would end the server.
 */
function pipeFile(path: string, response: ServerResponse, headers: OutgoingHttpHeaders): void {
    const stream = createReadStream(path)
    stream.on('open', () => {
        response.writeHead(200, headers)
        stream.pipe(response)
    })
    stream.on('error', (error) => {
        logWarn('web.fileUnreadable', { path, error: String(error) })
        if (response.headersSent) response.destroy(error)
        else json(response, 500, { ok: false, error: 'the file could not be read' })
    })
}

function json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(body))
}
