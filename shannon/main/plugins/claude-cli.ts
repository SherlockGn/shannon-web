import { spawn } from 'child_process'
import { resolveClaudeBinary } from '../sdk-options'

/*
 * Runs `claude <args>`. The binary can be an executable, an npm .cmd shim (which only
 * cmd.exe can start), or the package's JavaScript entry (run with this Node).
 */
export function runClaude(args: string[], stdin?: string): Promise<string> {
    const binary = resolveClaudeBinary()
    if (!binary)
        return Promise.reject(
            new Error('Claude Code was not found. Install it, or put `claude` on PATH.')
        )

    const isScript = /\.(c|m)?js$/i.test(binary)
    const isShim = /\.cmd$/i.test(binary)
    const command = isScript ? process.execPath : isShim ? `"${binary}"` : binary
    const argv = isScript ? [binary, ...args] : isShim ? args.map(quoteForCmd) : args

    return new Promise((resolve, reject) => {
        const child = spawn(command, argv, { windowsHide: true, shell: isShim })
        let stdout = ''
        let stderr = ''
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
        child.on('error', reject)
        child.on('close', (code) => {
            if (code === 0) resolve(stdout)
            else
                reject(
                    new Error(failureMessage(stdout, stderr) || `claude exited with code ${code}`)
                )
        })
        child.stdin.end(stdin ?? '')
    })
}

export async function runClaudeJson(args: string[], stdin?: string): Promise<unknown> {
    return JSON.parse(await runClaude(args, stdin))
}

// Arguments here are ids, paths and flags; a space or quote is the only thing to guard.
function quoteForCmd(arg: string): string {
    return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg
}

// A failed --json run prints {"outcome":"failed","message":...} on stdout.
function failureMessage(stdout: string, stderr: string): string {
    for (const line of stdout.split('\n')) {
        if (!line.trimStart().startsWith('{')) continue
        try {
            const parsed: unknown = JSON.parse(line)
            if (typeof parsed === 'object' && parsed !== null && 'message' in parsed) {
                const message = (parsed as { message: unknown }).message
                if (typeof message === 'string') return message
            }
        } catch {
            // Not the outcome line.
        }
    }
    return stderr.trim() || stdout.trim()
}
