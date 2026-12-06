const LOCAL_DOMAIN = /\.local-ip\.sh$/i

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

export function isLocalOrigin(): boolean {
    const { protocol, hostname } = window.location
    if (protocol === 'http:') return true
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) return true
    if (IPV4.test(hostname)) return true
    if (hostname.startsWith('[')) return true
    return LOCAL_DOMAIN.test(hostname)
}
