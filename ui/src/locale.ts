import { normalizeSystemLocale, setLanguage } from '@shared/i18n'
import { setLocale } from './lib/format'

const locale = normalizeSystemLocale(window.api ? window.api.systemLocale : navigator.language)
const language = setLanguage(locale)
document.documentElement.lang = language

try {
    const [canonical] = Intl.getCanonicalLocales(locale ?? language)
    const localeLanguage = new Intl.Locale(canonical).language
    setLocale(localeLanguage === 'en' || localeLanguage === 'zh' ? canonical : language)
} catch (error) {
    if (!(error instanceof RangeError)) throw error
    setLocale(language)
}
