import { copyFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, unlinkSync } from 'fs'
import { join } from 'path'
import {
    folderHash,
    manifestPath as pluginManifestPath,
    versionForHash,
    type CatalogPlugin
} from './catalog'
import { isObject, readJsonFile, writeJsonFile, type JsonObject } from './json-file'
import { MARKETPLACE } from './paths'

// A directory marketplace: root/.claude-plugin/marketplace.json listing root/plugins/<name>.

export function pluginDir(root: string, name: string): string {
    return join(root, 'plugins', name)
}

function manifestPath(root: string): string {
    return join(root, '.claude-plugin', 'marketplace.json')
}

export function addToMarketplace(root: string, plugin: CatalogPlugin): void {
    const target = pluginDir(root, plugin.name)
    syncDir(plugin.dir, target, plugin.exclude)

    const installed = readJsonFile(pluginManifestPath(target))
    installed.version = versionForHash(folderHash(plugin.dir, plugin.exclude))
    writeJsonFile(pluginManifestPath(target), installed)

    const manifest = readJsonFile(manifestPath(root))
    manifest.name = MARKETPLACE
    manifest.owner ??= { name: 'Tianhe' }
    const plugins = entries(manifest).filter((entry) => entryName(entry) !== plugin.name)
    plugins.push({
        name: plugin.name,
        source: `./plugins/${plugin.name}`,
        description: plugin.description
    })
    manifest.plugins = plugins
    writeJsonFile(manifestPath(root), manifest)
}

/** Returns true when no plugin is left, in which case the whole root is deleted. */
export function removeFromMarketplace(root: string, name: string): boolean {
    deleteTree(pluginDir(root, name))

    const manifest = readJsonFile(manifestPath(root))
    const plugins = entries(manifest).filter((entry) => entryName(entry) !== name)
    if (plugins.length > 0) {
        manifest.plugins = plugins
        writeJsonFile(manifestPath(root), manifest)
        return false
    }
    deleteTree(root)
    return true
}

function entries(manifest: JsonObject): unknown[] {
    return Array.isArray(manifest.plugins) ? [...manifest.plugins] : []
}

function entryName(entry: unknown): unknown {
    return isObject(entry) ? entry.name : undefined
}

/*
 * Updates dst in place: running Claude Code sessions watch plugin folders, so they cannot be
 * recreated. Excluded names are treated as absent from src, so an earlier copy of them is
 * removed too; exclusions name top-level entries only.
 */
function syncDir(src: string, dst: string, exclude: string[]): void {
    const excluded = new Set(exclude.map((name) => name.toLowerCase()))
    const kept = readdirSync(src, { withFileTypes: true }).filter(
        (entry) => !excluded.has(entry.name.toLowerCase())
    )
    const keptFiles = new Set(kept.filter((e) => e.isFile()).map((e) => e.name.toLowerCase()))
    const keptDirs = new Set(kept.filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase()))

    mkdirSync(dst, { recursive: true })
    for (const entry of readdirSync(dst, { withFileTypes: true })) {
        const name = entry.name.toLowerCase()
        if (entry.isDirectory() && !keptDirs.has(name)) deleteTree(join(dst, entry.name))
        else if (!entry.isDirectory() && !keptFiles.has(name)) unlinkSync(join(dst, entry.name))
    }

    for (const entry of kept) {
        if (entry.isFile()) copyFileSync(join(src, entry.name), join(dst, entry.name))
        else if (entry.isDirectory()) syncDir(join(src, entry.name), join(dst, entry.name), [])
    }
}

/*
 * Deletes every file, then every folder nothing holds open; a folder a running Claude Code
 * session watches stays behind empty.
 */
function deleteTree(dir: string): void {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) deleteTree(path)
        else unlinkSync(path)
    }
    try {
        rmdirSync(dir)
    } catch {
        // Held open by a running session; it stays behind empty.
    }
}
