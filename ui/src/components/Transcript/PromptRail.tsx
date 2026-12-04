import { t } from '@shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { RailPrompt } from './prompt-rail'
import classes from './Transcript.module.css'

export function PromptRail({
    prompts,
    activeId,
    onGo
}: {
    prompts: RailPrompt[]
    activeId: number | null
    onGo: (turnId: number) => void
}): React.JSX.Element | null {
    const [shown, setShown] = useState<{ index: number; top: number } | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current)
        },
        []
    )

    const clear = (): void => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = null
        setShown(null)
    }

    const show = (index: number, mark: HTMLElement): void => {
        if (timer.current) clearTimeout(timer.current)
        const next = { index, top: mark.offsetTop }

        if (shown) {
            setShown(next)
            return
        }

        timer.current = setTimeout(() => setShown(next), 70)
    }

    if (prompts.length < 2) return null

    const card = shown ? prompts[shown.index] : null

    return (
        <div
            className={classes.rail}
            aria-label={t('Prompts in this conversation')}
            onPointerLeave={clear}
        >
            {prompts.map((prompt, index) => (
                <button
                    key={prompt.id}
                    type="button"
                    className={classes.railMark}
                    data-active={prompt.id === activeId || undefined}
                    onPointerEnter={(event) => show(index, event.currentTarget)}
                    onFocus={(event) => show(index, event.currentTarget)}
                    onBlur={clear}
                    onClick={() => {
                        clear()
                        onGo(prompt.id)
                    }}
                    aria-label={t('Prompt {0}: {1}', { 0: index + 1, 1: prompt.text.slice(0, 60) })}
                    aria-current={prompt.id === activeId ? 'true' : undefined}
                >
                    <span className={classes.railLine} />
                </button>
            ))}

            {card && (
                <div className={classes.railCard} style={{ top: shown?.top }} aria-hidden="true">
                    <div className={classes.railAsk}>{card.text}</div>
                    {card.answer && <div className={classes.railAnswer}>{card.answer}</div>}
                </div>
            )}
        </div>
    )
}
