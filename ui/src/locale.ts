import { normalizeSystemLocale, setLanguage } from '@shared/i18n'
import { setLocale } from './lib/format'
import { languageChoice } from './lib/language'

const choice = languageChoice()
const locale = normalizeSystemLocale(choice === 'system' ? navigator.language : choice)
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
