import { t } from '@shared/i18n'
import { dropKeptState, useKeptState } from '@renderer/hooks/useKeptState'
import { Badge, Button, Group, Text, TextInput, ThemeIcon } from '@mantine/core'
import { IconCheck, IconPencil } from '@tabler/icons-react'
import { useEffect } from 'react'
import type { TranscriptEntry } from '@renderer/hooks/sessionReducer'
import classes from './QuestionCard.module.css'

type QuestionEntry = Extract<TranscriptEntry, { kind: 'question' }>

export function QuestionCard({
    entry,
    onAnswer
}: {
    entry: QuestionEntry
    onAnswer?: (requestId: string, answers: string[][], response?: string) => void
}): React.JSX.Element {
    const [picked, setPicked] = useKeptState<Record<number, string[]>>(
        'question:' + entry.requestId,
        {}
    )
    const [typed, setTyped] = useKeptState<Record<number, string>>(
        'question-text:' + entry.requestId,
        {}
    )
    const [step, setStep] = useKeptState('question-step:' + entry.requestId, 0)
    const isAnswered = entry.answers !== null

    useEffect(() => {
        if (!isAnswered && !entry.expired) return
        dropKeptState('question:' + entry.requestId)
        dropKeptState('question-text:' + entry.requestId)
        dropKeptState('question-step:' + entry.requestId)
    }, [isAnswered, entry.expired, entry.requestId])

    const answer = (answers: string[][], response?: string): void => {
        dropKeptState('question:' + entry.requestId)
        dropKeptState('question-text:' + entry.requestId)
        dropKeptState('question-step:' + entry.requestId)
        onAnswer?.(entry.requestId, answers, response)
    }

    const total = entry.questions.length
    const isLast = step >= total - 1

    const answerFor = (index: number): string[] => {
        const text = (typed[index] ?? '').trim()
        return text ? [text] : (picked[index] ?? [])
    }

    const send = (): void => {
        const answers = entry.questions.map((_question, index) => answerFor(index))
        const only = total === 1 ? (typed[0] ?? '').trim() : ''
        if (only) {
            answer(
                entry.questions.map(() => []),
                only
            )
            return
        }
        answer(answers)
    }

    const skip = (): void => {
        if (isLast) {
            answer(
                entry.questions.map((_question, index) => (index === step ? [] : answerFor(index)))
            )
            return
        }
        setPicked((current) => ({ ...current, [step]: [] }))
        setTyped((current) => ({ ...current, [step]: '' }))
        setStep(step + 1)
    }

    const advance = (): void => (isLast ? send() : setStep(step + 1))

    const choose = (index: number, label: string, multiSelect: boolean): void => {
        setTyped((current) => (current[index] ? { ...current, [index]: '' } : current))

        setPicked((current) => {
            if (!multiSelect) return { ...current, [index]: [label] }
            const existing = current[index] ?? []
            return {
                ...current,
                [index]: existing.includes(label)
                    ? existing.filter((one) => one !== label)
                    : [...existing, label]
            }
        })
    }

    const write = (index: number, text: string): void => {
        setTyped((current) => ({ ...current, [index]: text }))
        if (!text.trim()) return
        setPicked((current) =>
            (current[index] ?? []).length > 0 ? { ...current, [index]: [] } : current
        )
    }

    if (!isAnswered && entry.expired) {
        return (
            <div className={classes.record}>
                {entry.questions.map((question) => (
                    <div key={question.question} className={classes.recordRow}>
                        <Text component="span" className={classes.recordAsk}>
                            {question.question}
                        </Text>
                        <Text component="span" className={classes.recordAnswer}>
                            {t('Unanswered')}
                        </Text>
                    </div>
                ))}
                <Text className={classes.expired}>
                    {t('Claude stopped waiting and carried on without an answer.')}
                </Text>
            </div>
        )
    }

    if (isAnswered) {
        return (
            <div className={classes.record}>
                {entry.response ? (
                    <div className={classes.recordRow}>
                        <Text component="span" className={classes.recordAsk}>
                            {entry.questions[0]?.question}
                        </Text>
                        <Text component="span" className={classes.recordAnswer}>
                            {entry.response}
                        </Text>
                    </div>
                ) : (
                    entry.questions.map((question, index) => (
                        <div key={question.question} className={classes.recordRow}>
                            <Text component="span" className={classes.recordAsk}>
                                {question.question}
                            </Text>
                            <Text component="span" className={classes.recordAnswer}>
                                {entry.answers?.[index]?.join(', ') || 'Skipped'}
                            </Text>
                        </div>
                    ))
                )}
            </div>
        )
    }

    const index = Math.min(Math.max(step, 0), total - 1)
    const question = entry.questions[index]
    const chosen = picked[index] ?? []
    const written = typed[index] ?? ''
    const hasAnswer = answerFor(index).length > 0

    return (
        <div className={classes.card}>
            <div className={classes.question}>
                <div className={classes.ask}>
                    {total > 1 && (
                        <Text component="p" className={classes.pager}>
                            {t('Question {current} of {total}', { current: index + 1, total })}
                        </Text>
                    )}

                    <Text component="p" className={classes.prompt}>
                        {question.question}
                    </Text>
                </div>

                <div className={classes.options}>
                    {question.options.map((option, position) => {
                        const isChosen = chosen.includes(option.label)
                        return (
                            <button
                                key={option.label}
                                type="button"
                                className={classes.option}
                                data-chosen={isChosen || undefined}
                                onClick={() => choose(index, option.label, question.multiSelect)}
                            >
                                <ThemeIcon
                                    size={22}
                                    radius="xl"
                                    variant={isChosen ? 'filled' : 'light'}
                                    color="neutral"
                                    className={classes.ordinal}
                                >
                                    {isChosen ? (
                                        <IconCheck size={13} stroke={2.4} />
                                    ) : (
                                        <span className={classes.ordinalDigit}>{position + 1}</span>
                                    )}
                                </ThemeIcon>
                                <span className={classes.body}>
                                    <Group gap={6} wrap="nowrap" align="center">
                                        <span className={classes.label}>
                                            {plainLabel(option.label)}
                                        </span>
                                        {isRecommended(option.label) && (
                                            <Badge
                                                size="xs"
                                                radius="sm"
                                                variant="light"
                                                color="neutral"
                                                tt="none"
                                            >
                                                {t('Recommended')}
                                            </Badge>
                                        )}
                                    </Group>
                                    {option.description && (
                                        <span className={classes.description}>
                                            {option.description}
                                        </span>
                                    )}
                                </span>
                            </button>
                        )
                    })}
                </div>
            </div>

            <div className={classes.other}>
                <ThemeIcon size={22} radius="xl" variant="light" color="neutral">
                    <IconPencil size={13} stroke={1.8} />
                </ThemeIcon>
                <TextInput
                    variant="unstyled"
                    className={classes.otherInput}
                    placeholder={t('Or tell Claude what to do instead')}
                    value={written}
                    onChange={(event) => write(index, event.currentTarget.value)}
                    onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.shiftKey) return
                        event.preventDefault()
                        if (!written.trim()) return
                        advance()
                    }}
                />

                {index > 0 && (
                    <Button
                        size="xs"
                        radius="xl"
                        variant="subtle"
                        color="neutral"
                        className={classes.action}
                        onClick={() => setStep(index - 1)}
                    >
                        {t('Previous')}
                    </Button>
                )}

                <Button
                    size="xs"
                    radius="xl"
                    variant="default"
                    className={classes.action}
                    onClick={skip}
                >
                    {t('Skip')}
                </Button>

                <Button
                    size="xs"
                    radius="xl"
                    color="neutral"
                    className={classes.action}
                    disabled={!hasAnswer}
                    onClick={advance}
                >
                    {isLast ? t('Send') : t('Next')}
                </Button>
            </div>
        </div>
    )
}

const RECOMMENDED = /[([（]?\s*(recommended|推荐|推薦|おすすめ|권장)\s*[)\]）]?\s*$/i

function isRecommended(label: string): boolean {
    return RECOMMENDED.test(label)
}

function plainLabel(label: string): string {
    return label.replace(RECOMMENDED, '').replace(/[-—–:,\s]+$/, '')
}
