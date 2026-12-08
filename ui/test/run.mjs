import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The tests are TypeScript, so they are bundled first and run by node's own runner.
const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '.tmp')
mkdirSync(out, { recursive: true })

await build({
    entryPoints: [join(here, 'file-links.test.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: join(out, 'file-links.test.mjs'),
    external: ['node:*'],
    logLevel: 'warning'
})

const test = spawn(process.execPath, ['--test', join(out, 'file-links.test.mjs')], {
    stdio: 'inherit'
})
test.on('exit', (code) => {
    rmSync(out, { recursive: true, force: true })
    process.exit(code ?? 1)
})
