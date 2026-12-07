import { useCallback, useEffect, useState } from 'react'
import type { PluginList } from '@shared/plugins'

/** The bundled plugins and their state, read again whenever the server says one changed. */
export function usePluginList(): {
    list: PluginList | null
    failure: string | null
    reload: () => void
} {
    const [list, setList] = useState<PluginList | null>(null)
    const [failure, setFailure] = useState<string | null>(null)

    const reload = useCallback(() => {
        window.api.plugins
            .list()
            .then((next) => {
                setList(next)
                setFailure(null)
            })
            .catch((error: unknown) => setFailure(String(error)))
    }, [])

    useEffect(() => {
        reload()
        return window.api.plugins.onChanged(reload)
    }, [reload])

    return { list, failure, reload }
}
