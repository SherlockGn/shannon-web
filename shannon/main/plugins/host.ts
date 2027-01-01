import { mkdirSync } from 'fs'
import { join } from 'path'
import { DatabaseSync } from 'node:sqlite'
import { appDirectory } from '../app-directory'
import { preferences, settings } from '../settings'
import type { CatalogPlugin } from './catalog'

/** What a plugin's hooks ask for each call: whether it runs in this session, and its options. */
export interface PluginRunConfig {
    enabled: boolean
    config: Record<string, string | number | boolean>
}

/*
 * Global settings plus the session's pick, as auto-continue does: the options are one set for
 * every session, and the plugin runs in every session (`all`) or only in those that picked it.
 * Options not yet saved take the default the plugin declares.
 */
export function runConfig(plugin: CatalogPlugin, session: string | undefined): PluginRunConfig {
    const saved = settings().sessions.plugins[plugin.name]
    const defaults = Object.fromEntries(
        Object.entries(plugin.config).flatMap(([key, field]) =>
            field.default === undefined ? [] : [[key, field.default] as const]
        )
    )
    const picked =
        session !== undefined &&
        preferences().sessionPlugins[session]?.includes(plugin.name) === true
    return {
        enabled: saved?.appliesTo === 'all' || picked,
        config: { ...defaults, ...saved?.config }
    }
}

/**
 * The environment a plugin's hooks run in. The engine lets a plugin read only the variables it
 * spells out, so a plugin that has to resolve a variable the command names asks for it here.
 */
export function processEnvironment(): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [name, value] of Object.entries(process.env)) {
        if (value !== undefined) env[name] = value
    }
    return env
}

// One connection per plugin, opened on first use; statements run one at a time.
const databases = new Map<string, DatabaseSync>()

// Each plugin's own database, apart from Shannon's, with its migrations run.
function database(plugin: CatalogPlugin): DatabaseSync {
    let db = databases.get(plugin.name)
    if (!db) {
        const dir = join(appDirectory(), 'plugins')
        mkdirSync(dir, { recursive: true })
        db = new DatabaseSync(join(dir, `${plugin.name}.db`))
        databases.set(plugin.name, db)
    }

    // PRAGMA user_version holds how many migrations have run; a new one is appended to the list.
    const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
    for (let index = row.user_version; index < plugin.migrations.length; index++) {
        db.exec('BEGIN')
        try {
            db.exec(plugin.migrations[index])
            db.exec(`PRAGMA user_version = ${index + 1}`)
            db.exec('COMMIT')
        } catch (error) {
            db.exec('ROLLBACK')
            throw error
        }
    }
    return db
}

type SqlValue = string | number | bigint | null | Uint8Array

// SQLite takes no booleans; anything that is not a plain value is stored as JSON text.
function sqlValue(value: unknown): SqlValue {
    if (value === null || value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint')
        return value
    return JSON.stringify(value)
}

/**
 * Runs one statement on the plugin's database. `params` binds `:name`, `@name` and `$name`
 * from an object, or `?` from an array.
 */
export function runSql(
    plugin: CatalogPlugin,
    sql: string,
    params: unknown
): { rows: unknown[]; changes: number } {
    const db = database(plugin)
    const statement = db.prepare(sql)
    // A page may send more names than this statement uses; node:sqlite refuses those, so only
    // the names the statement has are bound.
    const named = new Set([...sql.matchAll(/[:@$]([A-Za-z_]\w*)/g)].map((match) => match[1]))
    const rows = Array.isArray(params)
        ? statement.all(...params.map(sqlValue))
        : typeof params === 'object' && params !== null
          ? statement.all(
                Object.fromEntries(
                    Object.entries(params)
                        .filter(([key]) => named.has(key.replace(/^[:@$]/, '')))
                        .map(([key, value]) => [key, sqlValue(value)])
                )
            )
          : statement.all()
    const { n } = db.prepare('SELECT changes() AS n').get() as { n: number }
    return { rows, changes: n }
}
