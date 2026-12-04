import { t } from '@shared/i18n'
import { Text } from '@mantine/core'
import type { ContextUsage } from '@shared/session-events'
import { SidePane } from '@renderer/components/SidePane'
import classes from './StatusPanes.module.css'

export function ContextPane({
    usage,
    isLoading,
    onRefresh,
    onClose
}: {
    usage: ContextUsage | null
    isLoading: boolean
    onRefresh: () => void
    onClose: () => void
}): React.JSX.Element {
    return (
        <SidePane
            title={t('Context')}
            onRefresh={onRefresh}
            isRefreshing={isLoading}
            onClose={onClose}
        >
            {!usage ? (
                <Text className={classes.empty}>
                    {isLoading
                        ? t('Counting the context — this takes about ten seconds.')
                        : t('Nothing measured yet.')}
                </Text>
            ) : (
                <div className={classes.list}>
                    <div className={classes.headline}>
                        <Text component="span" className={classes.percent}>
                            {usage.percentage}%
                        </Text>
                        <Text component="span" className={classes.detail}>
                            {t('{used} of {total} tokens', {
                                used: thousands(usage.totalTokens),
                                total: thousands(usage.maxTokens)
                            })}
                        </Text>
                    </div>

                    {[...usage.categories].sort(byUsageThenFreeSpace).map((category) => (
                        <div key={category.name} className={classes.rowHead}>
                            <Text component="span" className={classes.name}>
                                {category.name}
                            </Text>
                            <Text component="span" className={classes.state}>
                                {thousands(category.tokens)}
                            </Text>
                        </div>
                    ))}
                </div>
            )}
        </SidePane>
    )
}

function byUsageThenFreeSpace(
    left: { name: string; tokens: number },
    right: { name: string; tokens: number }
): number {
    const isFree = (name: string): number => (/free/i.test(name) ? 1 : 0)
    return isFree(left.name) - isFree(right.name) || right.tokens - left.tokens
}

function thousands(tokens: number): string {
    if (tokens >= 1_000_000) {
        const millions = tokens / 1_000_000
        return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`
    }
    return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens)
}
