import { spawnSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { isElevated } from './elevation'
import { detectMode } from './managed'
import { installPlugin, listPlugins, setPluginEnabled, uninstallPlugin } from './manager'

/*
 * plugins <install|uninstall|enable|disable>: the same change to every bundled plugin.
 *
 * In managed mode the changes need administrator rights; without them the command starts an
 * elevated copy of itself, which asks with UAC, and prints what that copy did.
 */

const ACTIONS = ['install', 'uninstall', 'enable', 'disable'] as const
type Action = (typeof ACTIONS)[number]

// Passed to the elevated copy: its console closes when it ends, so it reports through this file.
const RESULT_FLAG = '--result'

async function main(argv: string[]): Promise<number> {
    const action = ACTIONS.find((one) => one === argv[0])
    const resultAt = argv.indexOf(RESULT_FLAG)
    const resultFile = resultAt >= 0 ? argv[resultAt + 1] : undefined

    if (!action) {
        console.error(`Usage: plugins <${ACTIONS.join('|')}>`)
        return 2
    }

    if (resultFile === undefined && detectMode().isManaged && !isElevated())
        return runElevated(action)

    let lines: string[]
    let failed: boolean
    try {
        ;({ lines, failed } = await applyToAll(action))
    } catch (error) {
        lines = [`Failed: ${error instanceof Error ? error.message : String(error)}`]
        failed = true
    }

    if (resultFile) writeFileSync(resultFile, lines.join('\n'), 'utf8')
    else for (const line of lines) console.log(line)
    return failed ? 1 : 0
}

// One line per plugin: what was done, or why nothing was; failed when any change failed.
async function applyToAll(action: Action): Promise<{ lines: string[]; failed: boolean }> {
    const list = await listPlugins()
    if (list.error) throw new Error(list.error)
    if (list.plugins.length === 0) return { lines: ['No bundled plugins.'], failed: false }

    const lines: string[] = []
    let failed = false
    for (const plugin of list.plugins) {
        const installed = plugin.installedHash !== null
        const step = ((): { skip: string } | { done: string; run: () => Promise<void> } => {
            switch (action) {
                case 'install':
                    if (installed && !plugin.outdated) return { skip: 'already up to date' }
                    return {
                        done: installed ? 'updated' : 'installed',
                        run: () => installPlugin(plugin.name)
                    }
                case 'uninstall':
                    if (!installed) return { skip: 'not installed' }
                    return { done: 'uninstalled', run: () => uninstallPlugin(plugin.name) }
                case 'enable':
                case 'disable': {
                    if (!installed) return { skip: 'not installed' }
                    const enable = action === 'enable'
                    if (plugin.enabled === enable) return { skip: `already ${action}d` }
                    return { done: `${action}d`, run: () => setPluginEnabled(plugin.name, enable) }
                }
            }
        })()

        if ('skip' in step) {
            lines.push(`${plugin.name}: ${step.skip}`)
            continue
        }
        try {
            await step.run()
            lines.push(`${plugin.name}: ${step.done}`)
        } catch (error) {
            lines.push(
                `${plugin.name}: failed: ${error instanceof Error ? error.message : String(error)}`
            )
            failed = true
        }
    }
    return { lines, failed }
}

/*
 * Starts this command again as administrator and waits for it. Start-Process -Verb RunAs is
 * what raises the UAC prompt; declining it is reported rather than shown as a failure of the
 * changes themselves.
 */
function runElevated(action: Action): number {
    const folder = mkdtempSync(join(tmpdir(), 'shannon-plugins-'))
    const resultFile = join(folder, 'result.txt')
    try {
        const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`
        const args = [process.argv[1], action, RESULT_FLAG, resultFile].map((one) =>
            quote(`"${one}"`)
        )
        const script =
            `$p = Start-Process -FilePath ${quote(process.execPath)} ` +
            `-ArgumentList ${args.join(',')} ` +
            '-Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode'

        console.log('Managed plugins need administrator rights; asking with UAC...')
        const run = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', script],
            {
                encoding: 'utf8',
                windowsHide: true
            }
        )

        let report = ''
        try {
            report = readFileSync(resultFile, 'utf8')
        } catch {
            // The elevated copy never ran: UAC was declined, or it could not start.
        }
        if (report) {
            console.log(report)
            return run.status ?? 1
        }
        const reason = `${run.stderr ?? ''}`.trim()
        console.error(
            /cancel/i.test(reason)
                ? 'Administrator approval was declined.'
                : reason || 'The elevated step did not run.'
        )
        return 1
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
}

main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
        console.error(error instanceof Error ? error.message : String(error))
        process.exit(1)
    }
)
