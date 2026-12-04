import { useEffect, useRef, useState } from 'react'
import { gitBranch } from '@renderer/lib/api'

export function useGitBranch(
    cwd: string | null | undefined,
    isTurnRunning: boolean,
    seed: string | null
): string | null {
    const [own, setOwn] = useState<string | null>(null)
    const lastCwd = useRef<string | null | undefined>(undefined)

    useEffect(() => {
        if (lastCwd.current !== cwd) {
            lastCwd.current = cwd
            setOwn(null)
        }

        if (!cwd) return

        let isStale = false
        const revalidate = (): void => {
            void gitBranch(cwd).then((found) => {
                if (!isStale) setOwn(found)
            })
        }

        revalidate()
        window.addEventListener('focus', revalidate)
        return () => {
            isStale = true
            window.removeEventListener('focus', revalidate)
        }
    }, [cwd, isTurnRunning])

    return own ?? seed
}
