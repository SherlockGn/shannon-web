import { createContext, useContext } from 'react'
import type { PlanTask } from '@renderer/components/StatusPanes'

const EMPTY: PlanTask[] = []

const PlanContext = createContext<Map<number, PlanTask[]>>(new Map())

export const PlanProvider = PlanContext.Provider

export function usePlan(entryId: number): PlanTask[] {
    return useContext(PlanContext).get(entryId) ?? EMPTY
}
