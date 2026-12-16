import { t } from '@shared/i18n'


let activeLocale = 'en'

export function setLocale(locale: string): void {
    activeLocale = locale
}

function perLocale<T>(build: (locale: string) => T): () => T {
    let builtFor: string | null = null
    let formatter: T
    return () => {
        if (builtFor !== activeLocale) {
            builtFor = activeLocale
            formatter = build(activeLocale)
        }
        return formatter
    }
}

function perLocaleAnd<T>(build: (locale: string, key: string) => T): (key: string) => T {
    let builtFor: string | null = null
    let cache = new Map<string, T>()
    return (key) => {
        if (builtFor !== activeLocale) {
            builtFor = activeLocale
            cache = new Map()
        }
        const existing = cache.get(key)
        if (existing) return existing

        const created = build(activeLocale, key)
        cache.set(key, created)
        return created
    }
}


const byteFormat = perLocaleAnd(
    (locale, unit) =>
        new Intl.NumberFormat(locale, {
            style: 'unit',
            unit,
            unitDisplay: 'short',
            maximumFractionDigits: unit === 'megabyte' ? 2 : 1
        })
)

const BYTE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte']

/** Megabytes are what a download is measured in, so they keep their decimals. */
const MEGABYTE = 2

export function bytes(count: number): string {
    let value = count
    let unit = 0
    while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
        value /= 1024
        unit += 1
    }
    const rounded =
        unit === MEGABYTE ? value : unit === 0 || value >= 10 ? Math.round(value) : value
    return byteFormat(BYTE_UNITS[unit]).format(rounded)
}

const compactNumber = perLocale(
    (locale) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
)

export function tokens(count: number): string {
    return compactNumber().format(count)
}


const durationFormat = perLocale((locale) => new Intl.DurationFormat(locale, { style: 'narrow' }))

const unitFormat = perLocaleAnd(
    (locale, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' })
)

type DurationPart = [value: number, unit: 'hour' | 'minute' | 'second']

function formatParts(parts: DurationPart[]): string {
    const first = parts.findIndex(([value]) => value > 0)
    const meaningful = first === -1 ? [] : parts.slice(first)
    if (meaningful.length === 0) return unitFormat('second').format(0)

    if (typeof Intl.DurationFormat === 'function') {
        const duration: Intl.DurationInput = {}
        for (const [value, unit] of meaningful) duration[`${unit}s`] = value
        return durationFormat().format(duration)
    }

    return meaningful.map(([value, unit]) => unitFormat(unit).format(value)).join(' ')
}

export function elapsed(milliseconds: number): string {
    const total = Math.floor(Math.max(0, milliseconds) / 1000)
    if (total < 1) return ''

    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const seconds = total % 60

    return formatParts([
        [hours, 'hour'],
        [minutes, 'minute'],
        [seconds, 'second']
    ])
}

const relativeFormat = perLocale(
    (locale) => new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' })
)

const dateFormat = perLocale((locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function relativeTime(milliseconds: number | null): string {
    if (milliseconds === null) return '—'

    const age = Date.now() - milliseconds
    if (age < MINUTE) return relativeFormat().format(0, 'second')
    if (age < HOUR) return relativeFormat().format(-Math.floor(age / MINUTE), 'minute')
    if (age < DAY) return relativeFormat().format(-Math.floor(age / HOUR), 'hour')
    if (age < 30 * DAY) return relativeFormat().format(-Math.floor(age / DAY), 'day')
    return dateFormat().format(milliseconds)
}

const clockFormat = perLocale(
    (locale) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })
)

export function clockTime(milliseconds: number): string {
    return clockFormat().format(milliseconds)
}

export function shortModel(model: string): string {
    return model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

const INVITATIONS = [
    'What should we get done?',
    'What are we building?',
    'Where should we start?',
    "What's the problem?",
    'What needs doing?',
    'What are we looking at?',
    'What shall we work on?'
] as const

export function invitation(): string {
    return t(INVITATIONS[Math.floor(Math.random() * INVITATIONS.length)])
}
