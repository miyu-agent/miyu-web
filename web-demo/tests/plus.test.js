// @ts-check
//! 框里左下角的 `+`（蓝图 `web.md`「输入框」的「`+` 菜单」，2026-12-07 主人：「左下角的加号可以代表额外功能、选项」）：
//! 列什么（`model/plus.js`）、选了做什么、没项不露（`ui/plus-menu.js`），附件包挂的是「添加文件」不再是回形针按钮。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRes } from './support.js';
import { prefixed, ownItems, plusItems } from '../src/model/plus.js';

loadRes();

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

/** 假的输入框：`set` 换字（真的框照字开斜杠命令列表、露 `!` 的小标签），记下聚焦了几次 */
const fakeBox = (value = '') => {
  const box = { input: { value }, focused: 0, set: (/** @type {string} */ v) => { box.input.value = v; }, focus: () => { box.focused += 1; } };
  return box;
};

/** 附件包挂进 `composer.plus` 的那一项（照 `packages/attachments/index.js`） */
const attach = { id: 'attachments', order: 10, icon: 'paperclip', label: '添加文件', run: () => {}, owner: 'attachments' };

test('菜单的项：附件包挂了才有「添加文件」（排最前），框自己的「运行命令」「命令」接在后面', () => {
  const own = ownItems(fakeBox());
  assert.deepEqual(own.map((x) => x.label), ['运行命令', '命令']);
  assert.deepEqual(plusItems([attach], own, false).map((x) => x.label), ['添加文件', '运行命令', '命令']);
  assert.deepEqual(plusItems([], own, false).map((x) => x.label), ['运行命令', '命令'], '没装附件包：没有「添加文件」');
  assert.deepEqual(plusItems([{ id: 'bad' }, { id: 'nolabel', run: () => {} }, { id: 'norun', label: 'x' }], own, false).map((x) => x.id), ['shell', 'commands'], '写法不对的不要');
});

test('框锁着（打不了字）：框自己那两项不列；只剩挂的，一项都没有就是空的（不露 `+`）', () => {
  const own = ownItems(fakeBox());
  assert.deepEqual(plusItems([attach], own, true).map((x) => x.label), ['添加文件']);
  assert.deepEqual(plusItems([], own, true), []);
});

test('选「运行命令」：框里填上 `!`、聚焦；选「命令」：填上 `/`（真的框照它开斜杠命令列表）', () => {
  const box = fakeBox();
  const [shell, commands] = ownItems(box);
  shell.run();
  assert.equal(box.input.value, '!');
  assert.equal(box.focused, 1);
  const box2 = fakeBox();
  ownItems(box2)[1].run();
  assert.equal(box2.input.value, '/');
  assert.equal(box2.focused, 1);
  // 框里已经有字：加在最前面，写好的字不丢；已经是它打头的不动
  const typed = fakeBox('ls -la');
  ownItems(typed)[0].run();
  assert.equal(typed.input.value, '!ls -la');
  assert.equal(prefixed('!ls', '!'), '!ls');
  assert.equal(prefixed('', '/'), '/');
  assert.equal(commands.icon, 'square-slash');
});

test('框自己的两项走的是框的 `set`（照打字的路子：`/` 开命令列表、`!` 露小标签）', () => {
  const src = read('src/ui/composer.js');
  assert.match(src, /const own = ownItems\(this\);/);
  // `set` 走 `changed`：命令列表照字开（`menu.update`），`!` 的小标签照字露（`syncShellTag`）
  const set = src.match(/\n {2}set\(text\) \{([^}]*)\}/)?.[1] ?? '';
  assert.match(set, /this\.changed\(\)/);
  const changed = src.match(/\n {2}changed\(\) \{([\s\S]*?)\n {2}\}/)?.[1] ?? '';
  assert.match(changed, /this\.menu\.update\(this\.input\.value\)/);
  assert.match(changed, /syncShellTag\(this\)/);
});

test('附件包挂进 `composer.plus` 的一项（图标、名字、run 开选文件），不再往 `composer.bar` 挂回形针按钮；三种语言都有「添加文件」', () => {
  const src = read('packages/attachments/index.js');
  assert.match(src, /ctx\.slots\.mount\('composer\.plus', \{ id: 'attachments', order: 10, icon: 'paperclip', label: t\('add_files'\), run: async \(\) => take\(await files\.pick\(\)\) \}\)/);
  assert.doesNotMatch(src, /composer\.bar|attach-button/);
  assert.doesNotMatch(read('packages/attachments/style.css'), /attach-tools|attach-button/);
  const text = JSON.parse(read('packages/attachments/manifest.json')).text;
  assert.deepEqual([text.zh.add_files, text.en.add_files, text.ja.add_files], ['添加文件', 'Add files', 'ファイルを追加']);
  // 整页声明了这个挂载位，照它推给框
  const app = read('src/ui/app.js');
  assert.match(app, /ctx\.slots\.declare\('composer\.plus', 'list'\);/);
  assert.match(app, /this\.composer\.setPlus\(ctx\.slots\.list\('composer\.plus'\)\)/);
});

test('三种语言的字：`+` 的提示「更多」、两项「运行命令」「命令」；用到的图标都在内核自带的图标表里', () => {
  const want = { zh: ['更多', '运行命令', '命令'], en: ['More', 'Run command', 'Commands'], ja: ['その他', 'コマンドを実行', 'コマンド'] };
  for (const [lang, words] of Object.entries(want)) {
    const p = JSON.parse(read(`resources/text/${lang}.json`)).plus;
    assert.deepEqual([p.tip, p.shell, p.commands], words, lang);
  }
  const icons = JSON.parse(read('resources/lucide.json')).icons;
  for (const name of ['plus', 'square-terminal', 'square-slash', 'paperclip', 'chevron-down', ...ownItems(fakeBox()).map((x) => x.icon)]) assert.ok(name in icons, name);
});

// ---- 画出来的菜单：假的页面 ----

class FakeNode {
  constructor(tag = '') {
    this.tag = tag;
    /** @type {any[]} */
    this.children = [];
    this.hidden = false;
    this.attrs = new Map();
    /** @type {Record<string, Function[]>} */
    this.listeners = {};
    this.style = {};
    this.dataset = {};
    const classes = new Set();
    this.classes = classes;
    this.classList = {
      add: (/** @type {string} */ c) => classes.add(c),
      remove: (/** @type {string} */ c) => classes.delete(c),
      contains: (/** @type {string} */ c) => classes.has(c),
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)),
    };
  }
  set className(v) { for (const c of String(v).split(' ').filter(Boolean)) this.classes.add(c); }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) {
    this.attrs.set(k, v);
    if (k === 'hidden') this.hidden = true;
  }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  /** @param {any[]} kids */
  append(...kids) { this.children.push(...kids); }
  replaceChildren() { this.children = []; }
  contains() { return false; }
  /** @param {string} type */
  fire(type) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this, preventDefault() {} }); }
}
/** 整页的键盘、按下：开着菜单时挂上的 */
const doc = { listeners: /** @type {Record<string, Function[]>} */ ({}) };
Object.assign(globalThis, {
  Node: FakeNode,
  document: {
    createElement: (/** @type {string} */ tag) => new FakeNode(tag),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeNode(tag),
    createTextNode: (/** @type {string} */ s) => Object.assign(new FakeNode('#text'), { text: s }),
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (doc.listeners[type] ??= []).push(fn); },
    removeEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { doc.listeners[type] = (doc.listeners[type] ?? []).filter((f) => f !== fn); },
  },
  matchMedia: () => ({ matches: false }),
});
const { PlusMenu } = await import('../src/ui/plus-menu.js');

/** 按一个键（整页最先接的那一层） @param {string} key */
const press = (key) => {
  const ev = { key, isComposing: false, prevented: false, preventDefault() { ev.prevented = true; }, stopPropagation() {} };
  for (const fn of [...(doc.listeners.keydown ?? [])]) fn(ev);
  return ev;
};

test('`+` 一项都没有时不露；有了才露；开着时没项了关上', () => {
  /** @type {any[]} */
  let list = [];
  const m = new PlusMenu(() => list);
  m.sync();
  assert.equal(m.button.hidden, true, '没有项：不露');
  list = ownItems(fakeBox());
  m.sync();
  assert.equal(m.button.hidden, false);
  m.open();
  assert.equal(m.isOpen, true);
  assert.equal(m.el.hidden, false);
  list = [];
  m.sync();
  assert.equal(m.isOpen, false, '开着时项没了：关上');
  assert.equal(m.button.hidden, true);
});

test('`+` 的菜单：键盘上下选、回车做（先关菜单）；Esc 关；点一项做那一项', () => {
  const box = fakeBox();
  let attached = 0;
  const list = plusItems([{ ...attach, run: () => { attached += 1; } }], ownItems(box), false);
  const m = new PlusMenu(() => list);
  m.sync();
  m.open();
  assert.deepEqual(m.rows.map((r) => r.el.classes.has('is-selected')), [true, false, false], '开的时候选中第一项');
  press('ArrowDown');
  assert.equal(m.at, 1);
  press('ArrowUp');
  press('ArrowUp');
  assert.equal(m.at, 2, '从头往上绕到最后一项');
  const ev = press('Enter');
  assert.ok(ev.prevented);
  assert.equal(m.isOpen, false, '做之前先关');
  assert.equal(box.input.value, '/', '最后一项是「命令」');
  assert.equal(doc.listeners.keydown?.length ?? 0, 0, '关了以后不再接整页的键');
  m.open();
  press('Escape');
  assert.equal(m.isOpen, false);
  assert.equal(box.input.value, '/', 'Esc 只关菜单');
  m.open();
  m.rows[0].el.fire('click');
  assert.equal(attached, 1, '点「添加文件」：照附件包挂的 run 做');
  assert.equal(m.isOpen, false);
});
