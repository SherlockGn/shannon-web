import type { GitChanges } from '@shared/types'
import type { LiveSession, McpServer } from '@shared/session-events'
import { gitChanges } from '@renderer/lib/api'
import { poll, push, type Source } from '@renderer/lib/live'

// How each live value arrives. Switching one between push and poll is a change here only.
export const topics = {
    liveSessions: push<LiveSession[]>('liveSessions', (listener) =>
        window.api.onLiveSessionsChange(listener)
    ),
    mcpStatus: (sessionKey: string): Source<McpServer[] | null> =>
        poll(`mcp:${sessionKey}`, () => window.api.session.mcpStatus(), { localOnly: true }),
    gitChanges: (cwd: string | null): Source<GitChanges> =>
        poll(`git:${cwd ?? ''}`, () => gitChanges(cwd), { localOnly: true }),
    taskOutput: (taskId: string): Source<string | null> =>
        poll(`task:${taskId}`, () => window.api.session.taskOutput(taskId))
}
