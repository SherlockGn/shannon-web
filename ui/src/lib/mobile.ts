export const MOBILE_MEDIA_QUERY = '(max-width: 1024px) and (pointer: coarse)'

export function publishMobileFlag(isMobile: boolean): void {
    document.documentElement.dataset.mobile = isMobile ? 'true' : 'false'
}

let stopViewportMetrics: (() => void) | null = null

export function publishViewportMetrics(isMobile: boolean): void {
    if (stopViewportMetrics) {
        stopViewportMetrics()
        stopViewportMetrics = null
    }
    if (!isMobile) return

    const viewport = window.visualViewport
    if (!viewport) return

    const root = document.documentElement
    const publish = (): void => {
        root.style.setProperty('--shannon-viewport-height', `${viewport.height}px`)
        root.style.setProperty('--shannon-viewport-offset-top', `${viewport.offsetTop}px`)
    }
    publish()

    viewport.addEventListener('resize', publish)
    viewport.addEventListener('scroll', publish)

    stopViewportMetrics = (): void => {
        viewport.removeEventListener('resize', publish)
        viewport.removeEventListener('scroll', publish)
        root.style.removeProperty('--shannon-viewport-height')
        root.style.removeProperty('--shannon-viewport-offset-top')
    }
}
