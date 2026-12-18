export const AgentChannel = {
    registerBrowser: 'agent:register-browser',
    browserWork: 'browser:work',
    agentWork: 'agent:work'
} as const

export interface BrowserWork {
    id: string
    method: string
    url: string
    body?: string
}

export interface AgentWork {
    id: string
    method: string
    path: string
    query?: string
    body?: string
}

export interface AgentAnswer {
    id: string
    status: number
    body: string
}
