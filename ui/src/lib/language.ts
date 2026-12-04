export type LanguageChoice = 'system' | 'en' | 'zh-CN'

const KEY = 'shannon.language'

// Per browser, not a server setting.
export function languageChoice(): LanguageChoice {
    const stored = localStorage.getItem(KEY)
    return stored === 'en' || stored === 'zh-CN' ? stored : 'system'
}

export function setLanguageChoice(choice: LanguageChoice): void {
    if (choice === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, choice)
}
