/**
 * The backend, as something that can be run.
 *
 * The output is `dist/server.js` — one file, the whole main process: the
 * session host, the Claude Code processes it drives, and the HTTP server that
 * answers a browser. `node dist/server.js` is the whole of it.
 *
 * The server bundle is CommonJS because the CLI's SDK is an ES module that
 * resolves files against `import.meta.url`, and CommonJS has no such thing —
 * so the bundler rewrites it to the bundle's own path.
 */
import { build } from 'esbuild'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(root, '..', 'dist')

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

/**
 * The native addon, which the index of sessions is written against.
 *
 * It is a compiled `.node` file and cannot be bundled, so it is copied as
 * what it is: a package in `node_modules`, which the server resolves from
 * beside itself.
 */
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

/**
 * The CLI's SDK, in CommonJS.
 *
 * It is an ES module that resolves files against `import.meta.url`, and
 * CommonJS has no such thing — so the bundler rewrites it to the bundle's
 * own path, which is where the files it looks for are.
 */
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

    await build({
        entryPoints: [join(root, 'main', 'web', 'server-entry.ts')],
        outfile: join(out, 'server.js'),
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node22',
        plugins: [sdkImportMeta],
        /*
         * Two things cannot be bundled: the native addon, which is a compiled
         * binary, and the CLI's platform package, which is hundreds of
         * megabytes of the user's own `claude.exe` — the server prefers the
         * one they already have and says so if it cannot find it.
         */
        external: ['shannon-native', '@anthropic-ai/claude-agent-sdk-*'],
        define: { 'process.env.SHANNON_VERSION': JSON.stringify(version) },
        logLevel: 'warning'
    })

    /*
     * The files the app reads from beside itself: the model list it falls back
     * to, and the verbs the spinner shows while it is waiting.
     */
    rmSync(join(out, 'resources'), { recursive: true, force: true })
    mkdirSync(join(out, 'resources'), { recursive: true })
    for (const name of readdirSync(join(root, 'resources'))) {
        cpSync(join(root, 'resources', name), join(out, 'resources', name))
    }

    copyNativeAddon()

    writeFileSync(
        join(out, 'package.json'),
        `${JSON.stringify(
            {
                name: 'shannon-lightweight',
                version,
                private: true,
                description: 'Shannon as a web server: the session UI in a browser.',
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
            'cd /d "%~dp0"',
            'set SHANNON_APP_ROOT=%~dp0',
            'node server.js',
            ''
        ].join('\r\n')
    )

    writeFileSync(
        join(out, 'start.sh'),
        [
            '#!/bin/sh',
            '# Shannon as a server. Open the URL it prints.',
            'cd "$(dirname "$0")"',
            'SHANNON_APP_ROOT="$(pwd)" exec node server.js',
            ''
        ].join('\n')
    )

    console.log('The server is in dist/.')
}

await main()
