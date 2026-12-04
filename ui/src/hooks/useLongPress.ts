import { useRef } from 'react'

const HOLD_MS = 500
const SLOP_PX = 10

interface Press {
    target: HTMLElement
    x: number
    y: number
    timer: number
}

// Long-press acts as a right-click, for touch screens that have none.
export function useLongPress(): {
    'data-long-press': true
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => void
    onPointerUp: () => void
    onPointerCancel: () => void
    onContextMenuCapture: (event: React.MouseEvent<HTMLElement>) => void
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => void
} {
    const press = useRef<Press | null>(null)
    const fired = useRef(false)

    const cancel = (): void => {
        if (press.current) window.clearTimeout(press.current.timer)
        press.current = null
    }

    const fire = (): void => {
        const at = press.current
        if (!at) return
        cancel()
        fired.current = true
        at.target.dispatchEvent(
            new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                clientX: at.x,
                clientY: at.y
            })
        )
    }

    return {
        'data-long-press': true,
        onPointerDown: (event) => {
            fired.current = false
            cancel()
            if (event.button !== 0) return

            press.current = {
                target: event.currentTarget,
                x: event.clientX,
                y: event.clientY,
                timer: window.setTimeout(fire, HOLD_MS)
            }
        },
        onPointerMove: (event) => {
            const at = press.current
            if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) > SLOP_PX) cancel()
        },
        onPointerUp: cancel,
        onPointerCancel: cancel,
        // The browser's own long-press menu is replaced by ours, never shown beside it.
        onContextMenuCapture: (event) => {
            if (!event.nativeEvent.isTrusted || (!press.current && !fired.current)) return
            event.preventDefault()
            event.stopPropagation()
            fire()
        },
        // The release after a long-press is not a tap.
        onClickCapture: (event) => {
            if (!fired.current) return
            fired.current = false
            event.preventDefault()
            event.stopPropagation()
        }
    }
}
