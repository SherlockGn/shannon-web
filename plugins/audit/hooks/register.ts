import type { EngineInterface, Register } from 'claude-code'

// Shannon Web serves this plugin's database and settings here while it runs.
const BASE = 'http://127.0.0.1:5177/p/audit'
const SQL_URL = `${BASE}/sql`
const CONFIG_URL = `${BASE}/config`

const START = `INSERT INTO calls (call_id, session_id, agent_id, tool, cwd, started_at, input)
  VALUES (:callId, :sessionId, :agentId, :tool, :cwd, :startedAt, :input)`

const END = `UPDATE calls SET ended_at = :endedAt, duration_ms = :durationMs, is_error = :isError,
  denied = :denied, error = :error, result = :result WHERE call_id = :callId`

// What the status line says for audit; '' when nothing.
let shown = ''

// Touched only when the text changes: clearing it with undefined on every call drew "null".
// A problem stays shown until the request that had it goes through.
const report = ($: EngineInterface, problem: 'unreachable' | 'not-recorded', error?: unknown) => {
  const prefix = problem === 'unreachable' ? 'audit: Shannon Web not reachable' : 'audit: not recorded'
  const text = error === undefined ? (shown.startsWith(prefix) ? '' : shown) : `${prefix} (${error})`
  if (text === shown) return
  shown = text
  $.ui.status(text)
}

const post = async ($: EngineInterface, url: string, body: unknown) => {
  const res = await $.http.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.text}`)
  return res.text
}

// A call the server cannot take is lost; the status line says so.
const send = async ($: EngineInterface, sql: string, params: Record<string, unknown>) => {
  try {
    await post($, SQL_URL, { sql, params })
    report($, 'not-recorded')
  } catch (err) {
    report($, 'not-recorded', err)
  }
}

// Whether this session records, as set in Shannon Web. Off when it cannot be asked, which the
// status line says, so "not set to record" and "cannot reach Shannon Web" look different.
async function isEnabled($: EngineInterface): Promise<boolean> {
  try {
    const text = await post($, CONFIG_URL, { session: await $.session.id() })
    report($, 'unreachable')
    return (JSON.parse(text) as { enabled: boolean }).enabled === true
  } catch (err) {
    report($, 'unreachable', err)
    return false
  }
}

export const register: Register = on => {
  on('tool.call', async ($, e, next) => {
    if (!await isEnabled($)) return next(e)
    // A plugin's own $.tool.call carries no tool_use_id.
    const callId = e.tool_use_id ?? crypto.randomUUID()
    const startedAt = await $.clock.now()
    await send($, START, {
      callId,
      sessionId: await $.session.id(),
      agentId: e.agentId ?? null,
      tool: e.tool,
      cwd: await $.session.cwd(),
      startedAt,
      input: JSON.stringify(e),
    })

    const end = async (fields: { isError: number, denied: string | null, error: string | null, result: string | null }) => {
      const endedAt = await $.clock.now()
      await send($, END, { callId, endedAt, durationMs: endedAt - startedAt, ...fields })
    }

    try {
      const result = await next(e)
      await end({
        isError: result.isError ? 1 : 0,
        denied: result.deny ?? null,
        error: null,
        result: JSON.stringify(result),
      })
      return result
    } catch (err) {
      await end({ isError: 1, denied: null, error: String(err), result: null })
      throw err
    }
  }).catch(($, e, next) => {
    // Fail open: a broken audit must not stop the tool from running.
    $.ui.toast(`audit: ${e.tool} not recorded: ${next.error.message}`)
    return next(e)
  })
}
