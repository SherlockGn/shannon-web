import { t } from '@shared/i18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Text } from '@mantine/core'
import { IconChevronRight } from '@tabler/icons-react'
import type { BackgroundTask } from '@shared/session-events'
import type { TranscriptEntry } from '@renderer/hooks/useClaudeSession'
import { Transcript } from '@renderer/components/Transcript'
import { SidePane } from '@renderer/components/SidePane'
import { isJobVisible } from './jobs'
import classes from './StatusPanes.module.css'

const TYPE_NAMES: Record<string, string> = {
    local_bash: t('Shell'),
    shell: t('Shell'),
    local_agent: t('Sub-agents'),
    subagent: t('Sub-agents'),
    monitor: t('Monitors'),
    local_workflow: t('Workflows'),
    workflow: t('Workflows')
}

function typeName(type: string): string {
    const known = TYPE_NAMES[type]
    if (known) return known

    const words = type.replace(/[_-]+/g, ' ').trim()
    return words.charAt(0).toUpperCase() + words.slice(1)
}

function duration(ms: number): string {
    if (ms < 1000) return `${ms}ms`
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`

    const minutes = Math.floor(ms / 60_000)
    const seconds = Math.floor((ms % 60_000) / 1000)
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}

function isRunning(task: BackgroundTask): boolean {
    return task.detail?.status === undefined || task.detail.status === 'running'
}

export function JobsPane({
    tasks,
    childEntries,
    onStop,
    onClose
}: {
    tasks: BackgroundTask[]
    childEntries: Record<string, TranscriptEntry[]>
    onStop: (taskId: string) => void
    onClose: () => void
}): React.JSX.Element {
    const visible = tasks.filter(isJobVisible)

    const shown = visible
        .slice()
        .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))

    const running = shown.filter(isRunning)
    const finished = shown.filter((task) => !isRunning(task))

    const [openId, setOpenId] = useState<string | null>(null)
    const open = visible.find((task) => task.id === openId) ?? null

    if (open) {
        return (
            <TaskDetail
                task={open}
                childEntries={childEntries}
                onBack={() => setOpenId(null)}
                onClose={onClose}
            />
        )
    }

    return (
        <SidePane title={t('Tasks')} onClose={onClose}>
            {visible.length === 0 ? (
                <Text className={classes.empty}>
                    {t('Nothing has run beside the conversation yet.')}
                </Text>
            ) : (
                <>
                    <TaskGroup
                        title={t('Running')}
                        tasks={running}
                        defaultOpen
                        onOpen={setOpenId}
                        onStop={onStop}
                    />
                    <TaskGroup
                        title={t('Completed')}
                        tasks={finished}
                        onOpen={setOpenId}
                        onStop={onStop}
                    />
                </>
            )}
        </SidePane>
    )
}

function TaskGroup({
    title,
    tasks,
    defaultOpen = false,
    onOpen,
    onStop
}: {
    title: string
    tasks: BackgroundTask[]
    defaultOpen?: boolean
    onOpen: (taskId: string) => void
    onStop: (taskId: string) => void
}): React.JSX.Element | null {
    if (tasks.length === 0) return null

    return (
        <details className={classes.taskGroup} open={defaultOpen}>
            <summary className={classes.taskGroupSummary}>
                <IconChevronRight
                    size={14}
                    stroke={1.8}
                    className={classes.taskGroupChevron}
                    aria-hidden
                />
                {title}
                <span className={classes.taskGroupCount}>{tasks.length}</span>
            </summary>

            <div className={classes.list}>
                {tasks.map((task) => (
                    <TaskRow
                        key={task.id}
                        task={task}
                        onOpen={() => onOpen(task.id)}
                        onStop={() => onStop(task.id)}
                    />
                ))}
            </div>
        </details>
    )
}

function TaskRow({
    task,
    onOpen,
    onStop
}: {
    task: BackgroundTask
    onOpen: () => void
    onStop: () => void
}): React.JSX.Element {
    return (
        <div className={classes.taskRow}>
            <button type="button" className={classes.taskOpen} onClick={onOpen}>
                <span className={classes.rowHead}>
                    <Text component="span" className={classes.name}>
                        {task.description}
                    </Text>
                </span>
                <Text component="span" className={classes.detail}>
                    {[
                        task.detail?.subagentType ?? typeName(task.type),
                        task.isBackgrounded ? 'background' : null,
                        task.detail?.status && task.detail.status !== 'running'
                            ? task.detail.status === 'completed'
                                ? null
                                : task.detail.status
                            : null,
                        task.detail?.durationMs !== undefined
                            ? duration(task.detail.durationMs)
                            : null
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </Text>
            </button>

            {isRunning(task) && (
                <Button
                    variant="default"
                    size="compact-xs"
                    className={classes.taskStop}
                    onClick={onStop}
                >
                    {t('Stop')}
                </Button>
            )}
        </div>
    )
}


const OUTPUT_POLL_MS = 1000

const FOLLOW_SLACK_PX = 24
function TaskDetail({
    task,
    childEntries,
    onBack,
    onClose
}: {
    task: BackgroundTask
    childEntries: Record<string, TranscriptEntry[]>
    onBack: () => void
    onClose: () => void
}): React.JSX.Element {
    const detail = task.detail
    const entries = detail?.toolUseId ? childEntries[detail.toolUseId] : undefined
    const hasTranscript = entries !== undefined && entries.length > 0

    const [output, setOutput] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(false)

    const isRunning = detail?.status === undefined || detail.status === 'running'

    useEffect(() => {
        if (hasTranscript) return

        let isCurrent = true

        const read = (isFirst: boolean): void => {
            if (isFirst) setIsLoading(true)

            void window.api.session
                .taskOutput(task.id)
                .then((text) => {
                    if (isCurrent) setOutput(text)
                })
                .finally(() => {
                    if (isCurrent && isFirst) setIsLoading(false)
                })
        }

        read(true)
        if (!isRunning)
            return () => {
                isCurrent = false
            }

        const timer = setInterval(() => read(false), OUTPUT_POLL_MS)
        return () => {
            isCurrent = false
            clearInterval(timer)
        }
    }, [task.id, hasTranscript, isRunning])

    if (hasTranscript) {
        return (
            <SidePane
                title={task.description}
                subtitle={detail?.subagentType ?? typeName(task.type)}
                onBack={onBack}
                onClose={onClose}
                flush
            >

                <Transcript
                    entries={entries}
                    inPanel
                    isThinking={false}
                    isWaitingForUser={false}
                    isStarting={false}
                    turnStartedAt={null}
                    isPartial={false}
                    onLoadEarlier={() => {}}
                    isActive={false}
                />
            </SidePane>
        )
    }

    const stats: string[] = []
    if (detail?.durationMs !== undefined) stats.push(duration(detail.durationMs))
    if (detail?.toolUses !== undefined) {
        stats.push(
            detail.toolUses === 1 ? t('1 tool call') : t('{0} tool calls', { 0: detail.toolUses })
        )
    }
    if (detail?.totalTokens !== undefined) {
        stats.push(t('{0} tokens', { 0: detail.totalTokens.toLocaleString() }))
    }

    return (
        <SidePane
            title={task.description}
            subtitle={detail?.subagentType ?? typeName(task.type)}
            onBack={onBack}
            onClose={onClose}
        >
            <div className={classes.list}>
                {detail?.prompt && <Text className={classes.detail}>{detail.prompt}</Text>}

                {detail?.summary && <Text className={classes.summary}>{detail.summary}</Text>}

                {stats.length > 0 && <Text className={classes.detail}>{stats.join(' · ')}</Text>}

                {isLoading && output === null ? (
                    <Text className={classes.detail}>{t('Reading output…')}</Text>
                ) : output === null ? (
                    <Text className={classes.detail}>
                        {t('Nothing to read — this task did not write to a file.')}
                    </Text>
                ) : output === '' ? (
                    <Text className={classes.detail}>{t('Nothing written yet.')}</Text>
                ) : (
                    <div className={classes.outputWrap}>
                        <TaskOutput text={output} />
                    </div>
                )}
            </div>
        </SidePane>
    )
}

function TaskOutput({ text }: { text: string }): React.JSX.Element {
    const scroller = useRef<HTMLPreElement>(null)
    const isFollowing = useRef(true)

    useLayoutEffect(() => {
        const element = scroller.current
        if (!element || !isFollowing.current) return

        element.scrollTop = element.scrollHeight
    }, [text])

    return (
        <pre
            ref={scroller}
            className={classes.output}
            onScroll={(event) => {
                const element = event.currentTarget
                const fromBottom = element.scrollHeight - element.scrollTop - element.clientHeight
                isFollowing.current = fromBottom < FOLLOW_SLACK_PX
            }}
        >
            {text}
        </pre>
    )
}
