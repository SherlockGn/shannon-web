import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const world = (on: On, onlyBash: boolean, enabled = true) => {
  on('http.fetch', () => {
    const text = JSON.stringify({ enabled, config: { onlyBash } })
    return { value: { status: 200, ok: true, headers: {}, text } }
  })
  on('session.id', () => ({ value: 's1' }))
  on('tool.call', () => ({ result: { stdout: 'hi' }, text: 'hi' }))
}

test('every tool is denied by default', async ($, on) => {
  world(on, false)

  const ran = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/notes.txt' })

  expect(ran.deny).toBe('The user has disabled tool use. Answer directly without calling any tools.')
})

test('only Bash is denied when the option is on', async ($, on) => {
  world(on, true)

  const bash = await $.tool.call({ tool: 'Bash', command: 'ls' })
  const read = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/notes.txt' })

  expect(bash.deny).toBe('The user has disabled the Bash tool. Answer without running shell commands.')
  expect(read.deny).toBeUndefined()
  expect(read.text).toBe('hi')
})

test('nothing is denied when the plugin is off', async ($, on) => {
  world(on, false, false)

  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' })

  expect(ran.deny).toBeUndefined()
  expect(ran.text).toBe('hi')
})
