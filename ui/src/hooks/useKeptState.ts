import { useCallback, useState } from 'react'

const kept = new Map<string, unknown>()

export function useKeptState<T>(
    key: string,
    initial: T
): [T, (value: T | ((current: T) => T)) => void] {
    const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial))

    const write = useCallback(
        (next: T | ((current: T) => T)): void => {
            setValue((current) => {
                const resolved =
                    typeof next === 'function' ? (next as (one: T) => T)(current) : next
                kept.set(key, resolved)
                return resolved
            })
        },
        [key]
    )

    const [lastKey, setLastKey] = useState(key)
    if (lastKey !== key) {
        setLastKey(key)
        setValue(kept.has(key) ? (kept.get(key) as T) : initial)
    }

    return [value, write]
}

export function dropKeptState(key: string): void {
    kept.delete(key)
}
