import type { GitChanges, Project, Session, SessionCost } from '@shared/types'


export const listProjects = (): Promise<Project[]> => window.api.listProjects()

export const listSessions = (projectId: string): Promise<Session[]> =>
    window.api.listSessions(projectId)

export const deleteSession = (sessionId: string, cwd: string | null): Promise<void> =>
    window.api.deleteSession(sessionId, cwd)

export const sessionCost = (projectId: string, sessionId: string): Promise<SessionCost | null> =>
    window.api.sessionCost(projectId, sessionId)

export const sessionPeerName = (sessionId: string): Promise<string | null> =>
    window.api.sessionPeerName(sessionId)

export const gitBranch = (cwd: string | null): Promise<string | null> => window.api.gitBranch(cwd)

export const gitChanges = (cwd: string | null): Promise<GitChanges> => window.api.gitChanges(cwd)

export const renameSession = (
    sessionId: string,
    cwd: string | null,
    title: string
): Promise<string> => window.api.renameSession(sessionId, cwd, title)

export const generateSessionTitle = (
    projectId: string,
    sessionId: string,
    cwd: string | null
): Promise<string> => window.api.generateSessionTitle(projectId, sessionId, cwd)
