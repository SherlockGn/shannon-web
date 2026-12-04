import { t } from '@shared/i18n'
import { memo } from 'react'
import { CopyButton, Tooltip, Typography, UnstyledButton } from '@mantine/core'
import { IconCheck, IconCopy } from '@tabler/icons-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from './CodeBlock'
import { useSettings } from '@renderer/hooks/useSettings'
import { themeIdOf } from '@shared/settings'
import { canCopy } from '@renderer/lib/clipboard'
import classes from './Markdown.module.css'

const COMPONENTS: Components = {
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

    a: ({ href, children }) => (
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
    ),

    table: ({ children }) => (
        <div className={classes.tableWrap}>
            <table>{children}</table>
        </div>
    )
}

const PLUGINS = [remarkGfm]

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

    return (
        <Typography
            className={classes.root}
            data-markdown-root
            data-prose-layout={inUse}
            data-prose={accent}
        >
            <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS}>
                {text}
            </ReactMarkdown>
        </Typography>
    )
})
