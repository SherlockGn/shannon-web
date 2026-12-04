import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import { ActionIcon, CopyButton, Group, Modal, Text, Tooltip, UnstyledButton } from '@mantine/core'
import { IconCheck, IconCopy, IconLoader2, IconShare2 } from '@tabler/icons-react'
import type { SessionCost } from '@shared/types'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { sessionCost, sessionPeerName, shareSession } from '@renderer/lib/api'
import { bytes, elapsed, relativeTime, tokens } from '@renderer/lib/format'
import { canCopy } from '@renderer/lib/clipboard'
import classes from './SessionProperties.module.css'

const ABSENT = '—'

function money(usd: number): string {
    return usd >= 1 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(4)}`
}

function timestamp(at: number | null): string {
    if (at === null) return ABSENT
    return `${new Date(at).toLocaleString()} · ${relativeTime(at)}`
}

function Row({
    label,
    value,
    isCopyable = false,
    isPending = false
}: {
    label: string
    value: string
    isCopyable?: boolean
    isPending?: boolean
}): React.JSX.Element {
    const isAbsent = value === ABSENT

    return (
        <div className={classes.row}>
            <dt className={classes.label}>{label}</dt>
            <dd className={classes.value} data-absent={isAbsent || undefined}>
                <span className={classes.valueText}>{value}</span>
                {isCopyable && canCopy && !isAbsent && !isPending && (
                    <CopyButton value={value} timeout={1200}>
                        {({ copied, copy }) => (
                            <Tooltip
                                label={copied ? t('Copied') : t('Copy')}
                                withArrow={false}
                                openDelay={300}
                            >
                                <UnstyledButton
                                    className={classes.copy}
                                    onClick={copy}
                                    aria-label={t('Copy {0}', { 0: label })}
                                >
                                    {copied ? (
                                        <IconCheck size={13} stroke={1.6} />
                                    ) : (
                                        <IconCopy size={13} stroke={1.6} />
                                    )}
                                </UnstyledButton>
                            </Tooltip>
                        )}
                    </CopyButton>
                )}
            </dd>
        </div>
    )
}

function Section({
    title,
    children
}: {
    title: string
    children: React.ReactNode
}): React.JSX.Element {
    return (
        <section className={classes.section}>
            <Text component="h3" className={classes.sectionTitle}>
                {title}
            </Text>
            <dl className={classes.rows}>{children}</dl>
        </section>
    )
}

export function SessionProperties({
    session,
    onClose
}: {
    session: IndexedSession
    onClose: () => void
}): React.JSX.Element {
    const [cost, setCost] = useState<SessionCost | null>(null)
    const [isReadingCost, setIsReadingCost] = useState(true)

    const [peerName, setPeerName] = useState<string | null>(null)
    const [isReadingPeerName, setIsReadingPeerName] = useState(true)

    useEffect(() => {
        let isCurrent = true

        void sessionCost(session.projectId, session.id)
            .then((found) => {
                if (isCurrent) setCost(found)
            })
            .finally(() => {
                if (isCurrent) setIsReadingCost(false)
            })

        return () => {
            isCurrent = false
        }
    }, [session.projectId, session.id])

    useEffect(() => {
        let isCurrent = true

        void sessionPeerName(session.id)
            .then((found) => {
                if (isCurrent) setPeerName(found)
            })
            .finally(() => {
                if (isCurrent) setIsReadingPeerName(false)
            })

        return () => {
            isCurrent = false
        }
    }, [session.id])

    const [shareState, setShareState] = useState<'idle' | 'working' | string>('idle')

    const share = (): void => {
        setShareState('working')
        void shareSession(session.projectId, session.id, session.customTitle ?? session.title)
            .then((made) => {
                if (!made) {
                    setShareState('idle')
                    return
                }
                setShareState(
                    t('Saved {0} to {1}', { 0: bytes(made.bytes), 1: made.path }) +
                        (made.hasSubagents ? ', with its sub-agent transcripts.' : '.')
                )
            })
            .catch((error: unknown) => {
                setShareState(t('Could not save it. {0}', { 0: String(error) }))
            })
    }

    const usage = session.usage
    const totalTokens = usage.input + usage.output + usage.cacheCreation + usage.cacheRead
    const diskBytes = session.sizeBytes + session.sidecarBytes

    const costValue = isReadingCost
        ? 'Reading…'
        : cost === null
          ? ABSENT
          : money(cost.totalCostUsd) + (cost.hasUnknownModelCost ? ' (at least)' : '')

    return (
        <Modal.Root
            opened
            onClose={onClose}
            centered
            size={560}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{
                title: classes.title,
                content: classes.content,
                body: classes.body
            }}
        >
            <Modal.Overlay />
            <Modal.Content>
                <Modal.Header>
                    <Modal.Title>{t('Session properties')}</Modal.Title>
                    <Group gap={2} wrap="nowrap">
                        <Tooltip
                            label={
                                shareState === 'working'
                                    ? 'Packing…'
                                    : t('Save this conversation as a zip')
                            }
                            position="bottom"
                        >
                            <ActionIcon
                                variant="subtle"
                                color="neutral"
                                size="md"
                                aria-label={t('Share this session')}
                                disabled={shareState === 'working'}
                                onClick={share}
                            >
                                {shareState === 'working' ? (
                                    <IconLoader2
                                        size={17}
                                        stroke={1.6}
                                        className={classes.spinning}
                                    />
                                ) : (
                                    <IconShare2 size={17} stroke={1.6} />
                                )}
                            </ActionIcon>
                        </Tooltip>
                        <Modal.CloseButton />
                    </Group>
                </Modal.Header>
                <Modal.Body>
                    <Section title={t('Names')}>
                        <Row label={t('Custom name')} value={session.customTitle ?? ABSENT} />
                        <Row label={t('AI name')} value={session.title ?? ABSENT} />
                        <Row label={t('First prompt')} value={session.firstPrompt ?? ABSENT} />
                        <Row label={t('Recap')} value={session.recap ?? ABSENT} />
                        <Row
                            label={t('Internal name')}
                            value={isReadingPeerName ? 'Reading…' : (peerName ?? ABSENT)}
                            isCopyable
                            isPending={isReadingPeerName}
                        />
                        {!isReadingPeerName && (
                            <Text className={classes.note}>
                                {peerName
                                    ? t(
                                          'How another session addresses this one. It goes when the session ends.'
                                      )
                                    : t('No name: only a running session has one.')}
                            </Text>
                        )}
                    </Section>

                    <Section title={t('Where')}>
                        <Row
                            label={t('Working directory')}
                            value={session.cwd ?? ABSENT}
                            isCopyable
                        />
                        <Row label={t('Project')} value={session.projectName} />
                        <Row label={t('Git branch')} value={session.gitBranch ?? ABSENT} />
                        <Row label={t('Session ID')} value={session.id} isCopyable />
                    </Section>

                    <Section title={t('Activity')}>
                        <Row label={t('Started')} value={timestamp(session.startedAt)} />
                        <Row label={t('Last active')} value={timestamp(session.endedAt)} />
                        <Row
                            label={t('Your messages')}
                            value={session.userMessages.toLocaleString()}
                        />
                        <Row
                            label={t("Claude's messages")}
                            value={session.assistantMessages.toLocaleString()}
                        />
                        <Row
                            label={t('Sub-agents')}
                            value={
                                session.subagentCount > 0 ? String(session.subagentCount) : ABSENT
                            }
                        />
                        <Row
                            label={t('Models')}
                            value={session.models.length > 0 ? session.models.join(', ') : ABSENT}
                        />
                    </Section>

                    <Section title={t('Tokens')}>
                        <Row label={t('Input')} value={tokens(usage.input)} />
                        <Row label={t('Output')} value={tokens(usage.output)} />
                        <Row label={t('Cache write')} value={tokens(usage.cacheCreation)} />
                        <Row label={t('Cache read')} value={tokens(usage.cacheRead)} />
                        <Row label={t('Total')} value={tokens(totalTokens)} />
                    </Section>

                    <Section title={t('Cost')}>
                        <Row
                            label={
                                cost && cost.source !== 'transcript'
                                    ? t('Cost')
                                    : t('Recorded cost')
                            }
                            value={costValue}
                        />
                        <Row
                            label={t('API time')}
                            value={cost ? elapsed(cost.apiDurationMs) || '<1s' : ABSENT}
                        />
                        <Row
                            label={t('Tool time')}
                            value={cost ? elapsed(cost.toolDurationMs) || '<1s' : ABSENT}
                        />
                        <Row
                            label={t('Lines changed')}
                            value={
                                cost && (cost.linesAdded > 0 || cost.linesRemoved > 0)
                                    ? `+${cost.linesAdded} −${cost.linesRemoved}`
                                    : ABSENT
                            }
                        />
                        {!isReadingCost && (cost === null || cost.source === 'transcript') && (
                            <Text className={classes.note}>
                                {cost === null
                                    ? t(
                                          'This transcript records no cost. Start the session to ask the CLI.'
                                      )
                                    : t(
                                          'What the transcript records, which stops partway through a long session. Start the session for the exact figure.'
                                      )}
                            </Text>
                        )}
                    </Section>

                    <Section title={t('On disk')}>
                        <Row label={t('Transcript')} value={bytes(session.sizeBytes)} />
                        <Row
                            label={t('Sub-agents and sidecars')}
                            value={session.sidecarBytes > 0 ? bytes(session.sidecarBytes) : ABSENT}
                        />
                        <Row label={t('Total')} value={bytes(diskBytes)} />
                    </Section>

                    {shareState !== 'idle' && shareState !== 'working' && (
                        <Text className={classes.note}>{shareState}</Text>
                    )}
                </Modal.Body>
            </Modal.Content>
        </Modal.Root>
    )
}
