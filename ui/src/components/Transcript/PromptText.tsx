import { useMemo } from 'react'
import { splitMentions } from '@renderer/hooks/useAttachments'
import classes from './Transcript.module.css'

export function PromptText({ text }: { text: string }): React.JSX.Element {
    const { paths, text: rest } = useMemo(() => splitMentions(text), [text])
    if (paths.length === 0) return <>{text}</>

    return (
        <>
            <span className={classes.promptMentions}>
                {paths.map((path) => (
                    <span key={path} className={classes.promptMention}>
                        @{path}
                    </span>
                ))}
            </span>
            {rest}
        </>
    )
}
