import type { EngineInterface, Register } from 'claude-code'

const CONFIG_URL = 'http://127.0.0.1:5177/p/no-tools/config'

async function isEnabled($: EngineInterface): Promise<boolean> {
  try {
    const res = await $.http.fetch(CONFIG_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: await $.session.id() }),
    })
    if (!res.ok) return false
    return (JSON.parse(res.text) as { enabled: boolean }).enabled === true
  } catch {
    return false
  }
}

export const register: Register = on => {
  on('tool.call', async ($, e, next) => {
    if (!await isEnabled($)) return next(e)
    return { deny: 'The user has disabled tool use. Answer directly without calling any tools.' }
  })
}
