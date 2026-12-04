import { t } from '@shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { Tooltip, UnstyledButton } from '@mantine/core'
import { IconCheck, IconCopy, IconTextWrap } from '@tabler/icons-react'
import {
    CODE_THEMES,
    getHighlighterFor,
    resolveCodeTheme,
    resolveLanguage,
    type CodeThemeId
} from '@renderer/lib/highlighter'
import { useSettings } from '@renderer/hooks/useSettings'
import { canCopy } from '@renderer/lib/clipboard'
import classes from './Markdown.module.css'

interface CodeBlockProps {
    code: string
    language?: string
    themeId?: CodeThemeId
}

export function CodeBlock({ code, language, themeId }: CodeBlockProps): React.JSX.Element {
    const grammar = resolveLanguage(language)
    const [highlighted, setHighlighted] = useState<string | null>(null)

    const { settings, update } = useSettings()
    const [override, setOverride] = useState<boolean | null>(null)
    const isWrapped = override ?? settings.appearance.wrapCode

    const scroller = useRef<HTMLDivElement>(null)


    const theme = themeId ?? resolveCodeTheme(settings.appearance.codeTheme)

    useEffect(() => {
        if (!grammar) return
        let isStale = false

        getHighlighterFor(grammar, theme)
            .then((highlighter) =>
                highlighter.codeToHtml(code, {
                    lang: grammar,
                    themes: { light: CODE_THEMES[theme].light, dark: CODE_THEMES[theme].dark },
                    defaultColor: false
                })
            )
            .then((html) => !isStale && setHighlighted(html))
            .catch(() => undefined)

        return () => {
            isStale = true
        }
    }, [code, grammar, theme])

    const toggle = (): void => {
        setOverride(null)
        update((current) => ({
            appearance: { wrapCode: !current.appearance.wrapCode }
        }))
    }

    const [hasCopied, setHasCopied] = useState(false)
    const copiedFor = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(
        () => () => {
            if (copiedFor.current) clearTimeout(copiedFor.current)
        },
        []
    )

    const copy = (): void => {
        void navigator.clipboard.writeText(code)
        setHasCopied(true)
        if (copiedFor.current) clearTimeout(copiedFor.current)
        copiedFor.current = setTimeout(() => setHasCopied(false), 1600)
    }

    const body = highlighted ? (
        <div
            dangerouslySetInnerHTML={{ __html: highlighted }}
        />
    ) : (
        <pre>
            <code>{code}</code>
        </pre>
    )

    return (
        <div
            ref={scroller}
            className={classes.codeBlock}
            data-language={grammar ?? undefined}
            data-wrapped={isWrapped || undefined}
        >
            {grammar && <div className={classes.codeHeader}>{grammar}</div>}

            <div className={classes.codeActions}>
                {canCopy && (
                    <Tooltip
                        label={hasCopied ? t('Copied') : t('Copy')}
                        openDelay={500}
                        position="left"
                    >
                        <UnstyledButton
                            className={classes.codeAction}
                            onClick={copy}
                            aria-label={t('Copy this code')}
                            data-copied={hasCopied || undefined}
                        >
                            {hasCopied ? (
                                <IconCheck size={15} stroke={1.9} />
                            ) : (
                                <IconCopy size={15} stroke={1.6} />
                            )}
                        </UnstyledButton>
                    </Tooltip>
                )}

                <Tooltip label={t('Wrap lines')} openDelay={500} position="left">
                    <UnstyledButton
                        className={`${classes.codeAction} ${classes.wrapToggle}`}
                        onClick={toggle}
                        aria-label={t('Wrap lines')}
                        aria-pressed={isWrapped}
                        data-on={isWrapped || undefined}
                    >
                        <IconTextWrap size={15} stroke={1.6} />
                    </UnstyledButton>
                </Tooltip>
            </div>
            {body}
        </div>
    )
}
