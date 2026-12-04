import { t } from '@shared/i18n'
import { useEffect, useState } from 'react'
import {
    Button,
    Group,
    NumberInput,
    Select,
    Switch,
    Text,
    TextInput,
    UnstyledButton
} from '@mantine/core'
import {
    AUTO_REFRESH_MS,
    DEFAULT_SETTINGS,
    CONTENT_WIDTH_RANGE,
    FONT_SIZE_RANGE,
    PROSE_LAYOUTS,
    PROSE_STYLES,
    resolveProseLayout,
    resolveProseStyle,
    resolveSurfaceTint,
    SURFACE_TINTS,
    THEME_PREFIX,
    type Preferences,
    type Settings
} from '@shared/settings'
import { PREVIEW_SLOT, useThemeList, useThemeStyles } from '@renderer/hooks/useThemes'
import type { SettingsPatch } from '@renderer/hooks/useSettings'
import { CODE_THEMES, resolveCodeTheme } from '@renderer/lib/highlighter'
import { CodeBlock, Markdown } from '@renderer/components/Markdown'
import { BUILD_ID } from '@shared/build-id'
import pkg from '../../../package.json'
import classes from './SettingsPage.module.css'

const CURRENT_VERSION = `v${pkg.version}-${BUILD_ID}`

const PROSE_OPTIONS = PROSE_STYLES.map((one) => ({ value: one.value, label: t(one.label) }))
const TINT_OPTIONS = SURFACE_TINTS.map((one) => ({ value: one.value, label: t(one.label) }))
const BUILT_IN_LAYOUTS = PROSE_LAYOUTS.map((one) => ({ value: one.value, label: t(one.label) }))
const DEFAULT_LAYOUT = DEFAULT_SETTINGS.appearance.proseLayout

const APPEARANCE_FIELDS: Record<keyof Settings['appearance'], true> = {
    interfaceFontSize: true,
    sessionFontSize: true,
    showRecap: true,
    fontFamily: true,
    codeFontFamily: true,
    contentWidth: true,
    wrapCode: true,
    expandDiffs: true,
    codeTheme: true,
    proseStyle: true,
    proseLayout: true,
    colorScheme: true,
    surfaceTint: true,
    sessionBackground: true
}

const SESSION_FIELDS: Record<
    Exclude<keyof Settings['sessions'], 'autoContinue' | 'subscriptionLibrary' | 'wechatUsers'>,
    true
> = {
    recentSessions: true,
    maxLiveSessions: true,
    newSessionDirectory: true,
    notifyOnFinish: true,
    restoreSessions: true,
    autoRefresh: true,
    autoCheckUpdates: true,
    serverMode: true
}

const APPEARANCE_KEYS = Object.keys(APPEARANCE_FIELDS) as (keyof Settings['appearance'])[]
const SESSION_KEYS = Object.keys(SESSION_FIELDS) as (keyof Settings['sessions'])[]

const PROSE_SAMPLE = [
    '## What changed',
    '',
    'Renamed `parseHeader` in `src/reader.ts` — see the [notes](https://example.com).',
    '',
    '- `--resume` picks up the last conversation',
    '',
    '> The transcript is Claude Code’s file, not Shannon’s.',
    '',
    '| Step | Result |',
    '| ---- | ------ |',
    '| Read | 2 files |',
    '| Edit | 1 file |',
    '',
    '```bash',
    'claude --resume',
    '```'
].join('\n')

const CODE_THEME_OPTIONS = Object.entries(CODE_THEMES).map(([value, theme]) => ({
    value,
    label: theme.label
}))

const CODE_THEME_SAMPLE = `// Pick the pair you want to read code in.
export function summarise(runs: Run[]): string {
    const failed = runs.filter((run) => !run.ok).length
    if (failed === 0) return 'all clear'
    return \`\${failed} of \${runs.length} failed\`
}`

export function SettingsPage({
    settings,
    closeAction,
    onChange,
    onCloseActionChange,
    updateState,
    onCheckUpdate,
    onDownloadUpdate,
    onApplyUpdate
}: {
    settings: Settings
    closeAction: Preferences['closeAction']
    onChange: (patch: SettingsPatch) => void
    onCloseActionChange: (action: Preferences['closeAction']) => void
    updateState: import('@shared/settings').UpdateState
    onCheckUpdate: () => void
    onDownloadUpdate: () => void
    onApplyUpdate: () => void
}): React.JSX.Element {
    const [draft, setDraft] = useState<Settings>(settings)

    const [lastStored, setLastStored] = useState(settings)
    if (lastStored !== settings) {
        setLastStored(settings)
        setDraft(settings)
    }

    const edited =
        APPEARANCE_KEYS.some((key) => draft.appearance[key] !== settings.appearance[key]) ||
        SESSION_KEYS.some((key) => draft.sessions[key] !== settings.sessions[key])

    const edit = (patch: SettingsPatch): void =>
        setDraft((one) => ({
            appearance: { ...one.appearance, ...patch.appearance },
            sessions: { ...one.sessions, ...patch.sessions }
        }))

    const { themes, refresh } = useThemeList()

    useThemeStyles(draft.appearance.proseLayout, PREVIEW_SLOT)
    const [themeError, setThemeError] = useState<string | null>(null)

    const chosenLayout = resolveProseLayout(draft.appearance.proseLayout)
    const chosenTint = resolveSurfaceTint(draft.appearance.surfaceTint)
    const surfaceTint = SURFACE_TINTS.find((one) => one.value === chosenTint)
    const proseStyle = PROSE_STYLES.find(
        (one) => one.value === resolveProseStyle(draft.appearance.proseStyle)
    )
    const proseLayout = PROSE_LAYOUTS.find((one) => one.value === chosenLayout)
    const activeTheme = themes.find((one) => `${THEME_PREFIX}${one.id}` === chosenLayout) ?? null

    useEffect(() => {
        const saved = resolveSurfaceTint(settings.appearance.surfaceTint)
        document.documentElement.setAttribute('data-surface-tint', chosenTint)

        return () => document.documentElement.setAttribute('data-surface-tint', saved)
    }, [chosenTint, settings.appearance.surfaceTint])

    const layoutOptions = [
        ...BUILT_IN_LAYOUTS,
        ...themes.map((one) => ({
            value: `${THEME_PREFIX}${one.id}`,
            label: one.scheme === 'unknown' ? one.label : `${one.label} (${one.scheme})`
        }))
    ]

    const layoutHint = activeTheme
        ? t('An imported theme. Its own colours and shapes, applied to replies only.')
        : t('{description}. Changes the layout of headings, quotes, tables and code blocks.', {
              description: proseLayout ? t(proseLayout.hint) : ''
          })

    const importTheme = async (): Promise<void> => {
        setThemeError(null)
        const result = await window.api.themes.import()
        if (!result) return
        if ('error' in result) {
            setThemeError(result.error)
            return
        }
        await refresh()
        edit({ appearance: { proseLayout: `${THEME_PREFIX}${result.id}` } })
    }

    const removeTheme = async (id: string): Promise<void> => {
        await window.api.themes.remove(id)
        await refresh()
        edit({ appearance: { proseLayout: DEFAULT_LAYOUT } })
    }

    const fontSize = (value: number, apply: (size: number) => void): React.JSX.Element => (
        <NumberInput
            className={classes.control}
            value={value}
            onChange={(next) => {
                const size = typeof next === 'number' ? next : Number(next)
                if (Number.isFinite(size)) apply(size)
            }}
            min={FONT_SIZE_RANGE.min}
            max={FONT_SIZE_RANGE.max}
            step={1}
            suffix="px"
            clampBehavior="strict"
            allowDecimal={false}
            allowNegative={false}
        />
    )

    return (
        <div className={classes.page}>
            <div className={classes.column}>
                <Text component="h1" className={classes.heading}>
                    {t('Settings')}
                </Text>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Interface text size')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'The sidebar, the session bar and the project browser. Whole pixels only — a fractional size puts a stem across two columns of pixels at half coverage each, and this machine rasterises every glyph on the CPU.'
                            )}
                        </Text>
                    </div>

                    {fontSize(draft.appearance.interfaceFontSize, (size) =>
                        edit({ appearance: { interfaceFontSize: size } })
                    )}
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Session text size')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'The transcript and the composer. These share a size because what you type becomes a turn in the transcript, and text that changes size when it is sent reads as two different documents.'
                            )}
                        </Text>
                    </div>

                    {fontSize(draft.appearance.sessionFontSize, (size) =>
                        edit({ appearance: { sessionFontSize: size } })
                    )}
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Conversation width')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'How wide the column is allowed to get. It tracks the window until it reaches this and then stops, so a maximised window on a wide display still reads as prose rather than as a line that crosses the desk. The composer, settings and the project browser follow it too — they are the same column.'
                            )}
                        </Text>
                    </div>

                    <NumberInput
                        className={classes.control}
                        value={draft.appearance.contentWidth}
                        onChange={(next) => {
                            const width = typeof next === 'number' ? next : Number(next)
                            if (Number.isFinite(width)) {
                                edit({ appearance: { contentWidth: width } })
                            }
                        }}
                        min={CONTENT_WIDTH_RANGE.min}
                        max={CONTENT_WIDTH_RANGE.max}
                        step={20}
                        suffix="px"
                        clampBehavior="strict"
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Appearance')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Follow the desktop, or pick one. This also sets the app’s native dialogs and its tray menu, which a page cannot style.'
                            )}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'system', label: t('System') },
                            { value: 'light', label: t('Light') },
                            { value: 'dark', label: t('Dark') }
                        ]}
                        value={draft.appearance.colorScheme}
                        allowDeselect={false}
                        onChange={(next) => {
                            if (next === 'system' || next === 'light' || next === 'dark') {
                                edit({ appearance: { colorScheme: next } })
                            }
                        }}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Font')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'A family installed on this machine, or empty for the system default. An unknown name falls through to the default rather than to something the browser picks.'
                            )}
                        </Text>
                    </div>

                    <TextInput
                        className={classes.control}
                        value={draft.appearance.fontFamily}
                        placeholder="Segoe UI"
                        onChange={(event) =>
                            edit({ appearance: { fontFamily: event.currentTarget.value } })
                        }
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Code font')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Fenced blocks, diffs, shell commands and file paths. Separate from the one above because code is read for alignment as much as for words.'
                            )}
                        </Text>
                    </div>

                    <TextInput
                        className={classes.control}
                        value={draft.appearance.codeFontFamily}
                        placeholder="Cascadia Code"
                        onChange={(event) =>
                            edit({ appearance: { codeFontFamily: event.currentTarget.value } })
                        }
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Wrap long lines in code')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Wrap instead of scrolling sideways. Any block that overflows also has a toggle in its corner, which writes back here.'
                            )}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="sm"
                        checked={draft.appearance.wrapCode}
                        onChange={(event) =>
                            edit({ appearance: { wrapCode: event.currentTarget.checked } })
                        }
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Theme color')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t('{description}. Applies to the whole window in light mode.', {
                                description: surfaceTint ? t(surfaceTint.hint) : ''
                            })}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        size="sm"
                        allowDeselect={false}
                        comboboxProps={{ withinPortal: false }}
                        data={TINT_OPTIONS}
                        value={chosenTint}
                        onChange={(value) => value && edit({ appearance: { surfaceTint: value } })}
                    />
                </div>

                <div className={classes.stackedRow}>
                    <div className={classes.row}>
                        <div className={classes.label}>
                            <Text component="span" className={classes.name}>
                                {t('Markdown style')}
                            </Text>
                            <Text component="span" className={classes.description}>
                                {layoutHint}
                            </Text>

                            <Group gap={12} mt={6}>
                                <UnstyledButton className={classes.link} onClick={importTheme}>
                                    {t('Import a Typora theme…')}
                                </UnstyledButton>
                                {activeTheme && (
                                    <UnstyledButton
                                        className={classes.link}
                                        onClick={() => removeTheme(activeTheme.id)}
                                    >
                                        {t('Remove “{theme}”', { theme: activeTheme.label })}
                                    </UnstyledButton>
                                )}
                            </Group>

                            {themeError && (
                                <Text component="span" className={classes.warning}>
                                    {themeError}
                                </Text>
                            )}
                        </div>

                        <Select
                            className={classes.control}
                            size="sm"
                            allowDeselect={false}
                            comboboxProps={{ withinPortal: false }}
                            data={layoutOptions}
                            value={resolveProseLayout(draft.appearance.proseLayout)}
                            onChange={(value) =>
                                value && edit({ appearance: { proseLayout: value } })
                            }
                        />
                    </div>

                    {activeTheme ? (
                        <div className={classes.row}>
                            <div className={classes.label}>
                                <Text component="span" className={classes.name}>
                                    {t('Take the page colour from the theme')}
                                </Text>
                                <Text component="span" className={classes.description}>
                                    {t(
                                        'Use the background from “{theme}” for the conversation page.',
                                        { theme: activeTheme.label }
                                    )}
                                </Text>
                            </div>

                            <Switch
                                className={classes.toggle}
                                size="sm"
                                checked={draft.appearance.sessionBackground === 'theme'}
                                onChange={(event) =>
                                    edit({
                                        appearance: {
                                            sessionBackground: event.currentTarget.checked
                                                ? 'theme'
                                                : 'tint'
                                        }
                                    })
                                }
                            />
                        </div>
                    ) : (
                        <div className={classes.row}>
                            <div className={classes.label}>
                                <Text component="span" className={classes.name}>
                                    {t('Markdown accent')}
                                </Text>
                                <Text component="span" className={classes.description}>
                                    {proseStyle && t(proseStyle.hint)}
                                    {t(
                                        '. Applied to inline code, links, list markers, quotes and table headings.'
                                    )}
                                </Text>
                            </div>

                            <Select
                                className={classes.control}
                                size="sm"
                                allowDeselect={false}
                                comboboxProps={{ withinPortal: false }}
                                data={PROSE_OPTIONS}
                                value={resolveProseStyle(draft.appearance.proseStyle)}
                                onChange={(value) =>
                                    value && edit({ appearance: { proseStyle: value } })
                                }
                            />
                        </div>
                    )}

                    <div className={classes.prosePreview}>
                        <Markdown
                            text={PROSE_SAMPLE}
                            layout={resolveProseLayout(draft.appearance.proseLayout)}
                            palette={
                                activeTheme
                                    ? 'plain'
                                    : resolveProseStyle(draft.appearance.proseStyle)
                            }
                        />
                    </div>
                </div>

                <div className={classes.stackedRow}>
                    <div className={classes.row}>
                        <div className={classes.label}>
                            <Text component="span" className={classes.name}>
                                {t('Code colours')}
                            </Text>
                            <Text component="span" className={classes.description}>
                                {t(
                                    'Syntax highlighting for fenced code blocks. Each is a pair — a light theme and a dark one — and the app uses whichever matches the scheme.'
                                )}
                            </Text>
                        </div>

                        <Select
                            className={classes.control}
                            size="sm"
                            allowDeselect={false}
                            comboboxProps={{ withinPortal: false }}
                            data={CODE_THEME_OPTIONS}
                            value={resolveCodeTheme(draft.appearance.codeTheme)}
                            onChange={(value) =>
                                value && edit({ appearance: { codeTheme: value } })
                            }
                        />
                    </div>

                    <CodeBlock
                        code={CODE_THEME_SAMPLE}
                        language="typescript"
                        themeId={resolveCodeTheme(draft.appearance.codeTheme)}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Expand file changes')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Show each change in full rather than as a folded row. Turn this off to see the shape of a long turn before its contents.'
                            )}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="sm"
                        checked={draft.appearance.expandDiffs}
                        onChange={(event) =>
                            edit({ appearance: { expandDiffs: event.currentTarget.checked } })
                        }
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Recent sessions')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'How many the sidebar lists before you have to search. Searching always looks through all of them.'
                            )}
                        </Text>
                    </div>

                    <NumberInput
                        className={classes.control}
                        value={draft.sessions.recentSessions}
                        onChange={(value) => {
                            const next = typeof value === 'number' ? value : Number(value)
                            if (Number.isFinite(next)) edit({ sessions: { recentSessions: next } })
                        }}
                        min={1}
                        max={50}
                        step={1}
                        clampBehavior="strict"
                        allowDecimal={false}
                        allowNegative={false}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Sessions that were running at exit')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Quitting ends every Claude Code process, so a conversation that was mid-turn stops there. Starting them again costs around 270 MB each, which is why the default asks rather than deciding for you.'
                            )}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'ask', label: t('Ask which to start') },
                            { value: 'all', label: t('Start them all') },
                            { value: 'off', label: t('Start nothing') }
                        ]}
                        value={draft.sessions.restoreSessions}
                        allowDeselect={false}
                        onChange={(next) => {
                            if (next === 'off' || next === 'ask' || next === 'all') {
                                edit({ sessions: { restoreSessions: next } })
                            }
                        }}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('When a background session finishes')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'The sidebar always marks it. This is what happens as well: a card at the bottom of the window, and the taskbar button flashing if you are in another app. Desktop notifications add one more, for when Shannon is in the notification area and there is no window to show a card in.'
                            )}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'app', label: t('Notify in Shannon') },
                            { value: 'system', label: t('Desktop notifications') },
                            { value: 'off', label: t('Nothing') }
                        ]}
                        value={draft.sessions.notifyOnFinish}
                        allowDeselect={false}
                        onChange={(next) => {
                            if (next === 'off' || next === 'app' || next === 'system') {
                                edit({ sessions: { notifyOnFinish: next } })
                            }
                        }}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Recap on hover')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Hovering a session shows where you left off, when Claude Code recorded one. Older sessions may not have one.'
                            )}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="md"
                        checked={draft.appearance.showRecap}
                        onChange={(event) =>
                            edit({ appearance: { showRecap: event.currentTarget.checked } })
                        }
                        aria-label={t('Show recap on hover')}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Sessions running at once')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Each one is its own Claude Code process, around 270 MB. Empty means no limit. With a limit set, opening one too many ends the least recently used session — including a turn still in progress.'
                            )}
                        </Text>
                    </div>

                    <NumberInput
                        className={classes.control}
                        value={draft.sessions.maxLiveSessions ?? ''}
                        onChange={(value) => {
                            const next = typeof value === 'number' ? value : Number(value)
                            edit({
                                sessions: {
                                    maxLiveSessions:
                                        value === '' || !Number.isFinite(next) || next < 1
                                            ? null
                                            : next
                                }
                            })
                        }}
                        placeholder={t('No limit')}
                        min={1}
                        max={20}
                        step={1}
                        clampBehavior="strict"
                        allowDecimal={false}
                        allowNegative={false}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('New sessions start in')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Default folder for new sessions. Leave it empty to use your home folder.'
                            )}
                        </Text>
                    </div>

                    <Button
                        className={classes.toggle}
                        variant="default"
                        size="xs"
                        onClick={() => {
                            void window.api.session.pickDirectory().then((chosen) => {
                                if (chosen) edit({ sessions: { newSessionDirectory: chosen } })
                            })
                        }}
                    >
                        {t('Choose…')}
                    </Button>
                </div>

                <Text
                    component="p"
                    className={classes.chosenPath}
                    title={draft.sessions.newSessionDirectory}
                >
                    {draft.sessions.newSessionDirectory || 'Home folder'}
                </Text>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('When you close the window')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Sessions with a turn in flight keep working in the background, and the next prompt does not wait for Claude Code to start. Quitting ends every running session.'
                            )}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'ask', label: t('Ask') },
                            { value: 'tray', label: t('Keep running') },
                            { value: 'quit', label: t('Quit') }
                        ]}
                        value={closeAction}
                        onChange={(value) => {
                            if (value) onCloseActionChange(value as Preferences['closeAction'])
                        }}
                        allowDeselect={false}
                        comboboxProps={{ withinPortal: true }}
                        aria-label={t('When you close the window')}
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Diagnostic log')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'What the app was asked to do, and anything that failed. No prompts, no file contents. Send this file if something goes wrong.'
                            )}
                        </Text>
                    </div>

                    <Button
                        className={classes.toggle}
                        variant="default"
                        size="xs"
                        onClick={() => window.api.revealLog()}
                    >
                        {t('Show log')}
                    </Button>
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Serve Shannon over the network')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Let a phone or another computer on this network open Shannon in a browser. The address is printed to the log when it starts.'
                            )}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="sm"
                        checked={draft.sessions.serverMode}
                        onChange={(event) =>
                            edit({ sessions: { serverMode: event.currentTarget.checked } })
                        }
                    />
                </div>

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Auto-refresh the conversation')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t(
                                'Read the transcript from disk every {seconds} seconds for sessions running outside Shannon. Refresh pauses when you scroll up or hide the window.',
                                { seconds: AUTO_REFRESH_MS / 1000 }
                            )}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="sm"
                        checked={draft.sessions.autoRefresh}
                        onChange={(event) =>
                            edit({ sessions: { autoRefresh: event.currentTarget.checked } })
                        }
                    />
                </div>

                {updateState && (
                    <>
                        <div className={classes.row}>
                            <div className={classes.label}>
                                <Text component="span" className={classes.name}>
                                    {t('Auto-check for updates')}
                                </Text>
                                <Text component="span" className={classes.description}>
                                    {t(
                                        'Check for updates 30 seconds after startup and every four hours. Requires an installed and authenticated gh CLI.'
                                    )}
                                </Text>
                            </div>

                            <Switch
                                className={classes.toggle}
                                size="sm"
                                checked={draft.sessions.autoCheckUpdates}
                                onChange={(event) =>
                                    edit({
                                        sessions: { autoCheckUpdates: event.currentTarget.checked }
                                    })
                                }
                            />
                        </div>

                        <div className={classes.row} style={{ alignItems: 'center' }}>
                            <div className={classes.label}>
                                <Text component="span" className={classes.name}>
                                    {t('Software update')}{' '}
                                    <Text component="span" className={classes.description}>
                                        {CURRENT_VERSION}
                                    </Text>
                                </Text>
                                <Text component="span" className={classes.description}>
                                    {updateState.phase === 'idle' && t('Not checked yet.')}
                                    {updateState.phase === 'checking' && t('Checking…')}
                                    {updateState.phase === 'up-to-date' &&
                                        t('Up to date. Last checked {0}.', {
                                            0: new Date(updateState.checkedAt).toLocaleTimeString()
                                        })}
                                    {updateState.phase === 'available' &&
                                        t('Version {0} is available.', { 0: updateState.version })}
                                    {updateState.phase === 'downloading' && updateState.detail}
                                    {updateState.phase === 'ready' &&
                                        t('Version {0} is ready. Restart to apply.', {
                                            0: updateState.version
                                        })}
                                    {updateState.phase === 'error' && updateState.message}
                                </Text>
                            </div>

                            <UnstyledButton
                                className={classes.link}
                                style={{ flex: 'none' }}
                                onClick={() => {
                                    if (updateState.phase === 'available') onDownloadUpdate()
                                    else if (updateState.phase === 'ready') onApplyUpdate()
                                    else onCheckUpdate()
                                }}
                                disabled={
                                    updateState.phase === 'checking' ||
                                    updateState.phase === 'downloading'
                                }
                            >
                                {updateState.phase === 'available' && t('Download')}
                                {updateState.phase === 'ready' && t('Restart to update')}
                                {updateState.phase === 'checking' && t('Checking…')}
                                {updateState.phase === 'downloading' && t('Updating…')}
                                {(updateState.phase === 'idle' ||
                                    updateState.phase === 'up-to-date' ||
                                    updateState.phase === 'error') &&
                                    t('Check now')}
                            </UnstyledButton>
                        </div>
                    </>
                )}

                <Text component="p" className={classes.note}>
                    {t(
                        'Shannon stores settings.json, preferences.json, and the diagnostic log in ~/.shannon.'
                    )}
                </Text>
            </div>

            {edited && (
                <div className={classes.footer}>
                    <Text component="span" className={classes.footerNote}>
                        {t('Unsaved changes')}
                    </Text>
                    <Group gap="xs">
                        <Button
                            size="sm"
                            variant="subtle"
                            color="neutral"
                            onClick={() => setDraft(settings)}
                        >
                            {t('Discard')}
                        </Button>
                        <Button size="sm" onClick={() => onChange(draft)}>
                            {t('Save')}
                        </Button>
                    </Group>
                </div>
            )}
        </div>
    )
}
