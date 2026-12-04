// Only the Windows build of the native addon ships in `shannon/native`.
if (process.platform !== 'win32') {
    console.error(`Shannon web runs on Windows only; this machine is ${process.platform}.`)
    process.exit(1)
}

import('../index').catch((error: unknown) => {
    console.error('Shannon could not start:', error)
    process.exit(1)
})
