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

// The remote agent's exe: the .NET Framework 4 compiler that ships with Windows
// builds it, the same way the CI does. It is not on every machine.
function buildAgent() {
    const framework = process.env.SystemRoot ?? 'C:\\Windows'
    const folder = join(root, 'dist', 'agent')
    mkdirSync(folder, { recursive: true })
    const sourceDir = join(root, 'agent', 'exe')
    const src = readdirSync(sourceDir).filter((name) => name.endsWith('.cs')).sort().map((name) => join(sourceDir, name))
    const compilers = [
        { csc: join(framework, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'), platform: 'x86', exe: join(folder, 'agent-x86.exe') },
        { csc: join(framework, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), platform: 'x64', exe: join(folder, 'agent-x64.exe') }
    ]
    for (const { csc, platform, exe } of compilers) {
        if (!existsSync(csc)) {
            console.log(`No ${platform} compiler at ${csc}; the agent exe for ${platform} is not built.`)
            continue
        }
        const busybox = join(root, 'agent', 'busybox', `busybox-${platform}.exe`)
        console.log(`Building the agent exe for ${platform}...`)
        execFileSync(csc, ['/nologo', '/target:exe', `/platform:${platform}`, '/optimize+', `/out:${exe}`, `/resource:${busybox},Shannon.busybox.exe`, ...src], { stdio: 'inherit' })
    }
}

buildIn('ui', [join('node_modules', 'vite', 'bin', 'vite.js'), 'build'])
buildIn('shannon', ['build.mjs'])
buildAgent()

console.log('The server is in dist/.')
console.log('Start it with `node dist/server.js` and open the URL it prints.')
