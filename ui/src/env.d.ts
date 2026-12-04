/// <reference types="vite/client" />

import type { ShannonApi } from '@shared/api'

declare global {
    interface Window {
        api: ShannonApi
    }

    namespace Intl {
        interface DurationInput {
            years?: number
            months?: number
            weeks?: number
            days?: number
            hours?: number
            minutes?: number
            seconds?: number
            milliseconds?: number
        }

        interface DurationFormatOptions {
            style?: 'long' | 'short' | 'narrow' | 'digital'
            fractionalDigits?: number
        }

        class DurationFormat {
            constructor(locales?: string | string[], options?: DurationFormatOptions)
            format(duration: DurationInput): string
        }
    }
}

export {}
