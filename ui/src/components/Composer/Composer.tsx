import { t } from '@shared/i18n'
import { useState } from 'react'
import {
    ActionIcon,
    Button,
    FileButton,
    Group,
    Menu,
    Modal,
    NumberInput,
    SegmentedControl,
    Select,
    Stack,
    Text,
    Textarea,
    TextInput,
    Tooltip
} from '@mantine/core'
import {
    IconArrowDownToArc,
    IconArrowUp,
    IconClock,
    IconPaperclip,
    IconPlayerStopFilled,
    IconSettings,
    IconWebhook,
    IconX
} from '@tabler/icons-react'
import type {
    PermissionMode,
    ScheduledSend,
    ScheduledSendState,
    SlashCommand
} from '@shared/session-events'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { useKeptState } from '@renderer/hooks/useKeptState'
import { useSlashCommands } from '@renderer/hooks/useSlashCommands'
import { CommandPicker, matchCommands } from '@renderer/components/CommandPicker'
import { AutoContinueDialog } from '@renderer/components/AutoContinueDialog'
import { SubscriptionDialog } from '@renderer/components/SubscriptionDialog'
import { commandQuery } from '@renderer/lib/slash-command'
import { ModelPicker } from '@renderer/components/ModelPicker'
import { PermissionModePicker } from '@renderer/components/PermissionModePicker'
import type { DraftAttachment } from '@renderer/hooks/useAttachments'
import { FileChip } from './FileChip'
import classes from './Composer.module.css'
import { useLongPress } from '@renderer/hooks/useLongPress'

interface ComposerProps {
    onSend: (prompt: string) => void
    onSchedule: (prompt: string, dueAt: number) => Promise<ScheduledSend | null>
    onCancelScheduled: (id: string) => void
    canSchedule: boolean
    scheduled: ScheduledSendState | null
    onInterrupt: () => void
    onBackground: () => void
    canBackground: boolean
    attachments: DraftAttachment[]
    onAttach: (files: readonly File[]) => Promise<void>
    onRemoveAttachment: (path: string) => void
    returned: { text: string; at: number } | null
    isThinking: boolean
    isBlocked: boolean
    currentModel: string | null
    permissionMode: PermissionMode | null
    onPermissionMode: (mode: PermissionMode) => void
    sessionKey: string
    sessions: IndexedSession[]
}

function localDateTimeValue(time: number): string {
    const date = new Date(time)
    const pad = (value: number): string => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
        date.getHours()
    )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function scheduledClock(time: number): string {
    const at = new Date(time)
    const pad = (value: number): string => String(value).padStart(2, '0')
    return `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

export function Composer({
    onSend,
    onSchedule,
    onCancelScheduled,
    canSchedule,
    scheduled,
    onInterrupt,
    onBackground,
    canBackground,
    attachments,
    onAttach,
    onRemoveAttachment,
    isThinking,
    isBlocked,
    currentModel,
    permissionMode,
    onPermissionMode,
    returned,
    sessionKey,
    sessions
}: ComposerProps): React.JSX.Element {
    const [draft, setDraft] = useKeptState('draft:' + sessionKey, '')
    const [scheduleOpen, setScheduleOpen] = useState(false)
    const [autoContinueOpen, setAutoContinueOpen] = useState(false)
    const [subscriptionsOpen, setSubscriptionsOpen] = useState(false)
    const sendLongPress = useLongPress()
    const [scheduleMode, setScheduleMode] = useState<'relative' | 'absolute'>('relative')
    const [relativeAmount, setRelativeAmount] = useState<number | string>(10)
    const [relativeUnit, setRelativeUnit] = useState<'seconds' | 'minutes' | 'hours'>('minutes')
    const [absoluteAt, setAbsoluteAt] = useState('')
    const [scheduleError, setScheduleError] = useState<string | null>(null)
    const [lastReturned, setLastReturned] = useState(returned)

    if (returned !== lastReturned) {
        setLastReturned(returned)
        if (returned) setDraft(returned.text)
    }

    const submit = (): void => {
        if (!draft.trim() || isBlocked) return
        onSend(draft)
        setDraft('')
    }

    const openSchedule = (): void => {
        if (!draft.trim() || isBlocked || !canSchedule) return

        setScheduleMode('relative')
        setRelativeAmount(10)
        setRelativeUnit('minutes')
        setAbsoluteAt(localDateTimeValue(Date.now() + 10 * 60_000))
        setScheduleError(null)
        setScheduleOpen(true)
    }

    const submitSchedule = async (): Promise<void> => {
        const amount = typeof relativeAmount === 'number' ? relativeAmount : Number(relativeAmount)
        const unitMs =
            relativeUnit === 'hours' ? 3_600_000 : relativeUnit === 'seconds' ? 1_000 : 60_000
        const dueAt =
            scheduleMode === 'relative'
                ? Date.now() + amount * unitMs
                : new Date(absoluteAt).getTime()

        if (!Number.isFinite(dueAt) || dueAt <= Date.now()) {
            setScheduleError(t('Choose a time in the future.'))
            return
        }

        const result = await onSchedule(draft, dueAt)
        if (!result) {
            setScheduleError(t('Could not schedule this message.'))
            return
        }

        setDraft('')
        setScheduleOpen(false)
    }

    const cancelScheduled = (): void => {
        if (!scheduled) return
        onCancelScheduled(scheduled.id)
    }

    const commands = useSlashCommands()
    const query = isBlocked ? null : commandQuery(draft)
    const matches = query === null ? [] : matchCommands(commands, query)
    const isPickerOpen = matches.length > 0

    const [highlighted, setHighlighted] = useState(0)
    const [lastQuery, setLastQuery] = useState(query)
    if (query !== lastQuery) {
        setLastQuery(query)
        setHighlighted(0)
    }

    const choose = (command: SlashCommand): void => {
        const typed = `/${command.name}`
        if (command.argumentHint) {
            setDraft(`${typed} `)
            return
        }
        onSend(typed)
        setDraft('')
    }

    const complete = (command: SlashCommand): void => {
        setDraft(`/${command.name} `)
    }

    const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
        if (isPickerOpen) {
            const move = (delta: number): void => {
                event.preventDefault()
                setHighlighted((current) => {
                    const next = (current + delta) % matches.length
                    return next < 0 ? next + matches.length : next
                })
            }

            if (event.key === 'ArrowDown') return move(1)
            if (event.key === 'ArrowUp') return move(-1)
            if (event.key === 'Enter') {
                event.preventDefault()
                choose(matches[highlighted])
                return
            }
            if (event.key === 'Tab') {
                event.preventDefault()
                complete(matches[highlighted])
                return
            }
            if (event.key === 'Escape') {
                event.preventDefault()
                setDraft('')
                return
            }
        }

        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            submit()
        }
    }

    return (
        <div className={classes.field} data-blocked={isBlocked}>
            {isPickerOpen && (
                <CommandPicker
                    commands={matches}
                    highlighted={highlighted}
                    onHighlight={setHighlighted}
                    onChoose={choose}
                />
            )}

            {attachments.length > 0 && (
                <div className={classes.attachments}>
                    {attachments.map((one) => (
                        <FileChip
                            key={one.path}
                            name={one.name}
                            path={one.path}
                            preview={one.preview}
                            onRemove={() => onRemoveAttachment(one.path)}
                        />
                    ))}
                </div>
            )}

            {scheduled && (
                <div className={classes.scheduled}>
                    <IconClock size={13} stroke={1.7} />
                    <Text component="span" size="xs" className={classes.scheduledText}>
                        {scheduled.source === 'auto' ? t('Auto-continue at') : t('Sends at')}{' '}
                        {scheduledClock(scheduled.dueAt)} · {scheduled.text}
                    </Text>
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size={18}
                        onClick={cancelScheduled}
                        aria-label={t('Cancel scheduled send')}
                    >
                        <IconX size={11} stroke={2.2} />
                    </ActionIcon>
                </div>
            )}

            <Textarea
                autosize
                minRows={2}
                maxRows={7}
                variant="unstyled"
                classNames={{ input: classes.input }}
                placeholder={
                    isBlocked ? t('Answer the permission request first…') : t('Ask Claude…')
                }
                value={draft}
                disabled={isBlocked}
                onChange={(event) => setDraft(event.currentTarget.value)}
                onKeyDown={onKeyDown}
                onPaste={(event) => {
                    const files = [...(event.clipboardData?.files ?? [])]
                    if (files.length === 0) return

                    event.preventDefault()
                    void onAttach(files)
                }}
            />

            <Group justify="space-between" gap="xs" wrap="nowrap" className={classes.footer}>
                <Group gap={2} wrap="nowrap" className={classes.settings}>
                    <FileButton multiple onChange={(files) => void onAttach(files)}>
                        {(props) => (
                            <Tooltip label={t('Attach files')} openDelay={600}>
                                <ActionIcon
                                    {...props}
                                    variant="subtle"
                                    color="neutral"
                                    size="md"
                                    radius="xl"
                                    className={classes.attach}
                                    disabled={isBlocked}
                                    aria-label={t('Attach files')}
                                >
                                    <IconPaperclip size={16} stroke={1.7} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </FileButton>

                    <ModelPicker currentModel={currentModel} />
                    <PermissionModePicker mode={permissionMode} onChange={onPermissionMode} />
                </Group>

                <Group gap="xs" wrap="nowrap" className={classes.turnActions}>
                    {isThinking && (
                        <Tooltip
                            label={
                                canBackground
                                    ? t('Run in the background (Ctrl+B)')
                                    : t(
                                          'Nothing to background yet — waits for a command or a sub-agent'
                                      )
                            }
                            openDelay={600}
                        >
                            <ActionIcon
                                variant="default"
                                radius="xl"
                                size="lg"
                                className={classes.send}
                                disabled={!canBackground}
                                onClick={onBackground}
                                aria-label={t('Run the current turn in the background')}
                            >
                                <IconArrowDownToArc size={16} stroke={1.9} />
                            </ActionIcon>
                        </Tooltip>
                    )}

                    {isThinking && (
                        <ActionIcon
                            variant="default"
                            radius="xl"
                            size="lg"
                            className={classes.send}
                            onClick={onInterrupt}
                            aria-label={t('Stop the current turn')}
                        >
                            <IconPlayerStopFilled size={14} />
                        </ActionIcon>
                    )}

                    <Menu withinPortal position="top-end">
                        <Menu.ContextMenu disabled={isBlocked}>
                            <ActionIcon
                                {...sendLongPress}
                                variant="filled"
                                color="neutral"
                                radius="xl"
                                size="lg"
                                className={classes.send}
                                onClick={submit}
                                disabled={isBlocked}
                                data-empty={!draft.trim() || undefined}
                                aria-label={
                                    isThinking
                                        ? t('Send, queued behind the current turn')
                                        : t('Send')
                                }
                            >
                                <IconArrowUp size={19} stroke={2.2} />
                            </ActionIcon>
                        </Menu.ContextMenu>
                        <Menu.Dropdown>
                            <Menu.Item
                                leftSection={<IconClock size={14} stroke={1.6} />}
                                disabled={!draft.trim() || isBlocked || !canSchedule}
                                onClick={openSchedule}
                            >
                                {t('Schedule send…')}
                            </Menu.Item>
                            <Menu.Divider />
                            <Menu.Item
                                leftSection={<IconSettings size={14} stroke={1.6} />}
                                disabled={!canSchedule}
                                onClick={() => setAutoContinueOpen(true)}
                            >
                                {t('Auto-continue settings…')}
                            </Menu.Item>
                            <Menu.Item
                                leftSection={<IconWebhook size={14} stroke={1.6} />}
                                disabled={!canSchedule}
                                onClick={() => setSubscriptionsOpen(true)}
                            >
                                {t('Subscriptions…')}
                            </Menu.Item>
                        </Menu.Dropdown>
                    </Menu>
                </Group>
            </Group>

            <Modal
                opened={scheduleOpen}
                onClose={() => setScheduleOpen(false)}
                title={t('Schedule send')}
                centered
                radius="var(--shannon-radius)"
                portalProps={{ target: '#root' }}
                lockScroll={false}
            >
                <Stack gap="sm">
                    <SegmentedControl
                        fullWidth
                        value={scheduleMode}
                        onChange={(value) =>
                            setScheduleMode(value === 'absolute' ? 'absolute' : 'relative')
                        }
                        data={[
                            { label: t('Relative'), value: 'relative' },
                            { label: t('Absolute'), value: 'absolute' }
                        ]}
                    />

                    {scheduleMode === 'relative' ? (
                        <Group gap="xs" grow>
                            <NumberInput
                                label={t('Send after')}
                                min={1}
                                allowDecimal={false}
                                value={relativeAmount}
                                onChange={setRelativeAmount}
                            />
                            <Select
                                label={t('Unit')}
                                allowDeselect={false}
                                value={relativeUnit}
                                onChange={(value) =>
                                    setRelativeUnit(
                                        value === 'hours'
                                            ? 'hours'
                                            : value === 'seconds'
                                              ? 'seconds'
                                              : 'minutes'
                                    )
                                }
                                data={[
                                    { value: 'seconds', label: t('Seconds') },
                                    { value: 'minutes', label: t('Minutes') },
                                    { value: 'hours', label: t('Hours') }
                                ]}
                            />
                        </Group>
                    ) : (
                        <TextInput
                            label={t('Send at')}
                            type="datetime-local"
                            step={1}
                            value={absoluteAt}
                            onChange={(event) => setAbsoluteAt(event.currentTarget.value)}
                        />
                    )}

                    {scheduleError && (
                        <Text size="xs" c="red">
                            {scheduleError}
                        </Text>
                    )}

                    <Group justify="flex-end" gap="xs">
                        <Button variant="default" onClick={() => setScheduleOpen(false)}>
                            {t('Cancel')}
                        </Button>
                        <Button onClick={() => void submitSchedule()}>{t('Schedule')}</Button>
                    </Group>
                </Stack>
            </Modal>

            {autoContinueOpen && (
                <AutoContinueDialog
                    sessionId={sessionKey}
                    sessions={sessions}
                    onClose={() => setAutoContinueOpen(false)}
                />
            )}
            {subscriptionsOpen && (
                <SubscriptionDialog
                    sessionId={sessionKey}
                    onClose={() => setSubscriptionsOpen(false)}
                />
            )}
        </div>
    )
}
