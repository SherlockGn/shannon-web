import { resolveSettings } from '@anthropic-ai/claude-agent-sdk'
import type {
    ClaudeResolvedSettings,
    ClaudeSettingFile,
    ClaudeSettingProvenance
} from '@shared/claude-settings'
import { defaultWorkingDirectory } from './settings'

/*
 * The settings a Claude Code session in this folder would run with, and where each value came
 * from. The Agent SDK resolves these with the same merge engine the CLI uses, so the answer is
 * the one the session itself sees.
 */
export async function resolveClaudeSettings(cwd: string | null): Promise<ClaudeResolvedSettings> {
    const resolved = await resolveSettings({
        cwd: cwd ?? defaultWorkingDirectory(),
        settingSources: ['user', 'project', 'local']
    })

    const sources: ClaudeSettingFile[] = resolved.sources.map((source) => ({
        source: source.source,
        path: source.path,
        policyOrigin: source.policyOrigin,
        settings: source.settings as Record<string, unknown>
    }))

    const provenance: Record<string, ClaudeSettingProvenance> = {}
    for (const [key, entry] of Object.entries(resolved.provenance)) {
        if (!entry) continue
        provenance[key] = {
            source: entry.source,
            path: entry.path,
            policyOrigin: entry.policyOrigin
        }
    }

    return {
        effective: resolved.effective as Record<string, unknown>,
        provenance,
        sources,
        machinePolicy: resolved.machinePolicy
            ? { didNotLoad: resolved.machinePolicy.didNotLoad }
            : undefined
    }
}
