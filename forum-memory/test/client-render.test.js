import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

// The browser entry is a plain module-loader script. Load it in a minimal
// sandbox so its pure helpers can be regression-tested without a browser.
let definition
const sandbox = { window: { __ModuleLoader__: { load(value) { definition = value } } } }
vm.runInNewContext(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'), sandbox, { filename: 'client.js' })
const fakeReact = {
  createElement() {},
  useState() {},
  useEffect() {},
  useRef() {},
  useMemo() {},
  useCallback() {},
  Fragment: 'Fragment',
}
const client = definition.factory(name => {
  assert.equal(name, 'react')
  return fakeReact
})
const renderMarkdown = client.__test.renderMarkdown

test('indented Markdown block starts always advance and render', () => {
  const source = [
    '  # Indented heading',
    '',
    '  > indented quote',
    '',
    '   - indented item',
    '  1. indented ordered item',
    '',
    'final paragraph',
  ].join('\n')
  const html = renderMarkdown(source)
  assert.match(html, /<h2>Indented heading<\/h2>/)
  assert.match(html, /<blockquote>indented quote<\/blockquote>/)
  assert.match(html, /<ul><li>indented item<\/li><\/ul>/)
  assert.match(html, /<ol><li>indented ordered item<\/li><\/ol>/)
  assert.match(html, /<p>final paragraph<\/p>/)
  assert.equal(html.includes('<p></p>'), false)
})

test('Markdown escaping and inline formatting stay bounded', () => {
  const html = renderMarkdown('# **Title**\n\nA `<script>` and [link](https://example.test) here.\n\n```js\nconst x = "<&>"\n```')
  assert.match(html, /<h2><strong>Title<\/strong><\/h2>/)
  assert.ok(html.includes('<code>&lt;script&gt;</code>'))
  assert.ok(html.includes('href="https://example.test"'))
  assert.ok(html.includes('const x = &quot;&lt;&amp;&gt;&quot;'))
  assert.equal(html.includes('<script>'), false)
})

test('the English locale copy contains no Chinese and has the same keys as Chinese', () => {
  const messages = client.__test.messages
  assert.equal(messages.en.title, 'Memory forum')
  assert.equal(messages.zh.title, '记忆论坛')
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.zh).sort())
  for (const [key, value] of Object.entries(messages.en)) {
    assert.equal(/[\u3400-\u9fff]/.test(value), false, 'English copy contains Chinese in ' + key)
  }
})
