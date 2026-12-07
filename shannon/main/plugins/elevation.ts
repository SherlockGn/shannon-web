import { execFileSync } from 'child_process'
import { logWarn } from '../log'

// The mandatory label of a process running with administrator rights (high integrity).
const HIGH_INTEGRITY = 'S-1-16-12288'

let elevated: boolean | null = null

/** Whether this server runs as administrator. Read once: it cannot change while it runs. */
export function isElevated(): boolean {
    if (elevated !== null) return elevated
    try {
        const groups = execFileSync('whoami', ['/groups'], { encoding: 'utf8', windowsHide: true })
        elevated = groups.includes(HIGH_INTEGRITY)
    } catch (error) {
        logWarn('plugins.elevationUnknown', { message: String(error) })
        elevated = false
    }
    return elevated
}
