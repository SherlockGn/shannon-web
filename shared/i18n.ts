import { chineseMessages } from './messages.zh'

export type Language = 'en' | 'zh-CN'
type Message = keyof typeof chineseMessages

let language: Language = 'en'

export function normalizeSystemLocale(locale: string | undefined): string | undefined {
    return locale?.split(/[.@]/, 1)[0].replaceAll('_', '-') || undefined
}

export function setLanguage(locale: string | undefined): Language {
    language = /^zh(?:-|$)/i.test(normalizeSystemLocale(locale) ?? '') ? 'zh-CN' : 'en'
    return language
}

export function t(message: Message, values?: Record<string, string | number>): string {
    const template = language === 'zh-CN' ? chineseMessages[message] : message
    return values
        ? template.replace(/\{(\w+)\}/g, (match, key: string) =>
              Object.hasOwn(values, key) ? String(values[key]) : match
          )
        : template
}
