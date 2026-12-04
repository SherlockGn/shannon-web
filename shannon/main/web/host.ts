import { homedir } from 'os'
import { join, resolve } from 'path'

export const app = {
    getName: (): string => 'Shannon',
    getVersion: (): string => process.env.SHANNON_VERSION ?? '0.0.0',
    getSystemLocale: (): string => Intl.DateTimeFormat().resolvedOptions().locale,
    getAppPath: (): string => process.env.SHANNON_APP_ROOT ?? process.cwd(),
    getPath: (name: string): string => {
        if (name === 'userData') return join(homedir(), '.shannon')
        if (name === 'home') return homedir()
        if (name === 'temp') return process.env.TEMP ?? process.env.TMP ?? process.cwd()
        if (name === 'downloads') return join(homedir(), 'Downloads')
        return resolve(process.env.SHANNON_APP_ROOT ?? process.cwd())
    },
    isPackaged: false
}

export interface HostWindow {
    webContents: {
        send(channel: string, payload?: unknown): void
        once(event: string, listener: () => void): void
        isLoading(): boolean
    }
    isDestroyed(): boolean
}

export function createHostWindow(): HostWindow {
    return {
        webContents: {
            send: () => {},
            once: () => {},
            isLoading: () => false
        },
        isDestroyed: () => false
    }
}
