import { t } from '@shared/i18n'
import { IconChevronUp } from '@tabler/icons-react'
import { PlanList } from '@renderer/components/Transcript/PlanEntry'
import { planProgress, type PlanTask } from '@renderer/components/StatusPanes'
import classes from './PlanShelf.module.css'

export function PlanShelf({ tasks }: { tasks: PlanTask[] }): React.JSX.Element | null {
    if (tasks.length === 0) return null

    const progress = planProgress(tasks)
    const current = progress.current

    const next = current ?? tasks.find((task) => task.status !== 'completed')
    const line = next ? (next.activeForm ?? next.subject) : t('All done')

    return (
        <details className={classes.shelf}>
            <summary className={classes.summary}>
                <span className={classes.count}>
                    {progress.completed} of {progress.total}
                </span>
                <span className={classes.line}>{line}</span>
                <IconChevronUp size={17} stroke={1.7} className={classes.chevron} aria-hidden />
            </summary>

            <div className={classes.list}>
                <PlanList tasks={tasks} />
            </div>
        </details>
    )
}
