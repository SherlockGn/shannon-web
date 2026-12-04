import { useCallback, useEffect, useState } from 'react'
import type { UpdateState } from '@shared/settings'

export function useUpdateCheck(): {
    state: UpdateState
    check: () => void
    download: () => void
    apply: () => void
} {
    const [state, setState] = useState<UpdateState>({ phase: 'idle' })

    useEffect(() => {
        return window.api.update.onStateChanged(setState)
    }, [])

    const check = useCallback((): void => {
        void window.api.update.check()
    }, [])

    const download = useCallback((): void => {
        void window.api.update.download()
    }, [])

    const apply = useCallback((): void => {
        void window.api.update.apply()
    }, [])

    return { state, check, download, apply }
}
