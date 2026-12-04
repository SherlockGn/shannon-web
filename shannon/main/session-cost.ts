import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import { createInterface } from 'readline'
import type { SessionCost } from '@shared/types'


type ModelUsage = SessionCost['byModel']

export function mergeModelUsage(left: ModelUsage, right: ModelUsage): ModelUsage {
    const total = new Map<string, ModelUsage[number]>()

    for (const row of [...left, ...right]) {
        const seen = total.get(row.model)
        if (!seen) {
            total.set(row.model, { ...row })
            continue
        }
        seen.inputTokens += row.inputTokens
        seen.outputTokens += row.outputTokens
        seen.costUsd += row.costUsd
    }

    return [...total.values()].sort((left, right) => right.costUsd - left.costUsd)
}

interface CostLine {
    type?: string
    startTime?: number
    totalCostUSD?: number
    totalDuration?: number
    totalAPIDuration?: number
    totalToolDuration?: number
    totalLinesAdded?: number
    totalLinesRemoved?: number
    hasUnknownModelCost?: boolean
    modelUsage?: Record<
        string,
        { inputTokens?: number; outputTokens?: number; costUSD?: number } | undefined
    >
}

const COST_TAIL_BYTES = 16 * 1024 * 1024

export async function readSessionCost(path: string): Promise<SessionCost | null> {
    const { size } = await stat(path).catch(() => ({ size: 0 }))
    if (size === 0) return null

    const start = Math.max(0, size - COST_TAIL_BYTES)
    const lines = createInterface({
        input: createReadStream(path, { encoding: 'utf8', start }),
        crlfDelay: Infinity
    })

    const runs = new Map<number, CostLine>()

    for await (const raw of lines) {
        if (!raw.includes('"cost-state"')) continue

        let line: CostLine
        try {
            line = JSON.parse(raw) as CostLine
        } catch {
            continue
        }
        if (line.type !== 'cost-state') continue

        const run = line.startTime ?? 0
        const known = runs.get(run)
        if (!known || (line.totalCostUSD ?? 0) >= (known.totalCostUSD ?? 0)) runs.set(run, line)
    }

    if (runs.size === 0) return null

    const total: SessionCost = {
        source: 'transcript',
        totalCostUsd: 0,
        totalDurationMs: 0,
        apiDurationMs: 0,
        toolDurationMs: 0,
        linesAdded: 0,
        linesRemoved: 0,
        runCount: runs.size,
        hasUnknownModelCost: false,
        byModel: []
    }

    const byModel = new Map<
        string,
        { inputTokens: number; outputTokens: number; costUsd: number }
    >()

    for (const line of runs.values()) {
        total.totalCostUsd += line.totalCostUSD ?? 0
        total.totalDurationMs += line.totalDuration ?? 0
        total.apiDurationMs += line.totalAPIDuration ?? 0
        total.toolDurationMs += line.totalToolDuration ?? 0
        total.linesAdded += line.totalLinesAdded ?? 0
        total.linesRemoved += line.totalLinesRemoved ?? 0
        if (line.hasUnknownModelCost) total.hasUnknownModelCost = true

        for (const [model, usage] of Object.entries(line.modelUsage ?? {})) {
            const seen = byModel.get(model) ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 }
            byModel.set(model, {
                inputTokens: seen.inputTokens + (usage?.inputTokens ?? 0),
                outputTokens: seen.outputTokens + (usage?.outputTokens ?? 0),
                costUsd: seen.costUsd + (usage?.costUSD ?? 0)
            })
        }
    }

    total.byModel = [...byModel]
        .map(([model, usage]) => ({ model, ...usage }))
        .sort((left, right) => right.costUsd - left.costUsd)

    return total
}
