import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { Tooltip, UnstyledButton } from '@mantine/core'
import { IconTextWrap } from '@tabler/icons-react'
import type { FileDiff } from '@shared/session-events'
import { useSettings } from '@renderer/hooks/useSettings'
import {
    CODE_THEMES,
    getHighlighterFor,
    resolveCodeTheme,
    resolveLanguage
} from '@renderer/lib/highlighter'
import classes from './Transcript.module.css'


export function DiffStat({
    additions,
    deletions
}: {
    additions: number
    deletions: number
}): React.JSX.Element {
    return (
        <span className={classes.diffStat}>
            {additions > 0 && <span data-kind="add">+{additions}</span>}
            {deletions > 0 && <span data-kind="del">−{deletions}</span>}
        </span>
    )
}

type Token = { content: string; style?: Record<string, string> }

function useDiffTokens(diff: FileDiff, enabled: boolean): Token[][][] | null {
    const { settings } = useSettings()
    const theme = resolveCodeTheme(settings.appearance.codeTheme)
    const [done, setDone] = useState<{ diff: FileDiff; tokens: Token[][][] } | null>(null)

    const grammar = enabled ? resolveLanguage(diff.filePath.split('.').pop()) : null

    useEffect(() => {
        if (!grammar) return
        let isStale = false

        void getHighlighterFor(grammar, theme)
            .then((highlighter) =>
                diff.hunks.map((hunk) => {
                    const code = hunk.lines.map((line) => line.slice(1)).join('\n')
                    const result = highlighter.codeToTokens(code, {
                        lang: grammar,
                        themes: {
                            light: CODE_THEMES[theme].light,
                            dark: CODE_THEMES[theme].dark
                        },
                        defaultColor: false
                    })
                    return result.tokens.map((line) =>
                        line.map((token) => ({
                            content: token.content,
                            style: token.htmlStyle as Record<string, string> | undefined
                        }))
                    )
                })
            )
            .then((next) => {
                if (!isStale) setDone({ diff, tokens: next })
            })
            .catch(() => {
            })

        return () => {
            isStale = true
        }
    }, [grammar, theme, diff])

    return enabled && done?.diff === diff ? done.tokens : null
}

export function DiffBody({
    diff,
    highlight = false
}: {
    diff: FileDiff
    highlight?: boolean
}): React.JSX.Element {
    const tokens = useDiffTokens(diff, highlight)

    const { settings, update } = useSettings()
    const isWrapped = settings.appearance.wrapCode

    const toggle = (): void =>
        update((current) => ({ appearance: { wrapCode: !current.appearance.wrapCode } }))

    return (
        <div className={classes.diff}>
            <div className={classes.diffActions}>
                <Tooltip label={t('Wrap lines')} openDelay={500} position="left">
                    <UnstyledButton
                        className={classes.diffWrapToggle}
                        onClick={toggle}
                        aria-label={t('Wrap lines')}
                        aria-pressed={isWrapped}
                        data-on={isWrapped || undefined}
                    >
                        <IconTextWrap size={15} stroke={1.6} />
                    </UnstyledButton>
                </Tooltip>
            </div>

            {diff.hunks.map((hunk, hunkIndex) => {
                let lineNumber = hunk.newStart
                return (
                    <div key={`${hunk.newStart}-${hunkIndex}`} className={classes.hunk}>
                        {hunk.lines.map((line, lineIndex) => {
                            const kind =
                                line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'context'
                            const shown = kind === 'del' ? null : lineNumber++
                            const coloured = tokens?.[hunkIndex]?.[lineIndex]
                            return (
                                <div key={lineIndex} className={classes.diffLine} data-kind={kind}>
                                    <span className={classes.diffGutter}>{shown ?? ''}</span>
                                    <span className={classes.diffText}>
                                        {coloured ? (
                                            <>
                                                {line[0]}
                                                {coloured.map((token, index) => (
                                                    <span key={index} style={token.style}>
                                                        {token.content}
                                                    </span>
                                                ))}
                                            </>
                                        ) : (
                                            line
                                        )}
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                )
            })}
        </div>
    )
}
