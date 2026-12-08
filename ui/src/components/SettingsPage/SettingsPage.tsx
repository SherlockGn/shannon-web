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
    type Settings
} from '@shared/settings'
import { PREVIEW_SLOT, useThemeList, useThemeStyles } from '@renderer/hooks/useThemes'
import type { SettingsPatch } from '@renderer/hooks/useSettings'
import { CODE_THEMES, resolveCodeTheme } from '@renderer/lib/highlighter'
import { CodeBlock, Markdown } from '@renderer/components/Markdown'
import { languageChoice, setLanguageChoice, type LanguageChoice } from '@renderer/lib/language'
import { SoftwareUpdate } from './SoftwareUpdate'
import { POLL_MS } from '@renderer/lib/live'
import classes from './SettingsPage.module.css'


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
    Exclude<
        keyof Settings['sessions'],
        'autoContinue' | 'subscriptionLibrary' | 'wechatUsers' | 'plugins'
    >,
    true
> = {
    recentSessions: true,
    maxLiveSessions: true,
    newSessionDirectory: true,
    notifyOnFinish: true,
    restoreSessions: true,
    autoRefresh: true,
    autoCheckUpdates: true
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
    onChange
}: {
    settings: Settings
    onChange: (patch: SettingsPatch) => void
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
                            {t('Language')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t('For this browser only. The page reloads to apply it.')}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'system', label: t('Follow system') },
                            { value: 'en', label: 'English' },
                            { value: 'zh-CN', label: '中文' }
                        ]}
                        value={languageChoice()}
                        allowDeselect={false}
                        // A reload would drop unsaved changes.
                        disabled={edited}
                        onChange={(next) => {
                            if (!next || next === languageChoice()) return
                            setLanguageChoice(next as LanguageChoice)
                            window.location.reload()
                        }}
                        aria-label={t('Language')}
                    />
                </div>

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

                            {activeTheme && (
                                <Group gap={12} mt={6}>
                                    <UnstyledButton
                                        className={classes.link}
                                        onClick={() => removeTheme(activeTheme.id)}
                                    >
                                        {t('Remove “{theme}”', { theme: activeTheme.label })}
                                    </UnstyledButton>
                                </Group>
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
                                'The sidebar always marks it. Shannon can also show a card at the bottom of the page.'
                            )}
                        </Text>
                    </div>

                    <Select
                        className={classes.control}
                        data={[
                            { value: 'app', label: t('Notify in Shannon') },
                            { value: 'off', label: t('Nothing') }
                        ]}
                        // `system` is the desktop app's; here it shows a card like `app`.
                        value={draft.sessions.notifyOnFinish === 'off' ? 'off' : 'app'}
                        allowDeselect={false}
                        onChange={(next) => {
                            if (next === 'off' || next === 'app') {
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

                    <TextInput
                        className={classes.control}
                        value={draft.sessions.newSessionDirectory}
                        placeholder={t('Home folder')}
                        onChange={(event) =>
                            edit({ sessions: { newSessionDirectory: event.currentTarget.value } })
                        }
                        aria-label={t('New sessions start in')}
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
                                { seconds: POLL_MS / 1000 }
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

                <div className={classes.row}>
                    <div className={classes.label}>
                        <Text component="span" className={classes.name}>
                            {t('Check for updates automatically')}
                        </Text>
                        <Text component="span" className={classes.description}>
                            {t('Checks the latest release at startup and every four hours.')}
                        </Text>
                    </div>

                    <Switch
                        className={classes.toggle}
                        size="sm"
                        checked={draft.sessions.autoCheckUpdates}
                        onChange={(event) =>
                            edit({ sessions: { autoCheckUpdates: event.currentTarget.checked } })
                        }
                    />
                </div>

                <SoftwareUpdate />

                <Text component="p" className={classes.note}>
                    {t(
                        'Shannon stores its settings in shannon.db, and the diagnostic log, in ~/.shannon.'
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
