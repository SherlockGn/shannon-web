import { homedir } from 'os'
import { join } from 'path'

/** The directory marketplace every bundled plugin is published in: `<name>@tianhe-tools`. */
export const MARKETPLACE = 'tianhe-tools'

const claudeCodeDir = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'ClaudeCode')

export const MANAGED_SETTINGS = join(claudeCodeDir, 'managed-settings.json')
export const MANAGED_ROOT = join(claudeCodeDir, 'plugins')

// Claude Code keeps its user files in CLAUDE_CONFIG_DIR when set, else ~\.claude.
export const CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

export const USER_ROOT = join(CLAUDE_CONFIG_DIR, MARKETPLACE)

export function pluginId(name: string): string {
    return `${name}@${MARKETPLACE}`
}
