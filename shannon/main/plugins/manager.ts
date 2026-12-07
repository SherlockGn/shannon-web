import type { PluginInfo, PluginList } from '@shared/plugins'
import {
    folderHash,
    installedHash,
    installedVersion,
    loadCatalog,
    requirePlugin,
    versionForHash,
    type CatalogPlugin
} from './catalog'
import { runClaude, runClaudeJson } from './claude-cli'
import { isElevated } from './elevation'
import { isObject } from './json-file'
import {
    detectMode,
    managedEnabled,
    managedInstall,
    managedInstalled,
    managedSetEnabled,
    managedUninstall,
    readManagedSettings
} from './managed'
import { addToMarketplace, pluginDir, removeFromMarketplace } from './marketplace'
import { MANAGED_ROOT, MARKETPLACE, USER_ROOT, pluginId } from './paths'

/** Why changes cannot be made here, or null when they can. */
function blockedReason(isManaged: boolean): string | null {
    return isManaged && !isElevated()
        ? 'Managed plugins change managed settings, which needs administrator rights. ' +
              'Start Shannon Web as administrator to change them.'
        : null
}

export async function listPlugins(): Promise<PluginList> {
    const mode = detectMode()
    const catalog = loadCatalog()
    let error: string | null = null

    let states: Map<string, { installed: boolean; enabled: boolean }>
    try {
        states = mode.isManaged ? managedStates(catalog) : await userStates()
    } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure)
        states = new Map()
    }

    const root = mode.isManaged ? MANAGED_ROOT : USER_ROOT
    const plugins: PluginInfo[] = catalog.map((plugin) => {
        const state = states.get(plugin.name)
        const dir = pluginDir(root, plugin.name)
        const bundled = folderHash(plugin.dir, plugin.exclude)
        const installed = state?.installed ? installedHash(dir, plugin.exclude) : null
        return {
            name: plugin.name,
            displayName: plugin.displayName,
            description: plugin.description,
            bundledHash: bundled,
            installedHash: installed,
            // Different content, or a copy without the version Claude Code tracks it by.
            outdated:
                installed !== null &&
                (installed !== bundled || installedVersion(dir) !== versionForHash(bundled)),
            enabled: state?.enabled ?? false,
            hasPage: plugin.ui !== null,
            config: plugin.config
        }
    })

    return {
        isManaged: mode.isManaged,
        modeReason: mode.reason,
        blocked: blockedReason(mode.isManaged),
        plugins,
        error
    }
}

function managedStates(
    catalog: CatalogPlugin[]
): Map<string, { installed: boolean; enabled: boolean }> {
    const settings = readManagedSettings()
    return new Map(
        catalog.map((plugin) => [
            plugin.name,
            {
                installed: managedInstalled(plugin.name),
                enabled: managedEnabled(settings, pluginId(plugin.name))
            }
        ])
    )
}

// The user-scope plugins, as the claude CLI lists them.
async function userStates(): Promise<Map<string, { installed: boolean; enabled: boolean }>> {
    const listed = await runClaudeJson(['plugin', 'list', '--json'])
    const states = new Map<string, { installed: boolean; enabled: boolean }>()
    for (const entry of Array.isArray(listed) ? listed : []) {
        if (!isObject(entry) || entry.scope !== 'user' || typeof entry.id !== 'string') continue
        if (!entry.id.endsWith(`@${MARKETPLACE}`)) continue
        states.set(entry.id.slice(0, -`@${MARKETPLACE}`.length), {
            installed: true,
            enabled: entry.enabled === true
        })
    }
    return states
}

// One change at a time: two would race on the same settings and marketplace files.
let queue: Promise<unknown> = Promise.resolve()

function change(action: () => Promise<void> | void): Promise<void> {
    const run = queue.then(async () => {
        const mode = detectMode()
        const blocked = blockedReason(mode.isManaged)
        if (blocked) throw new Error(blocked)
        await action()
    })
    queue = run.catch(() => undefined)
    return run
}

/** Installs the bundled copy, or updates an installed copy whose hash differs. */
export function installPlugin(name: string): Promise<void> {
    return change(async () => {
        const plugin = requirePlugin(name)
        if (detectMode().isManaged) {
            managedInstall(plugin)
            return
        }

        addToMarketplace(USER_ROOT, plugin)
        const marketplaces = await runClaudeJson(['plugin', 'marketplace', 'list', '--json'])
        const known =
            Array.isArray(marketplaces) &&
            marketplaces.some((m) => isObject(m) && m.name === MARKETPLACE)
        if (!known)
            await runClaude([
                'plugin',
                'marketplace',
                'add',
                USER_ROOT,
                '--scope',
                'user',
                '--json'
            ])

        // A folder marketplace is read in place: the copy above updates an installed plugin.
        if (!(await userStates()).get(name)?.installed) {
            await runClaude(['plugin', 'install', pluginId(name), '--scope', 'user', '--json'])
        }
    })
}

export function uninstallPlugin(name: string): Promise<void> {
    return change(async () => {
        requirePlugin(name)
        if (detectMode().isManaged) {
            managedUninstall(name)
            return
        }

        await runClaude(['plugin', 'uninstall', pluginId(name), '--scope', 'user', '--json'])
        if (removeFromMarketplace(USER_ROOT, name)) {
            await runClaude([
                'plugin',
                'marketplace',
                'remove',
                MARKETPLACE,
                '--scope',
                'user',
                '--json'
            ])
        }
    })
}

/** Enables or disables the plugin in Claude Code, which it needs to run at all. */
export function setPluginEnabled(name: string, enabled: boolean): Promise<void> {
    return change(async () => {
        requirePlugin(name)
        if (detectMode().isManaged) {
            managedSetEnabled(name, enabled)
            return
        }
        await runClaude([
            'plugin',
            enabled ? 'enable' : 'disable',
            pluginId(name),
            '--scope',
            'user',
            '--json'
        ])
    })
}
