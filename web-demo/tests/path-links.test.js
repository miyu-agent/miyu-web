// @ts-check
//! 回答里写的路径能点（`ui/path-links.js`、`model/path-words.js`，蓝图 `web.md`「她的回答：Markdown」第 4 条）：她在写的时候一次都不问，
//! 写完了去重、成批地问；重画、只换变了的块以后还在、不闪；页面不在这台电脑上的一次都不问。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRes } from './support.js';
import { withPage, settle, FakeElement, FakeObserver } from './page.js';
import { looksLikePath, pathWords } from '../src/model/path-words.js';
import { PathLinks } from '../src/ui/path-links.js';
import { richHooks } from '../src/ui/rich.js';
import { renderMarkdown } from '../src/markdown/render.js';
import { useOpener } from '../src/core/host.js';

loadRes();

const WHERE = { session: 's1', home: '/home/me', cwd: '/w', platform: 'linux' };

test('像不像路径只看写法：带 / 或 \\、名字.后缀；一个词、版本号、网址不算', () => {
  for (const yes of ['src/main.rs', '~/a.txt', '/etc/hosts', 'Cargo.toml', './run.sh', 'C:\\Users\\a\\notes.md', '图/一.png', 'a.b.tar.gz', 'x.7z']) assert.ok(looksLikePath(yes), yes);
  for (const no of ['', 'hello', '1.2', '3.14', 'https://a.invalid/x', '/', '...', '.', '.gitignore', '名字.后缀']) assert.ok(!looksLikePath(no), no);
});

test('一段字里的几截：括号、引号、中文标点断开，末尾的句读不算；行号算在能点的里面、问的时候去掉', () => {
  const at = (/** @type {string} */ text, where = WHERE) => pathWords(text, where).map((w) => [text.slice(w.start, w.end), ...w.paths]);
  assert.deepEqual(at('改好了（src/a.rs），另见 ./b.rs:12:3。还有 Cargo.toml:7、~/n.md, 和 "/etc/hosts".'),
    [['src/a.rs', '/w/src/a.rs'], ['./b.rs:12:3', '/w/b.rs'], ['Cargo.toml:7', '/w/Cargo.toml'], ['~/n.md', '/home/me/n.md'], ['/etc/hosts', '/etc/hosts']]);
  assert.deepEqual(at('src/a.rs#L12 a.rs:3-9'), [['src/a.rs#L12', '/w/src/a.rs#L12', '/w/src/a.rs'], ['a.rs:3-9', '/w/a.rs']]);
  assert.deepEqual(at('https://x.com/a.rs mailto:a@b.c std::fs/x 1.2 完成'), []);
  assert.deepEqual(at('src/a.rs', { ...WHERE, cwd: null }), [], '不知道工作目录的相对路径不问');
  const win = { ...WHERE, home: 'C:\\Users\\me', cwd: 'C:\\w', platform: 'windows' };
  assert.deepEqual(at('见 C:\\w\\a.md:3 和 src/b.rs、\\\\server\\share\\c.md', win), [['C:\\w\\a.md:3', 'C:\\w\\a.md'], ['src/b.rs', 'C:\\w\\src\\b.rs']]);
});

/** 一页：有哪些文件；记下问过几次、每次问了什么 @param {string[]} there @param {{local?: boolean}} [opts] */
function page(there, { local = true } = {}) {
  /** @type {string[][]} */
  const asked = [];
  /** @type {any[]} */
  const opened = [];
  let hold = /** @type {Promise<void>|null} */ (null);
  const files = { local: () => local, kinds: async (/** @type {string[]} */ paths) => { asked.push(paths); await hold; return paths.map((p) => (there.includes(p) ? (p.includes('.') ? 'file' : 'dir') : null)); } };
  useOpener(/** @type {any} */ ({ open: (/** @type {string} */ p) => opened.push(p) }));
  const paths = new PathLinks(files);
  let hooks = richHooks(/** @type {any} */ (WHERE), () => {}, { paths });
  return {
    asked, opened, paths,
    /** 之后问的等 `go` 了才答 */
    hold: () => { let go = () => {}; hold = new Promise((r) => { go = () => r(); }); return go; },
    /** 整页重画：扩展点重造（换会话回来、挂的包变了） */
    renew: (where = WHERE) => { hooks = richHooks(/** @type {any} */ (where), () => {}, { paths }); },
    /** 画一条回答（照 `chat.js`：每次一个新的节点）；`into` 是画进原来那个 @param {string} text @param {{scope?: string, streaming?: boolean, into?: any, answer?: boolean}} [o] */
    draw: (text, { scope = '1:0', streaming = false, into = null, answer = true } = {}) => {
      const el = into ?? new FakeElement('div');
      renderMarkdown(el, text, { streaming, hooks: hooks(scope, answer) });
      return el;
    },
  };
}
/** 包好的几截 @param {any} el */
const refs = (el) => el.querySelectorAll('span.path-ref').map((/** @type {any} */ n) => [n.textContent, n.title]);

test('她在写的时候一次都不问；写完了、滚近了才问，去重、一次问完；不在的不能点', () => withPage(async () => {
  const p = page(['/w/src/a.rs', '/w/docs']);
  const text = '改了 src/a.rs 和 `src/a.rs:12`，见 docs/ 与 gone/x.rs。\n\n- src/a.rs\n\n```\ncat src/a.rs\n```';
  for (let i = 4; i <= text.length; i += 3) FakeObserver.see(p.draw(text.slice(0, i), { streaming: true }));
  await settle();
  assert.deepEqual(p.asked, [], '在写的时候没问');
  const el = p.draw(text);
  await settle();
  assert.deepEqual(p.asked, [], '还没滚近');
  FakeObserver.see(el);
  await settle();
  assert.deepEqual(p.asked, [['/w/src/a.rs', '/w/docs', '/w/gone/x.rs']]);
  assert.deepEqual(refs(el), [['src/a.rs', '/w/src/a.rs'], ['src/a.rs:12', '/w/src/a.rs'], ['docs/', '/w/docs'], ['src/a.rs', '/w/src/a.rs']], '代码块里的不包');
  assert.equal(el.querySelector('p').textContent, '改了 src/a.rs 和 src/a.rs:12，见 docs/ 与 gone/x.rs。', '字一个不变');
  el.querySelector('code span.path-ref').click();
  el.querySelector('span.path-ref').fire('keydown', { key: 'Enter' });
  assert.deepEqual(p.opened, ['/w/src/a.rs', '/w/src/a.rs']);
}));

test('问过的记着：重画、整页重画的当场就能点（没有不能点的那一下），不再问；换了一条回答、重做的那一轮另问', () => withPage(async () => {
  const p = page(['/w/a.md']);
  FakeObserver.see(p.draw('见 a.md'));
  await settle();
  assert.equal(p.asked.length, 1);
  // 重画：画完那一刻已经包好了，不等滚近、不等回答
  const again = p.draw('见 a.md');
  assert.deepEqual(refs(again), [['a.md', '/w/a.md']]);
  p.renew();
  const back = p.draw('见 a.md');
  assert.deepEqual(refs(back), [['a.md', '/w/a.md']]);
  FakeObserver.see(again, back);
  await settle();
  assert.equal(p.asked.length, 1);
  FakeObserver.see(p.draw('见 a.md', { scope: '2:0' }));
  await settle();
  assert.equal(p.asked.length, 2, '另一条回答另问：这中间文件可能变了');
  // 重做：同一轮又在写了，写的时候照字、写完再问
  assert.deepEqual(refs(p.draw('见 a.md', { streaming: true })), []);
  FakeObserver.see(p.draw('见 a.md 和 b.md'));
  await settle();
  assert.deepEqual(p.asked.slice(2), [['/w/a.md', '/w/b.md']]);
}));

test('画进原来那个（只换变了的块）：没变的块连节点都不换，能点的还在；问的时候重画过的，问到了包在新的那一份上', () => withPage(async () => {
  const p = page(['/w/a.md', '/w/b.md']);
  const el = p.draw('见 a.md\n\n第二段');
  FakeObserver.see(el);
  await settle();
  const first = el.childNodes[0];
  const ref = el.querySelector('span.path-ref');
  p.draw('见 a.md\n\n第二段又接上 b.md', { into: el });
  assert.equal(el.childNodes[0], first);
  assert.equal(el.querySelector('span.path-ref'), ref, '人正选着、键盘正停着的那一个还是它');
  const go = p.hold();
  FakeObserver.see(el);
  const next = p.draw('见 a.md\n\n第二段又接上 b.md');
  assert.deepEqual(refs(next), [['a.md', '/w/a.md']]);
  go();
  await settle();
  assert.deepEqual(refs(next), [['a.md', '/w/a.md'], ['b.md', '/w/b.md']]);
  assert.deepEqual(p.asked, [['/w/a.md'], ['/w/b.md']]);
}));

test('收着的折叠块：标题里的问，里面的点开了再问；链接、公式、图里的不包', () => withPage(async () => {
  const p = page(['/w/s.md', '/w/in.md', '/w/t/x.md', '/w/q.md']);
  const el = p.draw('<details><summary>s.md</summary>\n\n里面 in.md\n\n</details>\n\n| 文件 |\n|---|\n| t/x.md |\n\n> **q.md** [q.md](https://x.com/q.md) $q.md$');
  FakeObserver.see(el);
  await settle();
  assert.deepEqual(p.asked, [['/w/s.md', '/w/t/x.md', '/w/q.md']]);
  assert.deepEqual(refs(el).map((/** @type {any} */ r) => r[0]), ['s.md', 't/x.md', 'q.md']);
  const click = el.querySelector('summary span.path-ref').click();
  assert.ok(click.defaultPrevented && click.stopped, '点标题里的路径不收放折叠块');
  const details = el.querySelector('details');
  details.open = true;
  details.fire('toggle');
  await settle();
  assert.deepEqual(p.asked[1], ['/w/in.md']);
  assert.deepEqual(refs(el).map((/** @type {any} */ r) => r[0]), ['s.md', 'in.md', 't/x.md', 'q.md']);
}));

test('同一轮的两段回答（中间插了一句话，范围一样）同时在问：两份都包上，不问两次', () => withPage(async () => {
  const p = page(['/w/a.md']);
  const go = p.hold();
  const [one, two] = [p.draw('见 a.md'), p.draw('再看 a.md')];
  FakeObserver.see(one, two);
  go();
  await settle();
  assert.deepEqual([refs(one).length, refs(two).length, p.asked.length], [1, 1, 1]);
}));

test('页面不在这台电脑上的一次都不问、都照字；不是她的回答（回报、预览的文档）也不问', () => withPage(async () => {
  const far = page(['/w/a.md'], { local: false });
  const el = far.draw('见 a.md');
  FakeObserver.see(el);
  await settle();
  assert.deepEqual([far.asked, refs(el)], [[], []]);
  const p = page(['/w/a.md']);
  FakeObserver.see(p.draw('见 a.md', { answer: false }));
  await settle();
  assert.deepEqual(p.asked, []);
}));

test('长会话：三百条回答、每条十个路径，一屏只看得到两条的只问两次；一条里几百个路径也只交一批给宿主', () => withPage(async () => {
  const p = page([]);
  const text = (/** @type {number} */ n) => Array.from({ length: 10 }, (_, i) => `- src/m${n}/f${i}.rs`).join('\n');
  const all = Array.from({ length: 300 }, (_, n) => p.draw(text(n), { scope: `${n}:0` }));
  FakeObserver.see(all[298], all[299]);
  await settle();
  assert.deepEqual(p.asked.map((a) => a.length), [10, 10]);
  FakeObserver.see(p.draw(Array.from({ length: 500 }, (_, i) => `f${i % 400}.rs`).join(' '), { scope: '999:0' }));
  await settle();
  assert.deepEqual(p.asked.slice(2).map((a) => a.length), [400]);
}));

test('样子：平时和旁边的字一样，只有指针；悬停、键盘停在上面才有下划线；本机链接的指针不再是「复制」', () => {
  const css = readFileSync(new URL('../styles/markdown.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => [m[1].trim(), m[2].trim()]);
  assert.deepEqual(rules.filter(([sel]) => sel.includes('path-')), [
    ['.markdown-body a.path-link', 'cursor: pointer;'],
    ['.path-ref', 'cursor: pointer;'],
    ['.path-ref:hover, .path-ref:focus-visible', 'text-decoration: underline; text-underline-offset: 3px;'],
  ]);
});
