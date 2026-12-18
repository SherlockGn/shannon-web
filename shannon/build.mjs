import { build } from 'esbuild'
import { execFileSync } from 'child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(root, '..', 'dist')

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

// The commit this build is made from, which the updater compares with the release's.
// Empty when it cannot be told, which turns the update check off.
function git(...args) {
    try {
        return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    } catch {
        return ''
    }
}
const commit = process.env.GITHUB_SHA ?? git('rev-parse', 'HEAD')

// owner/name on GitHub, where the updater looks for the latest release.
const repo =
    process.env.GITHUB_REPOSITORY ??
    (/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(git('remote', 'get-url', 'origin'))?.[1] ?? '')

// The bundled Claude Code plugins, which the server installs and serves. Each plugin's
// tests/ stays out: it is for `claude plugin test`, not for an installed copy.
function copyPlugins() {
    const source = resolve(root, '..', 'plugins')
    const target = join(out, 'plugins')
    rmSync(target, { recursive: true, force: true })
    cpSync(source, target, {
        recursive: true,
        filter: (path) => !/[\\/]plugins[\\/][^\\/]+[\\/]tests$/.test(path)
    })
}

// The remote agent: its scripts and the source of the exe that CI compiles.
// The compiled exes are build outputs and stay out.
function copyAgent() {
    const source = resolve(root, '..', 'agent')
    if (!existsSync(source)) return
    const target = join(out, 'agent')
    rmSync(target, { recursive: true, force: true })
    cpSync(source, target, {
        recursive: true,
        filter: (path) => !path.endsWith('.exe')
    })
}

function copyNativeAddon() {
    const source = join(root, 'native')
    const built = join(source, 'index.js')
    if (!existsSync(built)) {
        throw new Error(
            'The native addon is not present. `native/` holds the compiled addon; ' +
                'the index of sessions is written against it.'
        )
    }
    const target = join(out, 'node_modules', 'shannon-native')
    rmSync(target, { recursive: true, force: true })
    mkdirSync(target, { recursive: true })
    for (const name of ['index.js', 'package.json']) {
        cpSync(join(source, name), join(target, name))
    }
    for (const name of readdirSync(source).filter((one) => one.endsWith('.node'))) {
        cpSync(join(source, name), join(target, name))
    }
}

const sdkImportMeta = {
    name: 'sdk-import-meta',
    setup(build) {
        build.onLoad({ filter: /claude-agent-sdk[\\/]sdk\.mjs$/ }, async (args) => ({
            contents: readFileSync(args.path, 'utf8').replaceAll(
                'import.meta.url',
                'require("node:url").pathToFileURL(__filename).href'
            ),
            loader: 'js'
        }))
    }
}

async function main() {
    mkdirSync(out, { recursive: true })

    const bundle = {
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node22',
        plugins: [sdkImportMeta],
        external: ['shannon-native', '@anthropic-ai/claude-agent-sdk-*'],
        define: {
            __SHANNON_VERSION__: JSON.stringify(version),
            __SHANNON_COMMIT__: JSON.stringify(commit),
            __SHANNON_BUILT_AT__: JSON.stringify(Date.now()),
            __SHANNON_REPO__: JSON.stringify(repo)
        },
        logLevel: 'warning'
    }

    await build({
        ...bundle,
        entryPoints: [join(root, 'main', 'web', 'server-entry.ts')],
        outfile: join(out, 'server.js')
    })

    // The plugins command: install, uninstall, enable or disable every bundled plugin.
    await build({
        ...bundle,
        entryPoints: [join(root, 'main', 'plugins', 'cli.ts')],
        outfile: join(out, 'plugins-cli.js')
    })

    rmSync(join(out, 'resources'), { recursive: true, force: true })
    mkdirSync(join(out, 'resources'), { recursive: true })
    for (const name of readdirSync(join(root, 'resources'))) {
        cpSync(join(root, 'resources', name), join(out, 'resources', name))
    }

    copyNativeAddon()
    copyPlugins()
    copyAgent()

    writeFileSync(
        join(out, 'package.json'),
        `${JSON.stringify(
            {
                name: 'shannon-web',
                version,
                private: true,
                description: 'Shannon as a web server: the session UI in a browser.',
                engines: { node: '>=22.13' },
                scripts: { start: 'node server.js' }
            },
            null,
            4
        )}\n`
    )

    writeFileSync(
        join(out, 'start.cmd'),
        [
            '@echo off',
            'rem Shannon as a server. Open the URL it prints.',
            // Every path is the script's own, so it runs from wherever it was called.
            ':run',
            // 75: the server updated itself and asks to be started again.
            'node "%~dp0server.js" %*',
            'if %errorlevel%==75 goto run',
            ''
        ].join('\r\n')
    )

    writeFileSync(
        join(out, 'plugins.cmd'),
        [
            '@echo off',
            'rem plugins install^|uninstall^|enable^|disable: the same change to every bundled plugin.',
            'node "%~dp0plugins-cli.js" %*',
            ''
        ].join('\r\n')
    )

    console.log('The server is in dist/.')
}

await main()
