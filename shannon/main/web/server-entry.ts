// Only the Windows build of the native addon ships in `shannon/native`.
if (process.platform !== 'win32') {
    console.error(`Shannon Web runs on Windows only; this machine is ${process.platform}.`)
    process.exit(1)
}

// Settings are stored with node:sqlite, built in without a flag from Node 22.13.
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) {
    console.error(`Shannon Web needs Node 22.13 or newer; this is ${process.versions.node}.`)
    process.exit(1)
}

import('../index').catch((error: unknown) => {
    console.error('Shannon could not start:', error)
    process.exit(1)
})
