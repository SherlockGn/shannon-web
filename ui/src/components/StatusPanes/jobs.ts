import type { BackgroundTask } from '@shared/session-events'

export function isJobVisible(task: BackgroundTask): boolean {
    if (task.isAmbient) return false
    if (task.isBackgrounded) return true
    return task.type === 'local_agent' || task.type === 'subagent'
}
