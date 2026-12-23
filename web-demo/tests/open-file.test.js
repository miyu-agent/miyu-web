// @ts-check
//! 打开、选中本机文件，复制路径（`lib/open-file.js`，蓝图 `web.md`「读本机文件」第 4 条）：做完提示哪一句、行号怎么去、请不了这台电脑的退回
//! 复制路径；Markdown 的本机链接点了打开、不带浏览器打不开的 `file://` 地址。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { withPage, settle, FakeElement } from './page.js';
import { fileOpener, lineless } from '../src/lib/open-file.js';
import { localPath } from '../src/model/paths.js';
import { useOpener } from '../src/core/host.js';
import { renderMarkdown } from '../src/markdown/render.js';
import { t } from '../src/util/res.js';

loadRes();

/** 假的这台电脑：`there` 里有的才在；记下请过什么、说了什么、复制了什么 @param {Record<string, any>} there @param {{local?: boolean, where?: any}} [opts] */
function desk(there, { local = true, where = { home: '/home/me', cwd: '/w' } } = {}) {
  const log = { asked: /** @type {any[]} */ ([]), said: /** @type {any[]} */ ([]), copied: /** @type {string[]} */ ([]) };
  const ask = (/** @type {string} */ how) => async (/** @type {string} */ path) => {
    log.asked.push([how, path]);
    return local ? there[path] ?? { missing: true } : null;
  };
  const o = fileOpener({ files: { local: () => local, open: ask('open'), reveal: ask('reveal') }, resolve: (p) => localPath(p, where),
    copy: (p) => { log.copied.push(p); }, say: (text, good) => { log.said.push([text, !!good]); }, t });
  return { o, log };
}

test('打开：开了不提示；会运行的没开、已选中的说一句；不在的说找不到；开不了的复制路径', async () => {
  const { o, log } = desk({ '/w/a.md': { ok: true }, '/w/run.sh': { revealed: true }, '/w/odd': null });
  await o.open('/w/a.md');
  assert.deepEqual([log.said, log.copied], [[], []]);
  await o.open('run.sh');
  assert.deepEqual(log.said, [['该文件可直接运行，已在文件夹中选中', true]]);
  await o.open('~/gone.md');
  assert.deepEqual(log.said[1], ['找不到这个文件：/home/me/gone.md', false]);
  assert.deepEqual(log.asked.map((a) => a[1]), ['/w/a.md', '/w/run.sh', '/home/me/gone.md']);
  assert.deepEqual(log.copied, []);
  await o.folder('/w/none');
  assert.deepEqual([log.asked.at(-1), log.said.at(-1)], [['reveal', '/w/none'], ['找不到这个文件夹：/w/none', false]]);
  const far = desk({}, { local: false });
  await far.o.open('a.md');
  await far.o.open('a.md#L3');
  assert.deepEqual([far.log.said, far.log.copied], [[], ['/w/a.md', '/w/a.md']]);
});

test('末尾的行号打开时去掉：先照原样，没有这个文件再去掉；文件名里真带 # 的照原样', async () => {
  assert.deepEqual(['a.rs:12', 'a.rs:12:3', 'a.rs:12-20', 'a.rs#L12', 'a.rs#12', 'a.rs#L3-L9', 'a.rs#安装', 'a.rs', 'v1:x', '笔记#1.md', 'b/目录#二/c'].map(lineless), [...Array(8).fill('a.rs'), 'v1:x', '笔记#1.md', 'b/目录#二/c']);
  const { o, log } = desk({ '/w/a.rs': { ok: true }, '/w/note#12': { ok: true } });
  await o.open('/w/a.rs#L12');
  await o.open('a.rs:12:3');
  await o.open('note#12');
  assert.deepEqual(log.asked.map((a) => a[1]), ['/w/a.rs#L12', '/w/a.rs', '/w/a.rs', '/w/note#12']);
  assert.deepEqual([log.said, log.copied], [[], []]);
  // Windows：`C:` 不当行号，`名字:3` 也不当有协议的
  const win = desk({ 'C:\\w\\a.rs': { ok: true } }, { where: { home: null, cwd: 'C:\\w', platform: 'windows' } });
  await win.o.open('a.rs:3');
  await win.o.open('C:/w/a.rs:3');
  assert.deepEqual(win.log.asked.map((a) => a[1]), ['C:\\w\\a.rs', 'C:\\w\\a.rs:3', 'C:\\w\\a.rs']);
});

test('点快了只请一次；一个文件的几个按钮：请不了这台电脑的只有复制路径', async () => {
  const { o, log } = desk({ '/w/a.md': { ok: true } });
  await Promise.all([o.open('/w/a.md'), o.open('/w/a.md')]);
  assert.equal(log.asked.length, 1);
  assert.deepEqual(o.actions('/w/a.md', { copy: true }).map((a) => [a.icon, a.label]), [['external-link', '打开文件'], ['folder-open', '打开所在文件夹'], ['copy', '复制路径']]);
  assert.deepEqual(o.actions('/w/a.md').map((a) => a.icon), ['external-link', 'folder-open']);
  o.actions('a.md', { copy: true })[1].run();
  await settle();
  assert.deepEqual(log.asked.at(-1), ['reveal', '/w/a.md']);
  const far = desk({}, { local: false });
  assert.deepEqual(far.o.actions('/w/a.md', { copy: true }).map((a) => a.icon), ['copy']);
  assert.deepEqual(far.o.actions('/w/a.md'), []);
});

test('Markdown 的本机链接：点、按 Enter 都打开；没有地址，中键、Ctrl+点跳不走；悬停写全路径；拖选了字的不算点', () => withPage(async () => {
  const { o, log } = desk({ '/w/图 1.md': { ok: true } });
  useOpener(o);
  const el = new FakeElement('div');
  renderMarkdown(/** @type {any} */ (el), '见 [报告](file:///w/%E5%9B%BE%201.md#L3)、[盘](file:///C:/a.md)');
  const [a, disk] = el.querySelectorAll('a.path-link');
  assert.deepEqual([a.hasAttribute('href'), a.title, a.getAttribute('role'), a.getAttribute('tabindex'), a.textContent], [false, '/w/图 1.md', 'link', '0', '报告']);
  assert.equal(disk.title, 'C:/a.md');
  assert.equal(a.click().defaultPrevented, true);
  await settle();
  assert.deepEqual(log.asked.map((x) => x[1]), ['/w/图 1.md#L3', '/w/图 1.md']);
  a.fire('keydown', { key: 'Enter' });
  a.fire('keydown', { key: ' ' });
  await settle();
  assert.equal(log.asked.length, 4);
  /** @type {any} */ (globalThis).getSelection = () => '报告';
  try { a.click(); } finally { delete /** @type {any} */ (globalThis).getSelection; }
  assert.equal(log.asked.length, 4);
  useOpener(/** @type {any} */ (null));
}));
