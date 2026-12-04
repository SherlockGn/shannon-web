import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist')

mkdirSync(out, { recursive: true })
for (const entry of readdirSync(out)) {
    rmSync(join(out, entry), { recursive: true, force: true })
}

function buildIn(folder, args) {
    const cwd = join(root, folder)
    if (!existsSync(join(cwd, 'node_modules'))) {
        throw new Error(`${folder}/node_modules is missing. Run \`npm install --prefix ${folder}\` first.`)
    }
    console.log(`Building ${folder}...`)
    execFileSync(process.execPath, args, { cwd, stdio: 'inherit' })
}

buildIn('ui', [join('node_modules', 'vite', 'bin', 'vite.js'), 'build'])
buildIn('shannon', ['build.mjs'])

console.log('The server is in dist/.')
console.log('Start it with `node dist/server.js` and open the URL it prints.')
