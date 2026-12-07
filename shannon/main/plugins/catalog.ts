import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { basename, join, relative, resolve } from 'path'
import type { PluginConfigField } from '@shared/plugins'
import { app } from '../app'
import { isObject, readJsonFile } from './json-file'

export interface CatalogPlugin {
    name: string
    /** metadata.displayName, else the name. */
    displayName: string
    description: string
    dir: string
    /** Top-level entries install leaves out (metadata.exclude), such as pages the server serves. */
    exclude: string[]
    migrations: string[]
    /** The page metadata.ui names, relative to the plugin folder. */
    ui: string | null
    config: Record<string, PluginConfigField>
    /**
     * metadata.observes: it watches every tool call, so it has to see calls another plugin
     * answers itself, which only a plugin ahead of it in the hook chain does.
     */
    observes: boolean
}

/** The plugins bundled beside the server. */
export const CATALOG_ROOT = resolve(app.getAppPath(), 'plugins')

export function manifestPath(pluginDir: string): string {
    return join(pluginDir, '.claude-plugin', 'plugin.json')
}

// Read on every call, so a changed bundled plugin shows up without a restart.
export function loadCatalog(): CatalogPlugin[] {
    if (!existsSync(CATALOG_ROOT)) return []
    return readdirSync(CATALOG_ROOT, { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() && existsSync(manifestPath(join(CATALOG_ROOT, entry.name)))
        )
        .map((entry) => readPlugin(join(CATALOG_ROOT, entry.name)))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

export function findPlugin(name: string): CatalogPlugin | undefined {
    return loadCatalog().find((plugin) => plugin.name === name)
}

export function requirePlugin(name: string): CatalogPlugin {
    const plugin = findPlugin(name)
    if (!plugin) throw new Error(`${name} is not a bundled plugin`)
    return plugin
}

function readPlugin(dir: string): CatalogPlugin {
    const manifest = readJsonFile(manifestPath(dir))
    const metadata = isObject(manifest.metadata) ? manifest.metadata : {}
    const name = typeof manifest.name === 'string' ? manifest.name : basename(dir)
    return {
        name,
        displayName: typeof metadata.displayName === 'string' ? metadata.displayName : name,
        description: typeof manifest.description === 'string' ? manifest.description : '',
        dir,
        exclude: strings(metadata.exclude),
        migrations: strings(metadata.migrations),
        ui: typeof metadata.ui === 'string' ? metadata.ui : null,
        config: configFields(metadata.config),
        observes: metadata.observes === true
    }
}

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
}

function configFields(value: unknown): Record<string, PluginConfigField> {
    if (!isObject(value)) return {}
    const fields: Record<string, PluginConfigField> = {}
    for (const [key, raw] of Object.entries(value)) {
        if (!isObject(raw)) continue
        const type = raw.type === 'number' || raw.type === 'boolean' ? raw.type : 'string'
        fields[key] = {
            type,
            ...(typeof raw.title === 'string' && { title: raw.title }),
            ...(typeof raw.description === 'string' && { description: raw.description }),
            ...(typeof raw.default === typeof defaultOf(type) && {
                default: raw.default as string | number | boolean
            })
        }
    }
    return fields
}

function defaultOf(type: PluginConfigField['type']): string | number | boolean {
    return type === 'number' ? 0 : type === 'boolean' ? false : ''
}

/**
 * The content hash of a plugin folder, as the first 8 hex digits of a SHA-256.
 *
 * Over each file's path relative to the folder and its bytes, in path order, with the
 * top-level `exclude` entries left out — the same set install copies, so a bundled copy and
 * the copy installed from it hash alike.
 */
export function folderHash(dir: string, exclude: string[]): string {
    const hash = createHash('sha256')
    const skipped = new Set(exclude.map((name) => name.toLowerCase()))

    const walk = (current: string): string[] =>
        readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
            const path = join(current, entry.name)
            if (current === dir && skipped.has(entry.name.toLowerCase())) return []
            return entry.isDirectory() ? walk(path) : entry.isFile() ? [path] : []
        })

    const files = walk(dir)
        .map((path) => ({ path, key: relative(dir, path).replace(/\\/g, '/').toLowerCase() }))
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

    for (const file of files) {
        hash.update(file.key)
        hash.update('\0')
        hash.update(
            file.key === MANIFEST_KEY ? manifestWithoutVersion(file.path) : readFileSync(file.path)
        )
        hash.update('\0')
    }
    return hash.digest('hex').slice(0, 8)
}

const MANIFEST_KEY = '.claude-plugin/plugin.json'

// Install writes `version` into the installed copy, so it is left out of the hash.
function manifestWithoutVersion(path: string): string {
    const manifest = readJsonFile(path)
    delete manifest.version
    return JSON.stringify(manifest)
}

/*
 * The version install writes into the installed copy. Claude Code records a plugin by its
 * version and re-reads it when that changes, so it is derived from the content. The `h` keeps
 * the pre-release part from being an all-digit number, which semver forbids with a leading zero.
 */
export function versionForHash(hash: string): string {
    return `1.0.0-h${hash}`
}

/** The `version` an installed copy's manifest holds, or undefined without one. */
export function installedVersion(dir: string): unknown {
    return readJsonFile(manifestPath(dir)).version
}

/** The hash of an installed copy, or null when the folder holds no plugin. */
export function installedHash(dir: string, exclude: string[]): string | null {
    return existsSync(manifestPath(dir)) && statSync(dir).isDirectory()
        ? folderHash(dir, exclude)
        : null
}
