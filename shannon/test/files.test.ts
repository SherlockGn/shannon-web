import assert from 'node:assert/strict'
import { test } from 'node:test'
import { homedir, tmpdir } from 'node:os'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkFiles, resolvePath } from '../main/files'

/** A file that is there, to look for. */
function aFile(): string {
    const path = join(tmpdir(), 'shannon-files-test.txt')
    writeFileSync(path, 'hello')
    return path
}

test('an absolute path is kept', () => {
    assert.equal(resolvePath('C:\\Windows\\win.ini', null), 'C:\\Windows\\win.ini')
})

test('a home folder is the user folder', () => {
    assert.equal(resolvePath('~/.shannon/settings.json', null), join(homedir(), '.shannon/settings.json'))
    assert.equal(resolvePath('~', null), homedir())
})

test('a relative path hangs off the session folder', () => {
    assert.equal(resolvePath('main/web/server.ts', 'C:\\work'), join('C:\\work', 'main/web/server.ts'))
    assert.equal(resolvePath('main/web/server.ts', null), join(process.cwd(), 'main/web/server.ts'))
})

test('the files that are there are the ones that are found', () => {
    const file = aFile()
    const found = checkFiles([join(tmpdir(), 'nope.txt'), file], null)
    assert.equal(found.length, 1)
    assert.equal(found[0].path, file)
    assert.equal(found[0].name, 'shannon-files-test.txt')
    assert.equal(found[0].size, 5)
})

test('a folder is not a file', () => {
    assert.deepEqual(checkFiles([tmpdir()], null), [])
})

test('the same path is only counted once', () => {
    const file = aFile()
    const found = checkFiles([file, file], null)
    assert.equal(found.length, 1)
})
