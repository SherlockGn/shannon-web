import { t } from '@shared/i18n'
import { useMemo, useState } from 'react'
import { Select, Text } from '@mantine/core'
import { IconBrandGithub } from '@tabler/icons-react'
import type { GitChange, GitChanges } from '@shared/types'
import { refresh, useLive } from '@renderer/lib/live'
import { topics } from '@renderer/lib/topics'
import { SidePane } from '@renderer/components/SidePane'
import { DiffBody, DiffStat } from '@renderer/components/Transcript/DiffBody'
import classes from './ChangesPane.module.css'

function basename(path: string): string {
    const cut = path.lastIndexOf('/')
    return cut < 0 ? path : path.slice(cut + 1)
}

export function ChangesPane({
    cwd,
    onClose
}: {
    cwd: string | null
    onClose: () => void
}): React.JSX.Element {
    const source = topics.gitChanges(cwd)
    const changes: GitChanges | null = useLive(source) ?? null
    const [isRefreshing, setIsRefreshing] = useState(false)
    const [chosen, setChosen] = useState<string | null>(null)

    const files = changes?.files ?? []
    const active = files.find((file) => file.path === chosen) ?? files[0] ?? null
    const diff = active ? (changes?.diffs[active.path] ?? null) : null

    return (
        <SidePane
            title={t('Uncommitted changes')}
            subtitle={
                files.length > 0
                    ? files.length === 1
                        ? '1 file'
                        : t('{0} files', { 0: files.length })
                    : undefined
            }
            onRefresh={() => {
                setIsRefreshing(true)
                void refresh(source).finally(() => setIsRefreshing(false))
            }}
            isRefreshing={isRefreshing}
            onClose={onClose}
            flush={files.length > 0}
        >
            {changes === null ? (
                <Waiting />
            ) : files.length === 0 ? (
                <Text className={classes.empty}>{t('Nothing uncommitted in this directory.')}</Text>
            ) : (
                <div className={classes.body}>
                    <FilePicker files={files} active={active} onChoose={setChosen} />

                    <div className={classes.diff}>
                        {diff ? (
                            <DiffBody diff={diff} highlight />
                        ) : (
                            <Text className={classes.empty}>
                                {active?.status === 'deleted'
                                    ? t('This file was deleted.')
                                    : t(
                                          'No diff for this file — it may be binary, or too large to read.'
                                      )}
                            </Text>
                        )}
                    </div>
                </div>
            )}
        </SidePane>
    )
}

function FilePicker({
    files,
    active,
    onChoose
}: {
    files: GitChange[]
    active: GitChange | null
    onChoose: (path: string) => void
}): React.JSX.Element {
    const byPath = useMemo(() => new Map(files.map((file) => [file.path, file])), [files])
    const data = useMemo(
        () => files.map((file) => ({ value: file.path, label: basename(file.path) })),
        [files]
    )

    return (
        <div className={classes.picker}>
            <Select
                data={data}
                value={active?.path ?? null}
                onChange={(path) => path && onChoose(path)}
                searchable
                allowDeselect={false}
                nothingFoundMessage="No file by that name"
                comboboxProps={{ withinPortal: false, shadow: 'md' }}
                size="xs"
                className={classes.select}
                aria-label={t('File to show')}
                renderOption={({ option }) => {
                    const file = byPath.get(option.value)
                    return (
                        <span className={classes.option} title={option.value}>
                            <span className={classes.optionName}>{option.label}</span>
                            {file && (
                                <span className={classes.optionStat}>
                                    <DiffStat
                                        additions={file.additions}
                                        deletions={file.deletions}
                                    />
                                </span>
                            )}
                        </span>
                    )
                }}
            />
        </div>
    )
}

function Waiting(): React.JSX.Element {
    return (
        <div className={classes.waiting}>
            <IconBrandGithub
                size={48}
                stroke={1.3}
                className={classes.waitingIcon}
                aria-label={t('Reading the working tree')}
            />
        </div>
    )
}
