import { t } from '@shared/i18n'
import { memo, useMemo } from 'react'
import { CopyButton, Tooltip, Typography, UnstyledButton } from '@mantine/core'
import { IconCheck, IconCopy } from '@tabler/icons-react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { FileInfo } from '@shared/files'
import { CodeBlock } from './CodeBlock'
import { useSettings } from '@renderer/hooks/useSettings'
import { FileMenu, downloadFile } from '@renderer/components/FileMenu'
import { themeIdOf } from '@shared/settings'
import { canCopy } from '@renderer/lib/clipboard'
import {
    candidatesIn,
    cleanPath,
    remarkFileLinks,
    useFileLinks,
    useSessionCwd
} from '@renderer/lib/file-links'
import classes from './Markdown.module.css'

const FILE_SCHEME = 'file:'

function componentsFor(files: Map<string, FileInfo>): Components {
    return {
        pre({ node, children }) {
            const fence = node?.children.find(
                (child) => child.type === 'element' && child.tagName === 'code'
            )
            if (fence?.type !== 'element') return <pre>{children}</pre>

            const source = fence.children.find((child) => child.type === 'text')
            if (source?.type !== 'text') return <pre>{children}</pre>

            const classNames = fence.properties?.className
            const language = (Array.isArray(classNames) ? classNames : [])
                .map((one) => /^language-(\w+)$/.exec(String(one))?.[1])
                .find(Boolean)

            return <CodeBlock code={source.value.replace(/\n$/, '')} language={language} />
        },

        a: ({ href, children }) => {
            if (href?.startsWith(FILE_SCHEME)) {
                const path = decodeURIComponent(href.slice(FILE_SCHEME.length))
                const file = files.get(path)
                if (!file) return <span>{children}</span>
                return (
                    <FileMenu file={file}>
                        <span
                            className={classes.fileLink}
                            title={file.resolved}
                            onClick={() => downloadFile(file)}
                        >
                            {children}
                        </span>
                    </FileMenu>
                )
            }

            return (
                <span className={classes.link}>
                    <a href={href} target="_blank" rel="noreferrer">
                        {children}
                    </a>
                    {href && canCopy && (
                        <CopyButton value={href} timeout={1200}>
                            {({ copied, copy }) => (
                                <Tooltip
                                    label={copied ? t('Copied') : t('Copy link')}
                                    withArrow={false}
                                    openDelay={300}
                                >
                                    <UnstyledButton
                                        className={classes.linkCopy}
                                        onClick={copy}
                                        aria-label={t('Copy link {0}', { 0: href })}
                                    >
                                        {copied ? (
                                            <IconCheck size={12} stroke={1.8} />
                                        ) : (
                                            <IconCopy size={12} stroke={1.8} />
                                        )}
                                    </UnstyledButton>
                                </Tooltip>
                            )}
                        </CopyButton>
                    )}
                </span>
            )
        },

        code: ({ children, className }) => {
            if (className) return <code className={className}>{children}</code>

            const path = cleanPath(String(children))
            const file = files.get(path)
            if (!file) return <code>{children}</code>

            return (
                <FileMenu file={file}>
                    <span
                        className={classes.fileLink}
                        title={file.resolved}
                        onClick={() => downloadFile(file)}
                    >
                        <code>{children}</code>
                    </span>
                </FileMenu>
            )
        },

        table: ({ children }) => (
            <div className={classes.tableWrap}>
                <table>{children}</table>
            </div>
        )
    }
}

const PLUGINS = [remarkGfm, remarkFileLinks]

export const Markdown = memo(function Markdown({
    text,
    layout,
    palette
}: {
    text: string
    layout?: string
    palette?: string
}): React.JSX.Element {
    const { settings } = useSettings()
    const inUse = layout ?? settings.appearance.proseLayout
    const accent = palette ?? (themeIdOf(inUse) ? 'plain' : settings.appearance.proseStyle)

    const cwd = useSessionCwd()
    const candidates = useMemo(() => candidatesIn(text), [text])
    const files = useFileLinks(candidates, cwd)
    const components = useMemo(() => componentsFor(files), [files])

    return (
        <Typography
            className={classes.root}
            data-markdown-root
            data-prose-layout={inUse}
            data-prose={accent}
        >
            <ReactMarkdown
                remarkPlugins={PLUGINS}
                components={components}
                urlTransform={(url) =>
                    url.startsWith(FILE_SCHEME) ? url : defaultUrlTransform(url)
                }
            >
                {text}
            </ReactMarkdown>
        </Typography>
    )
})
