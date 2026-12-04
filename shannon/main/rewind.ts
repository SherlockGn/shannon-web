import { createReadStream } from 'fs'
import { createInterface } from 'readline'


interface ChainLine {
    uuid?: string
    parentUuid?: string
    type?: string
}

export interface EditAnchor {
    found: boolean
    resumeThroughId: string | null
}

async function chainOf(path: string): Promise<Map<string, ChainLine>> {
    const byUuid = new Map<string, ChainLine>()
    const lines = createInterface({
        input: createReadStream(path),
        crlfDelay: Infinity
    })

    for await (const line of lines) {
        if (!line) continue
        try {
            const parsed = JSON.parse(line) as ChainLine
            if (parsed.uuid) byUuid.set(parsed.uuid, parsed)
        } catch {
        }
    }

    return byUuid
}

export async function resolveEditAnchor(path: string, promptUuid: string): Promise<EditAnchor> {
    const byUuid = await chainOf(path)

    const target = byUuid.get(promptUuid)
    if (!target) return { found: false, resumeThroughId: null }

    const seen = new Set<string>([promptUuid])
    let parentUuid = target.parentUuid

    while (parentUuid && !seen.has(parentUuid)) {
        seen.add(parentUuid)
        const parent = byUuid.get(parentUuid)
        if (!parent) break
        if (parent.type === 'assistant') return { found: true, resumeThroughId: parentUuid }
        parentUuid = parent.parentUuid
    }

    return { found: true, resumeThroughId: null }
}
