import { useEffect, useState } from 'react'
import type { TranscriptTurn } from './grouping'

export interface RailPrompt {
    id: number
    text: string
    answer: string
}

export const RAIL_LIMIT = 20

export function railPrompts(turns: TranscriptTurn[], limit = RAIL_LIMIT): RailPrompt[] {
    const marks = turns.flatMap((turn) => {
        const first = turn.nodes[0]
        if (first?.kind !== 'entry' || first.entry.kind !== 'prompt') return []

        const entry = first.entry
        const text = entry.command
            ? `/${entry.command.name}${entry.command.args ? ` ${entry.command.args}` : ''}`
            : entry.text

        if (!text.trim()) return []

        const answer = turn.nodes
            .flatMap((node) =>
                node.kind === 'entry' && node.entry.kind === 'assistant' ? [node.entry.text] : []
            )
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim()

        return [{ id: turn.id, text: text.trim(), answer }]
    })

    return marks.length > limit ? marks.slice(-limit) : marks
}

export function useActiveTurn(
    root: React.RefObject<HTMLElement | null>,
    revision: number
): number | null {
    const [active, setActive] = useState<number | null>(null)

    useEffect(() => {
        const column = root.current
        if (!column) return

        const rows = [...column.querySelectorAll<HTMLElement>('[data-turn-id]')]
        if (rows.length === 0) return

        const visible = new Set<number>()

        const observer = new IntersectionObserver(
            (records) => {
                for (const record of records) {
                    const id = Number(record.target.getAttribute('data-turn-id'))
                    if (Number.isNaN(id)) continue
                    if (record.isIntersecting) visible.add(id)
                    else visible.delete(id)
                }

                const first = rows.find((row) =>
                    visible.has(Number(row.getAttribute('data-turn-id')))
                )
                setActive(first ? Number(first.getAttribute('data-turn-id')) : null)
            },
            {
                root: column.closest('[data-transcript-viewport]'),
                rootMargin: '0px 0px -55% 0px',
                threshold: 0
            }
        )

        for (const row of rows) observer.observe(row)
        return () => observer.disconnect()
    }, [root, revision])

    return active
}
