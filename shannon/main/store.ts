import { DatabaseSync } from 'node:sqlite'
import { appFile } from './app-directory'
import { logError } from './log'

const DATABASE_FILE = 'shannon.db'

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS documents (
        name       TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        reserved   TEXT
    )
`

let database: DatabaseSync | null = null

function open(): DatabaseSync {
    if (database) return database
    database = new DatabaseSync(appFile(DATABASE_FILE))
    database.exec(SCHEMA)
    return database
}

export function readDocument(name: string): unknown {
    try {
        const row = open().prepare('SELECT value FROM documents WHERE name = ?').get(name) as
            | { value: string }
            | undefined
        return row ? JSON.parse(row.value) : undefined
    } catch (error) {
        logError('store.unreadable', error, { name })
        return undefined
    }
}

export function writeDocument(name: string, value: unknown): void {
    try {
        open()
            .prepare(
                `INSERT INTO documents (name, value) VALUES (?, ?)
                 ON CONFLICT (name) DO UPDATE SET
                     value = excluded.value,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
            )
            .run(name, JSON.stringify(value))
    } catch (error) {
        logError('store.unwritable', error, { name })
    }
}
