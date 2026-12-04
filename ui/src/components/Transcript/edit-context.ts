import { createContext, useContext } from 'react'

export type EditPrompt = ((promptUuid: string, entryId: number, text: string) => void) | null

const EditPromptContext = createContext<EditPrompt>(null)

export const EditPromptProvider = EditPromptContext.Provider

export function useEditPrompt(): EditPrompt {
    return useContext(EditPromptContext)
}
