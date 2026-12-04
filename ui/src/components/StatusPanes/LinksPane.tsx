import { t } from '@shared/i18n'
import { Text } from '@mantine/core'
import { IconBrandGithub, IconExternalLink, IconFileText, IconTicket } from '@tabler/icons-react'
import type { ReferenceKind, ReferenceOrigin, SessionReference } from '@shared/types'
import { SidePane } from '@renderer/components/SidePane'
import classes from './StatusPanes.module.css'

const GLYPHS: Record<ReferenceKind, typeof IconTicket> = {
    jira: IconTicket,
    confluence: IconFileText,
    github: IconBrandGithub
}

const GROUPS: { origin: ReferenceOrigin; heading: string; note: string }[] = [
    { origin: 'typed', heading: 'Mentioned', note: 'in something you typed' },
    { origin: 'written', heading: 'Created or changed', note: 'by this session' },
    { origin: 'seen', heading: 'Looked up', note: 'read or searched' }
]

export function LinksPane({
    references,
    onClose
}: {
    references: SessionReference[]
    onClose: () => void
}): React.JSX.Element {
    return (
        <SidePane title={t('Links')} onClose={onClose}>
            {references.length === 0 ? (
                <Text className={classes.empty}>
                    {t('No Jira issues, Confluence pages or GitHub links in this conversation.')}
                </Text>
            ) : (
                <div className={classes.list}>
                    {GROUPS.map(({ origin, heading, note }) => {
                        const group = references.filter((one) => one.origin === origin)
                        if (group.length === 0) return null

                        return (
                            <section key={origin} className={classes.linkGroup}>
                                <div className={classes.linkHeading}>
                                    <Text component="span" className={classes.linkHeadingText}>
                                        {heading}
                                    </Text>
                                    <Text component="span" className={classes.linkHeadingNote}>
                                        {note}
                                    </Text>
                                </div>

                                {group.map((reference) => (
                                    <LinkRow
                                        key={`${reference.kind}:${reference.label}`}
                                        reference={reference}
                                    />
                                ))}
                            </section>
                        )
                    })}
                </div>
            )}
        </SidePane>
    )
}

function LinkRow({ reference }: { reference: SessionReference }): React.JSX.Element {
    const Glyph = GLYPHS[reference.kind]

    const body = (
        <>
            <Glyph size={14} stroke={1.6} className={classes.linkIcon} aria-hidden />
            <span className={classes.linkLabel} data-key={reference.summary ? '' : undefined}>
                {reference.label}
            </span>
            {reference.summary && <span className={classes.linkSummary}>{reference.summary}</span>}
            {reference.url && (
                <IconExternalLink size={13} stroke={1.6} className={classes.linkOut} aria-hidden />
            )}
        </>
    )

    const hover = reference.summary ? `${reference.label} — ${reference.summary}` : reference.label

    if (!reference.url) {
        return (
            <span className={classes.linkRow} data-plain title={hover}>
                {body}
            </span>
        )
    }

    return (
        <a
            className={classes.linkRow}
            href={reference.url}
            target="_blank"
            rel="noreferrer"
            title={`${hover}\n${reference.url}`}
        >
            {body}
        </a>
    )
}
