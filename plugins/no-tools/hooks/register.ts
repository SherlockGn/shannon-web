import type { EngineInterface, Register } from 'claude-code'

const CONFIG_URL = 'http://127.0.0.1:5177/p/no-tools/config'

interface Options {
  enabled: boolean
  onlyBash: boolean
}

async function options($: EngineInterface): Promise<Options> {
  try {
    const res = await $.http.fetch(CONFIG_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: await $.session.id() }),
    })
    if (!res.ok) return { enabled: false, onlyBash: false }
    const body = JSON.parse(res.text) as { enabled?: boolean; config?: { onlyBash?: unknown } }
    return {
      enabled: body.enabled === true,
      onlyBash: body.config?.onlyBash === true,
    }
  } catch {
    return { enabled: false, onlyBash: false }
  }
}

export const register: Register = on => {
  on('tool.call', async ($, e, next) => {
    const { enabled, onlyBash } = await options($)
    if (!enabled) return next(e)
    if (onlyBash && e.tool !== 'Bash') return next(e)
    return {
      deny: onlyBash
        ? 'The user has disabled the Bash tool. Answer without running shell commands.'
        : 'The user has disabled tool use. Answer directly without calling any tools.',
    }
  })
}
