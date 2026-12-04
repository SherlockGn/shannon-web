import { join } from 'path'
import { forceServerMode } from '../settings'


declare const __dirname: string

process.env.SHANNON_APP_ROOT ??= __dirname
process.env.SHANNON_WEB_ROOT ??= join(__dirname, 'public')

forceServerMode()

import('../index').catch((error: unknown) => {
    console.error('Shannon could not start:', error)
    process.exit(1)
})
