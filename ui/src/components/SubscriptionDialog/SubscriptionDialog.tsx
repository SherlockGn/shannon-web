import { t } from '@shared/i18n'
import { useEffect, useRef, useState } from 'react'
import {
    ActionIcon,
    Badge,
    Button,
    Checkbox,
    Group,
    Modal,
    Paper,
    ScrollArea,
    Stack,
    Switch,
    Text,
    Textarea,
    TextInput
} from '@mantine/core'
import { IconBrandWechat, IconPencil, IconPlus, IconTrash, IconWebhook } from '@tabler/icons-react'
import {
    DEFAULT_SESSION_SUBSCRIPTIONS,
    type SessionSubscriptions,
    type Subscription
} from '@shared/settings'
import { usePreferences, useSettings } from '@renderer/hooks/useSettings'
import { newId } from '@renderer/lib/uuid'

function isWebhookUrl(value: string): boolean {
    try {
        const url = new URL(value)
        return url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
        return false
    }
}

function isWebhookBody(value: string): boolean {
    try {
        JSON.parse(
            value.replace(/\{\{\s*message\s*\}\}/g, '""').replace(/\{\{\s*title\s*\}\}/g, '""')
        )
        return true
    } catch {
        return false
    }
}

function fallbackName(entry: Subscription): string {
    if (entry.name.trim()) return entry.name.trim()
    if (entry.kind === 'webhook') {
        try {
            return new URL(entry.url).host
        } catch {
            return 'Webhook'
        }
    }
    return t('WeChat')
}

function originOf(url: string): string {
    try {
        return new URL(url).origin
    } catch {
        return url
    }
}

function kindLabel(entry: Subscription): string {
    switch (entry.kind) {
        case 'webhook':
            return 'Webhook'
        case 'wechat':
            return t('WeChat')
        default:
            return t('Subscription')
    }
}

const WECHAT_STATUS: Record<string, string> = {
    wait: t('Waiting for the scan…'),
    scaned: t('Scanned — confirm on your phone'),
    confirmed: t('Connected'),
    expired: t('The QR code expired, a new one is on its way')
}

function WechatLoginModal({
    entryId,
    onClose,
    onConnected
}: {
    entryId: string
    onClose: () => void
    onConnected: (botId: string | undefined, userId: string | undefined) => void
}): React.JSX.Element {
    const callbacks = useRef({ onClose, onConnected })
    const [qr, setQr] = useState<string | null>(null)
    const [status, setStatus] = useState('wait')
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        callbacks.current = { onClose, onConnected }
    }, [onClose, onConnected])

    useEffect(() => {
        const stopQr = window.api.wechat.onQr((code) => {
            if (code.entryId === entryId) setQr(code.dataUrl)
        })
        const stopStatus = window.api.wechat.onStatus((next) => {
            if (next.entryId === entryId) setStatus(next.status)
        })
        const stopLogin = window.api.wechat.onLogin((result) => {
            if (result.entryId !== entryId) return
            if (result.ok) {
                callbacks.current.onConnected(result.botId, result.userId)
                callbacks.current.onClose()
            } else {
                setError(result.error ?? t('Login failed'))
            }
        })

        void window.api.wechat
            .startLogin(entryId)
            .catch((cause: unknown) => setError(String(cause)))

        return () => {
            stopQr()
            stopStatus()
            stopLogin()
            void window.api.wechat.cancelLogin(entryId)
        }
    }, [entryId])

    return (
        <Modal
            opened
            onClose={onClose}
            title={t('Connect WeChat')}
            centered
            size={380}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
        >
            <Stack align="center" gap="sm">
                {qr ? (
                    <img src={qr} alt={t('WeChat login QR code')} width={260} height={260} />
                ) : (
                    <Text size="sm" c="dimmed">
                        {t('Generating the QR code…')}
                    </Text>
                )}

                <Text size="sm">{WECHAT_STATUS[status] ?? status}</Text>

                {error && (
                    <Text size="xs" c="red" ta="center">
                        {error}
                    </Text>
                )}

                <Button variant="default" onClick={onClose}>
                    {t('Close')}
                </Button>
            </Stack>
        </Modal>
    )
}

function LibraryEditor({
    opened,
    entries,
    onClose,
    onSave,
    onUpsert
}: {
    opened: boolean
    entries: Subscription[]
    onClose: () => void
    onSave: (entries: Subscription[]) => void
    onUpsert: (entry: Subscription) => void
}): React.JSX.Element {
    const [draft, setDraft] = useState<Subscription[]>(entries)
    const [loginFor, setLoginFor] = useState<string | null>(null)

    const addWechat = (): void => {
        const id = newId()
        setDraft((current) => [...current, { id, name: t('WeChat iLink bot'), kind: 'wechat' }])
        setLoginFor(id)
    }

    const save = (): void => {
        onSave(draft)
        onClose()
    }

    const setName = (id: string, name: string): void => {
        setDraft((current) =>
            current.map((entry) => (entry.id === id ? { ...entry, name } : entry))
        )
    }

    const editWebhook = (
        id: string,
        next: Partial<Extract<Subscription, { kind: 'webhook' }>>
    ): void => {
        setDraft((current) =>
            current.map((entry) =>
                entry.id === id && entry.kind === 'webhook' ? { ...entry, ...next } : entry
            )
        )
    }

    return (
        <>
            <Modal
                opened={opened}
                onClose={onClose}
                title={t('Global subscriptions')}
                centered
                size={560}
                radius="var(--shannon-radius)"
                portalProps={{ target: '#root' }}
                lockScroll={false}
            >
                <Stack gap="sm">
                    <Text size="xs" c="dimmed">
                        {t(
                            "Shared across conversations. {message} is the reply; {title} is the session's name.",
                            { message: '{{ message }}', title: '{{ title }}' }
                        )}
                    </Text>

                    <ScrollArea h={360} type="auto" offsetScrollbars>
                        <Stack gap="xs" pr="xs">
                            {draft.length === 0 ? (
                                <Text size="xs" c="dimmed" ta="center" py="md">
                                    {t('No subscriptions yet.')}
                                </Text>
                            ) : (
                                draft.map((entry) => (
                                    <Paper key={entry.id} withBorder p="xs" radius="md">
                                        <Stack gap={6}>
                                            <Group gap={6} wrap="nowrap">
                                                {entry.kind === 'wechat' ? (
                                                    <IconBrandWechat size={14} stroke={1.7} />
                                                ) : (
                                                    <IconWebhook size={14} stroke={1.7} />
                                                )}
                                                <TextInput
                                                    variant="unstyled"
                                                    placeholder={t('Name')}
                                                    value={entry.name}
                                                    onChange={(event) =>
                                                        setName(entry.id, event.currentTarget.value)
                                                    }
                                                    style={{ flex: 1 }}
                                                />
                                                <Badge size="xs" variant="light" color="gray">
                                                    {kindLabel(entry)}
                                                </Badge>
                                                <ActionIcon
                                                    variant="subtle"
                                                    color="neutral"
                                                    onClick={() =>
                                                        setDraft((current) =>
                                                            current.filter(
                                                                (one) => one.id !== entry.id
                                                            )
                                                        )
                                                    }
                                                    aria-label={t('Remove subscription')}
                                                >
                                                    <IconTrash size={14} stroke={1.6} />
                                                </ActionIcon>
                                            </Group>

                                            {entry.kind === 'webhook' && (
                                                <>
                                                    <TextInput
                                                        size="xs"
                                                        placeholder="https://example.com/hook"
                                                        value={entry.url}
                                                        error={
                                                            entry.url.trim() !== '' &&
                                                            !isWebhookUrl(entry.url)
                                                                ? t('Must be an http or https URL')
                                                                : undefined
                                                        }
                                                        onChange={(event) =>
                                                            editWebhook(entry.id, {
                                                                url: event.currentTarget.value
                                                            })
                                                        }
                                                    />

                                                    <Textarea
                                                        size="xs"
                                                        autosize
                                                        minRows={2}
                                                        maxRows={5}
                                                        placeholder='{ "title": {{ title }}, "msg": {{ message }} }'
                                                        value={entry.body}
                                                        error={
                                                            !isWebhookBody(entry.body)
                                                                ? t(
                                                                      'Must be valid JSON after {{ message }} and {{ title }} are replaced'
                                                                  )
                                                                : undefined
                                                        }
                                                        onChange={(event) =>
                                                            editWebhook(entry.id, {
                                                                body: event.currentTarget.value
                                                            })
                                                        }
                                                    />
                                                </>
                                            )}

                                            {entry.kind === 'wechat' && (
                                                <Group justify="space-between" gap="xs">
                                                    <Text size="xs" c="dimmed">
                                                        {entry.userId
                                                            ? `User ${entry.userId.slice(0, 10)}`
                                                            : t('Not connected')}
                                                    </Text>
                                                    {!entry.userId && (
                                                        <Button
                                                            variant="default"
                                                            size="compact-xs"
                                                            leftSection={
                                                                <IconBrandWechat
                                                                    size={12}
                                                                    stroke={1.7}
                                                                />
                                                            }
                                                            onClick={() => setLoginFor(entry.id)}
                                                        >
                                                            {t('Scan to log in')}
                                                        </Button>
                                                    )}
                                                </Group>
                                            )}
                                        </Stack>
                                    </Paper>
                                ))
                            )}
                        </Stack>
                    </ScrollArea>

                    <Group justify="space-between">
                        <Group gap="xs">
                            <Button
                                variant="subtle"
                                size="compact-sm"
                                leftSection={<IconPlus size={13} stroke={1.8} />}
                                onClick={() =>
                                    setDraft((current) => [
                                        ...current,
                                        {
                                            id: newId(),
                                            name: '',
                                            kind: 'webhook',
                                            url: '',
                                            body: '{\n    "msg": {{ message }}\n}'
                                        }
                                    ])
                                }
                            >
                                {t('Add webhook')}
                            </Button>
                            <Button
                                variant="subtle"
                                size="compact-sm"
                                leftSection={<IconBrandWechat size={13} stroke={1.8} />}
                                onClick={addWechat}
                            >
                                {t('Add WeChat')}
                            </Button>
                        </Group>
                        <Group gap="xs">
                            <Button variant="default" onClick={onClose}>
                                {t('Cancel')}
                            </Button>
                            <Button onClick={save}>{t('Save')}</Button>
                        </Group>
                    </Group>
                </Stack>
            </Modal>

            {loginFor && (
                <WechatLoginModal
                    entryId={loginFor}
                    onClose={() => setLoginFor(null)}
                    onConnected={(botId, userId) => {
                        const entry = draft.find((one) => one.id === loginFor)
                        if (!entry || entry.kind !== 'wechat') return

                        const connected: Subscription = {
                            ...entry,
                            ...(botId !== undefined && { botId }),
                            ...(userId !== undefined && { userId })
                        }
                        setDraft((current) => {
                            const next = current.flatMap((one): Subscription[] => {
                                if (one.kind !== 'wechat') return [one]
                                if (one.id === entry.id) return [connected]
                                if (userId !== undefined && one.userId === userId) return []
                                return [one]
                            })
                            if (!next.some((one) => one.kind === 'wechat' && one.id === entry.id)) {
                                next.push(connected)
                            }
                            return next
                        })

                        onUpsert(connected)
                    }}
                />
            )}
        </>
    )
}

export function SubscriptionDialog({
    sessionId,
    onClose
}: {
    sessionId: string
    onClose: () => void
}): React.JSX.Element {
    const { preferences, update: updatePreferences } = usePreferences()
    const { settings, update: updateSettings } = useSettings()
    const [draft, setDraft] = useState<SessionSubscriptions>(() =>
        structuredClone(
            preferences.sessionSubscriptions[sessionId] ?? DEFAULT_SESSION_SUBSCRIPTIONS
        )
    )
    const [libraryOpen, setLibraryOpen] = useState(false)

    const library = settings.sessions.subscriptionLibrary

    const patch = (next: Partial<SessionSubscriptions>): void => {
        setDraft((current) => ({ ...current, ...next }))
    }

    const save = (): void => {
        updatePreferences((current) => ({
            sessionSubscriptions: {
                ...current.sessionSubscriptions,
                [sessionId]: structuredClone(draft)
            }
        }))
        onClose()
    }

    const toggle = (id: string, on: boolean): void => {
        setDraft((current) => ({
            ...current,
            items: on ? [...current.items, id] : current.items.filter((one) => one !== id)
        }))
    }

    return (
        <>
            <Modal
                opened
                onClose={onClose}
                title={t('Subscriptions')}
                centered
                size={560}
                radius="var(--shannon-radius)"
                portalProps={{ target: '#root' }}
                lockScroll={false}
            >
                <Stack gap="md">
                    <Switch
                        checked={draft.enabled}
                        onChange={(event) => patch({ enabled: event.currentTarget.checked })}
                        label={t('Enable subscriptions')}
                    />

                    <Switch
                        checked={draft.allMessages}
                        onChange={(event) => patch({ allMessages: event.currentTarget.checked })}
                        label={t('Subscribe all messages')}
                        description={t('When off, only the last message of each turn is sent.')}
                    />

                    <div>
                        <Group justify="space-between" mb={4}>
                            <Text size="sm" fw={500}>
                                {t('Subscriptions')}
                            </Text>
                            <Button
                                variant="transparent"
                                color="gray"
                                size="compact-xs"
                                fz="xs"
                                w="fit-content"
                                px={4}
                                leftSection={<IconPencil size={12} stroke={1.7} />}
                                onClick={() => setLibraryOpen(true)}
                            >
                                {t('Manage subscriptions…')}
                            </Button>
                        </Group>

                        {library.length === 0 ? (
                            <Text size="xs" c="dimmed" ta="center" py="md">
                                {t('No subscriptions yet. Add one under “Manage subscriptions…”.')}
                            </Text>
                        ) : (
                            <Stack gap={6} mt={4}>
                                {library.map((entry) => (
                                    <Checkbox
                                        key={entry.id}
                                        checked={draft.items.includes(entry.id)}
                                        onChange={(event) =>
                                            toggle(entry.id, event.currentTarget.checked)
                                        }
                                        label={
                                            <Group gap={6} wrap="nowrap">
                                                <Text size="sm" lineClamp={1}>
                                                    {fallbackName(entry)}
                                                </Text>
                                                <Badge size="xs" variant="light" color="gray">
                                                    {kindLabel(entry)}
                                                </Badge>
                                                <Text size="xs" c="dimmed" lineClamp={1}>
                                                    {entry.kind === 'webhook'
                                                        ? originOf(entry.url)
                                                        : entry.userId
                                                          ? entry.userId.slice(0, 10)
                                                          : 'iLink bot'}
                                                </Text>
                                            </Group>
                                        }
                                    />
                                ))}

                                {draft.enabled && draft.items.length === 0 && (
                                    <Text size="xs" c="orange" ta="center">
                                        {t('Nothing is selected, so nothing will be sent.')}
                                    </Text>
                                )}
                            </Stack>
                        )}
                    </div>

                    <Group justify="flex-end">
                        <Button onClick={save}>{t('Done')}</Button>
                    </Group>
                </Stack>
            </Modal>

            {libraryOpen && (
                <LibraryEditor
                    opened
                    entries={library}
                    onClose={() => setLibraryOpen(false)}
                    onSave={(entries) =>
                        updateSettings({ sessions: { subscriptionLibrary: entries } })
                    }
                    onUpsert={(entry) =>
                        updateSettings((current) => {
                            const stored = current.sessions.subscriptionLibrary.filter(
                                (one) =>
                                    one.kind !== 'wechat' ||
                                    one.id === entry.id ||
                                    entry.kind !== 'wechat' ||
                                    entry.userId === undefined ||
                                    one.userId !== entry.userId
                            )
                            const existing = stored.find((one) => one.id === entry.id)

                            let merged: Subscription = entry
                            if (entry.kind === 'wechat' && existing?.kind === 'wechat') {
                                merged = {
                                    ...entry,
                                    ...(entry.botId === undefined && existing.botId !== undefined
                                        ? { botId: existing.botId }
                                        : {}),
                                    ...(entry.userId === undefined && existing.userId !== undefined
                                        ? { userId: existing.userId }
                                        : {})
                                }
                            }

                            return {
                                sessions: {
                                    subscriptionLibrary: existing
                                        ? stored.map((one) => (one.id === entry.id ? merged : one))
                                        : [...stored, merged]
                                }
                            }
                        })
                    }
                />
            )}
        </>
    )
}
