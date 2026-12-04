import { t } from '@shared/i18n'
import { Text } from '@mantine/core'
import { IconCircle, IconCircleCheck, IconCircleDot } from '@tabler/icons-react'
import type { PlanTask } from '@renderer/components/StatusPanes'
import { usePlan } from './plan-context'
import classes from './Transcript.module.css'


const ICONS = {
    completed: IconCircleCheck,
    in_progress: IconCircleDot,
    pending: IconCircle
}

export function PlanCard({ tasks }: { tasks: PlanTask[] }): React.JSX.Element | null {
    if (tasks.length === 0) return null

    const done = tasks.filter((task) => task.status === 'completed').length

    return (
        <div className={classes.plan}>
            <div className={classes.planHead}>
                <Text component="span" className={classes.planTitle}>
                    {t('Plan')}
                </Text>
                <Text component="span" className={classes.planCount}>
                    {done} of {tasks.length}
                </Text>
            </div>

            <div className={classes.planBar} aria-hidden>
                <div
                    className={classes.planBarFill}
                    style={{ width: `${Math.round((done / tasks.length) * 100)}%` }}
                />
            </div>

            <PlanList tasks={tasks} />
        </div>
    )
}

export function PlanList({ tasks }: { tasks: PlanTask[] }): React.JSX.Element {
    return (
        <ul className={classes.planList}>
            {tasks.map((task) => {
                const Icon = ICONS[task.status]
                return (
                    <li
                        key={task.id}
                        className={classes.planItem}
                        data-status={task.status}
                        aria-label={`${task.subject} — ${task.status.replace('_', ' ')}`}
                    >
                        <Icon size={17} stroke={1.6} className={classes.planIcon} />
                        <span className={classes.planSubject}>{task.subject}</span>
                    </li>
                )
            })}
        </ul>
    )
}

export function PlanEntry({ entryId }: { entryId: number }): React.JSX.Element | null {
    return <PlanCard tasks={usePlan(entryId)} />
}
