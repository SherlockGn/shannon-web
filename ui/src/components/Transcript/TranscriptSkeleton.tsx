import { t } from '@shared/i18n'
import { Skeleton } from '@mantine/core'
import classes from './Transcript.module.css'

export function TranscriptSkeleton(): React.JSX.Element {
    return (
        <div className={classes.viewport} aria-busy="true" aria-label={t('Loading conversation')}>
            <div className={classes.column}>
                {SHAPE.map((row, index) => (
                    <div
                        key={index}
                        className={row.fromUser ? classes.promptRow : undefined}
                        style={{ width: '100%' }}
                    >
                        <Skeleton
                            height={row.height}
                            width={row.width}
                            radius={row.fromUser ? 20 : 'sm'}
                            animate
                        />
                    </div>
                ))}
            </div>
        </div>
    )
}

const SHAPE = [
    { fromUser: true, width: '38%', height: 44 },
    { fromUser: false, width: '92%', height: 18 },
    { fromUser: false, width: '78%', height: 18 },
    { fromUser: false, width: '85%', height: 18 },
    { fromUser: false, width: '30%', height: 28 },
    { fromUser: true, width: '52%', height: 44 },
    { fromUser: false, width: '88%', height: 18 },
    { fromUser: false, width: '64%', height: 18 }
]
