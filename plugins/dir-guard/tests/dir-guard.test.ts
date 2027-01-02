import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const world = (
    on: On,
    directories: string,
    enabled = true,
    cwd = 'C:/Users/Neko Gong/Documents'
) => {
    on('http.fetch', ($, e) => {
        if (e.url.endsWith('/config')) {
            const text = JSON.stringify({ enabled, config: { directories } })
            return { value: { status: 200, ok: true, headers: {}, text } }
        }
        if (e.url.endsWith('/env')) {
            const text = JSON.stringify({ env: { USERPROFILE: 'C:/Users/Neko Gong' } })
            return { value: { status: 200, ok: true, headers: {}, text } }
        }
        return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    })
    on('session.id', () => ({ value: 's1' }))
    on('session.cwd', () => ({ value: cwd }))
    on('tool.call', () => ({ result: { stdout: 'hi' }, text: 'hi' }))
}

test('a command that names the protected folder is refused', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop')

    const ran = await $.tool.call({ tool: 'Bash', command: 'cat "C:/Users/Neko Gong/Desktop/notes.txt"' })

    expect(ran.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
})

test('a command outside the protected folder runs', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop')

    const ran = await $.tool.call({ tool: 'Bash', command: 'cat "C:/Users/Neko Gong/Documents/notes.txt"' })

    expect(ran.deny).toBeUndefined()
    expect(ran.text).toBe('hi')
})

test('a path with a variable the guard cannot resolve is refused', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop')

    const ran = await $.tool.call({ tool: 'Bash', command: 'cat "$SOMEWHERE/notes.txt"' })

    expect(ran.deny).toContain('cannot be parsed because an environment variable in it is unknown')
})

test('a file inside the protected folder is refused', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop')

    const read = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/Desktop/notes.txt' })
    const write = await $.tool.call({ tool: 'Write', file_path: 'C:/Users/Neko Gong/Desktop/notes.txt', content: 'x' })

    expect(read.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
    expect(write.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
})

test('a file outside the protected folder is read', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop')

    const ran = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/Documents/notes.txt' })

    expect(ran.deny).toBeUndefined()
    expect(ran.text).toBe('hi')
})

test('the protected folder may be named by the home folder', async ($, on) => {
    world(on, '%USERPROFILE%/Desktop')

    const ran = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/Desktop/notes.txt' })

    expect(ran.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
})

test('the home folder may be named by $HOME, which Windows does not set', async ($, on) => {
    world(on, '%USERPROFILE%/Desktop')

    const ran = await $.tool.call({ tool: 'Bash', command: 'cat "$HOME/Desktop/notes.txt"' })

    expect(ran.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
})

test('a bare folder name is refused when the command names its parent', async ($, on) => {
    world(on, '%USERPROFILE%/Desktop')

    const ran = await $.tool.call({ tool: 'Bash', command: 'tar -C "$HOME" Desktop' })

    expect(ran.deny).toBe(
        'User has disabled your access to folder "C:/Users/Neko Gong/Desktop".'
    )
})

test('a guard that is off lets every call through', async ($, on) => {
    world(on, 'C:/Users/Neko Gong/Desktop', false)

    const ran = await $.tool.call({ tool: 'Read', file_path: 'C:/Users/Neko Gong/Desktop/notes.txt' })

    expect(ran.deny).toBeUndefined()
    expect(ran.text).toBe('hi')
})

test('a wildcard in a relative path is not the protected folder', async ($, on) => {
    world(on, '%USERPROFILE%/Music', true, 'C:/Users/Neko Gong/Documents/share-my-file-rust')

    const ran = await $.tool.call({ tool: 'Bash', command: 'ls backend/*' })

    expect(ran.deny).toBeUndefined()
    expect(ran.text).toBe('hi')
})

test('a wildcard that can reach the protected folder is refused', async ($, on) => {
    world(on, '%USERPROFILE%/Music', true, 'C:/Users/Neko Gong')

    const ran = await $.tool.call({ tool: 'Bash', command: 'ls *' })

    expect(ran.deny).toBe('User has disabled your access to folder "C:/Users/Neko Gong/Music".')
})
