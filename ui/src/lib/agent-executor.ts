import type { BrowserWork } from '@shared/agent'
import { WEB_AGENT_RESULT_PATH } from '@shared/web'
import { backendUrl } from './web-bridge'

async function answer(id: string, status: number, body: string): Promise<void> {
    await fetch(backendUrl(WEB_AGENT_RESULT_PATH), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, body })
    })
}

async function run(work: BrowserWork): Promise<void> {
    try {
        const response = await fetch(work.url, {
            method: work.method,
            ...(work.body === undefined
                ? {}
                : { headers: { 'content-type': 'application/json' }, body: work.body })
        })
        await answer(work.id, response.status, await response.text())
    } catch (error) {
        await answer(work.id, 502, JSON.stringify({ error: String(error) }))
    }
}

/** Runs the work a remote machine asks of this browser, and sends back what it got. */
export function installAgentExecutor(): void {
    window.api.agent.onWork((work) => {
        void run(work)
    })
    void window.api.agent.registerBrowser()
}
