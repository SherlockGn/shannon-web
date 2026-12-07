import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

type Post = { url: string, sql: string, params: Record<string, any> }

const world = (on: On, posts: Post[], status = 200) => {
  on('http.fetch', ($, e) => {
    // The settings request: this session records.
    if (e.url.endsWith('/config')) {
      return { value: { status: 200, ok: true, headers: {}, text: '{"enabled":true,"config":{}}' } }
    }
    const body = JSON.parse(e.init?.body ?? '{}')
    posts.push({ url: e.url, sql: body.sql, params: body.params })
    return { value: { status, ok: status === 200, headers: {}, text: '{}' } }
  })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:/work' }))
  on('ui.status', () => ({ value: undefined }))
  let t = 1000
  on('clock.now', () => ({ value: (t += 5) }))
  on('tool.call', () => ({ result: { stdout: 'hi' }, text: 'hi' }))
}

test('records start and end of a tool call', async ($, on) => {
  const posts: Post[] = []
  world(on, posts)

  const ran = await $.tool.call({ tool: 'Bash', command: 'echo hi' })

  expect(ran.text).toBe('hi')
  expect(posts.length).toBe(2)
  const [start, end] = posts
  expect(start!.url).toBe('http://127.0.0.1:5177/p/audit/sql')
  expect(start!.sql).toMatch(/^INSERT INTO calls/)
  expect(start!.params.sessionId).toBe('s1')
  expect(start!.params.cwd).toBe('C:/work')
  expect(JSON.parse(start!.params.input).command).toBe('echo hi')
  expect(end!.sql).toMatch(/^UPDATE calls/)
  expect(end!.params.callId).toBe(start!.params.callId)
  expect(end!.params.durationMs).toBe(5)
  expect(end!.params.isError).toBe(0)
  expect(JSON.parse(end!.params.result).text).toBe('hi')
})

test('a server that refuses still lets the tool run', async ($, on) => {
  const posts: Post[] = []
  world(on, posts, 500)

  const ran = await $.tool.call({ tool: 'Bash', command: 'echo hi' })

  expect(ran.text).toBe('hi')
  expect(posts.length).toBe(2)
})
