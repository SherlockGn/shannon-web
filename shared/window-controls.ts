export const WindowChannel = {
    minimize: 'window:minimize',
    toggleMaximize: 'window:toggle-maximize',
    close: 'window:close',
    isMaximized: 'window:is-maximized',
    maximizeChanged: 'window:maximize-changed',

    askClose: 'window:ask-close',
    closeAnswer: 'window:close-answer',
    finished: 'window:session-finished',
    openFromNotice: 'window:open-from-notice',
    badge: 'window:badge'
} as const

export type CloseAnswer = { action: 'quit' | 'tray' | 'cancel'; remember: boolean }

export type FinishedNotice = {
    key: string
    title: string
    body: string
}
