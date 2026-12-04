import { build } from 'esbuild'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(root, '..', 'dist')

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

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

    await build({
        entryPoints: [join(root, 'main', 'web', 'server-entry.ts')],
        outfile: join(out, 'server.js'),
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node22',
        plugins: [sdkImportMeta],
        external: ['shannon-native', '@anthropic-ai/claude-agent-sdk-*'],
        define: { __SHANNON_VERSION__: JSON.stringify(version) },
        logLevel: 'warning'
    })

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
            'cd /d "%~dp0"',
            'node server.js %*',
            ''
        ].join('\r\n')
    )

    console.log('The server is in dist/.')
}

await main()
