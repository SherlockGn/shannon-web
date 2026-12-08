import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { candidatesIn, remarkFileLinks } from '../src/lib/file-links'

/** The paths the plugin turns into links, in the order it finds them. */
function linksIn(markdown: string): string[] {
    const processor = unified().use(remarkParse).use(remarkFileLinks)
    const tree = processor.parse(markdown)
    void processor.run(tree, { value: markdown })

    const links: string[] = []
    const walk = (node: { type: string; url?: string; children?: unknown[] }) => {
        if (node.type === 'link' && node.url?.startsWith('file:')) {
            const text = (node.children as { value?: string }[] | undefined)
                ?.map((one) => one.value ?? '')
                .join('')
            links.push(text ?? '')
        }
        for (const child of (node.children ?? []) as { type: string }[]) walk(child)
    }
    walk(tree)
    return links
}

const SCREENSHOT = 'C:\\Users\\Neko Gong\\.shannon\\cache\\attachments\\paste-e1e0310c.png'
const NOTES = 'C:\\Users\\Neko Gong\\.shannon\\cache\\attachments\\file-4d6ddec6.md'
const LICENSE = 'C:\\Users\\Neko Gong\\Documents\\ChatTTS-ui-main\\LICENSE'
const PACKAGE = 'C:\\Users\\Neko Gong\\Documents\\Shannon-lightweight\\package.json'

test('a path in a sentence, with spaces in it', () => {
    const text = `截图在 ${SCREENSHOT}，别忘了看。`
    assert.deepEqual(candidatesIn(text), [SCREENSHOT])
    assert.deepEqual(linksIn(text), [SCREENSHOT])
})

test('a path that carries no extension', () => {
    const text = `许可文件是 ${LICENSE} 这个。`
    assert.deepEqual(candidatesIn(text), [LICENSE])
    assert.deepEqual(linksIn(text), [LICENSE])
})

test('a path that follows Chinese text', () => {
    const text = `这个文件不存在：${NOTES}`
    assert.deepEqual(candidatesIn(text), [NOTES])
    assert.deepEqual(linksIn(text), [NOTES])
})

test('a path in a mention', () => {
    const text = `@"${SCREENSHOT}"`
    assert.deepEqual(candidatesIn(text), [SCREENSHOT])
    assert.deepEqual(linksIn(text), [SCREENSHOT])
})

test('a path in a list', () => {
    const text = `- ${LICENSE}`
    assert.deepEqual(candidatesIn(text), [LICENSE])
    assert.deepEqual(linksIn(text), [LICENSE])
})

test('a path in backticks', () => {
    const text = `看 \`${PACKAGE}\` 这个`
    assert.deepEqual(candidatesIn(text), [PACKAGE])
    assert.deepEqual(linksIn(text), [PACKAGE])
})

test('a path on a line of its own', () => {
    const text = `${PACKAGE}\n`
    assert.deepEqual(candidatesIn(text), [PACKAGE])
    assert.deepEqual(linksIn(text), [PACKAGE])
})

test('a relative path', () => {
    assert.deepEqual(candidatesIn('看 shannon/build.mjs 这个'), ['shannon/build.mjs'])
    assert.deepEqual(linksIn('看 shannon/build.mjs 这个'), ['shannon/build.mjs'])
})

test('a file name with an extension', () => {
    assert.deepEqual(candidatesIn('项目自己的 package.json 在上面'), ['package.json'])
})

test('a url is not a path', () => {
    assert.deepEqual(candidatesIn('见 https://example.com/foo/bar 页面'), [])
    assert.deepEqual(linksIn('见 https://example.com/foo/bar 页面'), [])
})

test('ordinary words are not paths', () => {
    assert.deepEqual(candidatesIn('这是普通的句子 english words only'), [])
})

test('the links and the candidates are the same', () => {
    const text = [
        `刚才那张截图存在 ${SCREENSHOT}，早先那份记录在 ${NOTES}，`,
        `ChatTTS 的许可文件是 ${LICENSE}，项目自己的 package.json 在 ${PACKAGE} 上面。`
    ].join('\n')
    assert.deepEqual(linksIn(text), candidatesIn(text))
})
