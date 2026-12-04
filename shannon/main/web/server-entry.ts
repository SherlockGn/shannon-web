import { join } from 'path'

declare const __dirname: string

// Only the Windows build of the native addon ships in `shannon/native`.
if (process.platform !== 'win32') {
    console.error(`Shannon web runs on Windows only; this machine is ${process.platform}.`)
    process.exit(1)
}

process.env.SHANNON_APP_ROOT ??= __dirname
process.env.SHANNON_WEB_ROOT ??= join(__dirname, 'public')

import('../index').catch((error: unknown) => {
    console.error('Shannon could not start:', error)
    process.exit(1)
})
