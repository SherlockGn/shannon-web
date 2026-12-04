import { useEffect, useState } from 'react'
import type { SlashCommand } from '@shared/session-events'

export function useSlashCommands(): SlashCommand[] {
    const [commands, setCommands] = useState<SlashCommand[]>([])

    useEffect(() => {
        let isMounted = true
        void window.api.session.listCommands().then((list) => {
            if (isMounted) setCommands(list)
        })
        return () => {
            isMounted = false
        }
    }, [])

    return commands
}
