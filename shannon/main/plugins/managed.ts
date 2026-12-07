import { copyFileSync, existsSync, readdirSync } from 'fs'
import { basename, dirname } from 'path'
import { loadCatalog, manifestPath, type CatalogPlugin } from './catalog'
import {
    child,
    isObject,
    readJsonFile,
    removeChild,
    writeJsonFile,
    type JsonObject
} from './json-file'
import { addToMarketplace, pluginDir, removeFromMarketplace } from './marketplace'
import { MANAGED_ROOT, MANAGED_SETTINGS, MARKETPLACE, pluginId } from './paths'

// Edits managed settings and the Program Files marketplace; needs administrator rights.

const GUARD = 'sec-default@builtin'

export interface Mode {
    isManaged: boolean
    reason: string
}

// Managed mode only when policy keeps user-installed plugins from running.
export function detectMode(): Mode {
    if (!existsSync(MANAGED_SETTINGS)) return { isManaged: false, reason: 'no managed settings' }

    const settings = readJsonFile(MANAGED_SETTINGS)
    if (settings.allowManagedHooksOnly === true) {
        return { isManaged: true, reason: 'managed settings set allowManagedHooksOnly' }
    }
    const guard = objectAt(settings, 'pluginConfigs', 'cc-plugin-sec-default@builtin', 'options')
    if (guard?.allowManagedModsOnly === true) {
        return { isManaged: true, reason: 'managed settings set allowManagedModsOnly' }
    }
    return { isManaged: false, reason: 'managed settings allow user plugins' }
}

function objectAt(root: JsonObject, ...keys: string[]): JsonObject | undefined {
    let current: unknown = root
    for (const key of keys) {
        if (!isObject(current)) return undefined
        current = current[key]
    }
    return isObject(current) ? current : undefined
}

export function managedInstalled(name: string): boolean {
    return existsSync(manifestPath(pluginDir(MANAGED_ROOT, name)))
}

export function managedInstall(plugin: CatalogPlugin): void {
    backupOnce()
    addToMarketplace(MANAGED_ROOT, plugin)

    const settings = readJsonFile(MANAGED_SETTINGS)
    register(settings, pluginId(plugin.name))
    writeJsonFile(MANAGED_SETTINGS, settings)
}

export function managedUninstall(name: string): void {
    backupOnce()
    const marketplaceEmpty = removeFromMarketplace(MANAGED_ROOT, name)

    const id = pluginId(name)
    const settings = readJsonFile(MANAGED_SETTINGS)
    removeChild(settings, 'enabledPlugins', id)
    if (Array.isArray(settings.prependPlugins)) {
        const prepend = settings.prependPlugins.filter((one) => one !== id)
        // A list of only the guard is the default.
        if (prepend.length === 1 && prepend[0] === GUARD) delete settings.prependPlugins
        else settings.prependPlugins = prepend
    }
    if (marketplaceEmpty) removeChild(settings, 'extraKnownMarketplaces', MARKETPLACE)
    writeJsonFile(MANAGED_SETTINGS, settings)
}

export function managedSetEnabled(name: string, enabled: boolean): void {
    if (!managedInstalled(name)) throw new Error(`${name} is not installed`)
    backupOnce()
    const settings = readJsonFile(MANAGED_SETTINGS)
    if (enabled) register(settings, pluginId(name))
    else child(settings, 'enabledPlugins')[pluginId(name)] = false
    writeJsonFile(MANAGED_SETTINGS, settings)
}

/*
 * Whether managed settings enable the plugin with every key register() writes. Without the
 * marketplace's source, Claude Code does not count the plugin as managed and, under
 * allowManagedHooksOnly, refuses its hooks module.
 */
export function managedEnabled(settings: JsonObject, id: string): boolean {
    const source = objectAt(settings, 'extraKnownMarketplaces', MARKETPLACE, 'source')
    return (
        objectAt(settings, 'enabledPlugins')?.[id] === true &&
        source?.source === 'directory' &&
        typeof source.path === 'string' &&
        source.path.toLowerCase() === MANAGED_ROOT.toLowerCase() &&
        Array.isArray(settings.prependPlugins) &&
        settings.prependPlugins.includes(id)
    )
}

export function readManagedSettings(): JsonObject {
    return readJsonFile(MANAGED_SETTINGS)
}

// Writes every key that makes Claude Code load the plugin as the organization's.
function register(settings: JsonObject, id: string): void {
    child(settings, 'extraKnownMarketplaces')[MARKETPLACE] = {
        source: { source: 'directory', path: MANAGED_ROOT }
    }
    child(settings, 'enabledPlugins')[id] = true

    // Setting prependPlugins replaces the default list, so the built-in guard is named in it.
    let prepend: unknown[]
    if (!Array.isArray(settings.prependPlugins)) {
        prepend = [id, GUARD]
    } else {
        prepend = [...settings.prependPlugins]
        if (!prepend.includes(id)) {
            const guardAt = prepend.indexOf(GUARD)
            prepend.splice(guardAt < 0 ? prepend.length : guardAt, 0, id)
        }
    }
    settings.prependPlugins = observersFirst(prepend)
}

/*
 * The order of prependPlugins is the order of the hook chain. A plugin that observes every
 * call (metadata.observes) goes first, so it sees a call another plugin answers without passing
 * it on; everything else keeps its order.
 */
function observersFirst(prepend: unknown[]): unknown[] {
    const observers = new Set(
        loadCatalog()
            .filter((plugin) => plugin.observes)
            .map((plugin) => pluginId(plugin.name))
    )
    const isObserver = (entry: unknown): boolean =>
        typeof entry === 'string' && observers.has(entry)
    return [...prepend.filter(isObserver), ...prepend.filter((entry) => !isObserver(entry))]
}

// Keeps the managed settings as they were before the first change made here.
function backupOnce(): void {
    if (!existsSync(MANAGED_SETTINGS)) return
    const dir = dirname(MANAGED_SETTINGS)
    const name = basename(MANAGED_SETTINGS)
    if (readdirSync(dir).some((file) => file.startsWith(`${name}.bak-`))) return
    copyFileSync(MANAGED_SETTINGS, `${MANAGED_SETTINGS}.bak-${timestamp()}`)
}

function timestamp(): string {
    const now = new Date()
    const two = (n: number): string => String(n).padStart(2, '0')
    return (
        `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-` +
        `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
    )
}
