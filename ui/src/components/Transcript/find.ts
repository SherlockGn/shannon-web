import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { TranscriptEntry } from '@renderer/hooks/useClaudeSession'
import { summarizeTool } from '@renderer/lib/tool-summary'


const ALL = 'shannon-find'
const CURRENT = 'shannon-find-current'

const DEBOUNCE_MS = 200

export const MIN_QUERY = 2

const MAX_AUTO_OPEN = 40

const MAX_MATCHES = 1000

const EMPTY: ReadonlySet<number> = new Set()

const FindMatchContext = createContext<ReadonlySet<number>>(EMPTY)

export const FindMatchProvider = FindMatchContext.Provider

export function useFindMatches(): ReadonlySet<number> {
    return useContext(FindMatchContext)
}

function searchableText(entry: TranscriptEntry): string {
    switch (entry.kind) {
        case 'prompt':
            return [entry.text, entry.command?.name, entry.command?.args].filter(Boolean).join('\n')

        case 'assistant':
        case 'thinking':
        case 'notice':
            return entry.text

        case 'error':
            return entry.message

        case 'tool': {
            const { subject } = summarizeTool(entry.toolName, entry.input)
            const command = typeof entry.input.command === 'string' ? entry.input.command : ''
            const change = entry.diff
                ? [entry.diff.filePath, ...entry.diff.hunks.flatMap((hunk) => hunk.lines)].join(
                      '\n'
                  )
                : ''
            return [entry.toolName, subject, command, entry.result ?? '', change].join('\n')
        }

        case 'question':
            return [
                ...entry.questions.map((one) => one.question),
                ...entry.questions.flatMap((one) => one.options.map((option) => option.label)),
                entry.response ?? ''
            ].join('\n')

        case 'permission':
            return entry.request.toolName

        default:
            return ''
    }
}

function findRanges(root: HTMLElement | null, query: string): Range[] {
    if (!root || query === '') return []

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue) return NodeFilter.FILTER_REJECT
            const parent = node.parentElement
            if (!parent || parent.closest('[data-find-bar]')) return NodeFilter.FILTER_REJECT
            return NodeFilter.FILTER_ACCEPT
        }
    })

    const nodes: Text[] = []
    const starts: number[] = []
    let flat = ''

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        starts.push(flat.length)
        nodes.push(node as Text)
        flat += node.nodeValue
    }

    const hay = flat.toLowerCase()
    const needle = query.toLowerCase()
    const ranges: Range[] = []

    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
        const first = locate(starts, at)
        const last = locate(starts, at + needle.length - 1)
        const range = document.createRange()
        range.setStart(nodes[first], at - starts[first])
        range.setEnd(nodes[last], at + needle.length - starts[last])
        ranges.push(range)
        if (ranges.length >= MAX_MATCHES) break
    }

    return ranges
}

function locate(starts: number[], offset: number): number {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (starts[mid] <= offset) low = mid
        else high = mid - 1
    }
    return low
}

function nearestToView(ranges: Range[]): number {
    for (let index = 0; index < ranges.length; index += 1) {
        if (ranges[index].getBoundingClientRect().top >= 0) return index
    }
    return ranges.length === 0 ? 0 : ranges.length - 1
}

function paint(all: Range[], current: Range | undefined): void {
    if (typeof CSS === 'undefined' || !CSS.highlights) return

    if (all.length === 0) {
        CSS.highlights.delete(ALL)
        CSS.highlights.delete(CURRENT)
        return
    }

    CSS.highlights.set(ALL, new Highlight(...all))
    if (current) CSS.highlights.set(CURRENT, new Highlight(current))
    else CSS.highlights.delete(CURRENT)
}

export interface FindState {
    isOpen: boolean
    query: string
    setQuery: (query: string) => void
    count: number
    index: number
    isCapped: boolean
    isPending: boolean
    next: () => void
    previous: () => void
    close: () => void
    inputRef: React.RefObject<HTMLInputElement | null>
    matches: ReadonlySet<number>
    canLoadMore: boolean
    loadMore: () => void
}

export function useFind({
    isActive,
    columnRef,
    entries,
    onRevealAll,
    isPartial,
    onLoadEarlier,
    revision
}: {
    isActive: boolean
    columnRef: React.RefObject<HTMLDivElement | null>
    entries: TranscriptEntry[]
    onRevealAll: () => void
    isPartial: boolean
    onLoadEarlier: () => void
    revision: number
}): FindState {
    const [wanted, setWanted] = useState(false)
    const [query, setQuery] = useState('')
    const [live, setLive] = useState('')
    const [ranges, setRanges] = useState<Range[]>([])
    const [index, setIndex] = useState(0)
    const inputRef = useRef<HTMLInputElement>(null)

    const isOpen = wanted && isActive
    const isSearching = isOpen && live.length >= MIN_QUERY

    const close = useCallback((): void => {
        setWanted(false)
        setQuery('')
        setLive('')
    }, [])

    const matches = useMemo(() => {
        if (!isSearching) return EMPTY

        const needle = live.toLowerCase()
        const found = new Set<number>()
        for (const entry of entries) {
            if (!searchableText(entry).toLowerCase().includes(needle)) continue
            found.add(entry.id)
            if (found.size > MAX_AUTO_OPEN) return EMPTY
        }
        return found
    }, [entries, live, isSearching])

    const wantsScroll = useRef(false)

    const hasNavigated = useRef(false)

    const hasRevealed = useRef(false)

    useEffect(() => {
        if (!isActive) return

        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key !== 'f' || !event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            setWanted(true)
            inputRef.current?.select()
        }

        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
    }, [isActive])

    useEffect(() => {
        const timer = setTimeout(() => setLive(query), DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [query])

    useEffect(() => {
        if (!isSearching || hasRevealed.current) return
        hasRevealed.current = true
        onRevealAll()
    }, [isSearching, onRevealAll])

    useEffect(() => {
        if (!isOpen) hasRevealed.current = false
    }, [isOpen])

    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            const found = isSearching ? findRanges(columnRef.current, live) : []
            setRanges(found)
            hasNavigated.current = false
            setIndex(nearestToView(found))
        })
        return () => cancelAnimationFrame(frame)
    }, [isSearching, live, revision, matches, columnRef])

    useEffect(() => {
        paint(ranges, ranges[index])

        if (!wantsScroll.current) return
        wantsScroll.current = false

        ranges[index]?.startContainer.parentElement?.scrollIntoView({
            block: 'center',
            behavior: 'auto'
        })
    }, [ranges, index])

    useEffect(
        () => () => {
            if (typeof CSS !== 'undefined' && CSS.highlights) {
                CSS.highlights.delete(ALL)
                CSS.highlights.delete(CURRENT)
            }
        },
        []
    )

    const step = useCallback(
        (by: number): void => {
            if (ranges.length === 0) return
            wantsScroll.current = true

            if (!hasNavigated.current) {
                hasNavigated.current = true
                setRanges((current) => [...current])
                return
            }

            setIndex((current) => (current + by + ranges.length) % ranges.length)
        },
        [ranges.length]
    )

    const next = useCallback(() => step(1), [step])
    const previous = useCallback(() => step(-1), [step])

    return {
        isOpen,
        query,
        setQuery,
        count: ranges.length,
        index,
        isCapped: ranges.length >= MAX_MATCHES,
        isPending: query !== live,
        next,
        previous,
        close,
        inputRef,
        matches,
        canLoadMore: isSearching && isPartial,
        loadMore: onLoadEarlier
    }
}
