// @ts-check
//! 右侧边栏卡片多时整栏可滚、没报行数的卡与短卡/收起卡不被压扁（软件包 `dashboard` 的 `cards.js`、`style.css`，蓝图 `web.md`「仪表盘」第 4 条，issue #106）：
//! 1. `.dash-list` 放不下时上下滚（`overflow-y: auto`），不再 `overflow: hidden` 裁掉最下面的卡；
//! 2. 没叫 `card.size()` 的卡默认不缩（`flex-shrink` 照 `--dash-shrink` 兜底 `0`），不把没设 `--dash-floor` 的插件卡压成一条；
//! 3. `cards.js` 不写行内 `slot.style.flexShrink`，改写 `--dash-shrink`，让 `.is-short` 与 `.is-folded` 的 `flex-shrink: 0` 真正生效。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Cards } from '../packages/dashboard/cards.js';
import { useIcons } from '../src/lib/dom.js';

useIcons({ 'maximize-2': [], 'chevron-down': [] });

/** 够 `cards.js`、`lib/dom.js` 用的假节点：记着样式属性、类名与子节点 */
class FakeNode {
  constructor(tag = 'div') {
    this.tag = tag;
    /** @type {FakeNode[]} */
    this.children = [];
    /** @type {FakeNode|null} */
    this.parentNode = null;
    this.attrs = new Map();
    /** @type {Map<string, string>} */
    this.props = new Map();
    this.style = {
      flexShrink: '',
      setProperty: (/** @type {string} */ k, /** @type {string} */ v) => { this.props.set(k, v); },
      removeProperty: (/** @type {string} */ k) => { this.props.delete(k); },
    };
    this.dataset = {};
    this.className = '';
    this.textContent = '';
    const cls = () => new Set(this.className.split(' ').filter(Boolean));
    const put = (/** @type {Set<string>} */ s) => { this.className = [...s].join(' '); };
    this.classList = {
      add: (/** @type {string[]} */ ...c) => { const s = cls(); c.forEach((x) => s.add(x)); put(s); },
      remove: (/** @type {string[]} */ ...c) => { const s = cls(); c.forEach((x) => s.delete(x)); put(s); },
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { const s = cls(); if (on ?? !s.has(c)) s.add(c); else s.delete(c); put(s); },
      contains: (/** @type {string} */ c) => cls().has(c),
    };
  }
  get firstChild() { return this.children[0] ?? null; }
  get nextSibling() { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) + 1] ?? null : null; }
  setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs.set(k, v); }
  addEventListener() {}
  /** @param {FakeNode[]} kids */
  append(...kids) { for (const k of kids) { k.parentNode?.children.splice(k.parentNode.children.indexOf(k), 1); k.parentNode = this; this.children.push(k); } }
  /** @param {FakeNode[]} kids */
  replaceChildren(...kids) { for (const k of this.children) k.parentNode = null; this.children = []; this.append(...kids); }
  /** @param {FakeNode} k @param {FakeNode|null} ref */
  insertBefore(k, ref) {
    k.parentNode?.children.splice(k.parentNode.children.indexOf(k), 1);
    k.parentNode = this;
    const at = ref ? this.children.indexOf(ref) : -1;
    if (at < 0) this.children.push(k); else this.children.splice(at, 0, k);
  }
  /** @param {FakeNode} k */
  after(k) { const p = /** @type {FakeNode} */ (this.parentNode); k.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, k); }
  remove() { this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; }
}

/** 装上假的页面跑一段 @param {() => void} body */
function withPage(body) {
  /** @type {Record<string, any>} */
  const fakes = {
    Node: FakeNode,
    document: {
      createElement: (/** @type {string} */ tag) => new FakeNode(tag),
      createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeNode(tag),
      createTextNode: (/** @type {string} */ text) => Object.assign(new FakeNode('#text'), { textContent: text }),
    },
  };
  const keep = Object.fromEntries(Object.keys(fakes).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(fakes)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  try {
    body();
  } finally {
    for (const [k, d] of Object.entries(keep)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[/** @type {any} */ (k)];
    }
  }
}

/** 挂一组卡并交回每个 `.dash-slot` @param {any[]} entries @param {Set<string>} [folded] */
function mountAll(entries, folded = new Set()) {
  const host = new FakeNode();
  const slots = { watch: () => () => {}, list: () => entries, draw: (/** @type {any} */ e, /** @type {any} */ card) => e.render(card) };
  const cards = new Cards(/** @type {any} */ (host), slots, { cards: [], cards_off: [], card_rows: {}, card_rows_default: 10 }, () => /** @type {any} */ (null), () => {},
    { get: (/** @type {string} */ id) => folded.has(id), set() {} }, (/** @type {string} */ k) => k);
  cards.start();
  return new Map(host.children.map((s) => [s.dataset.card, s]));
}

test('没报行数的插件卡不设 --dash-shrink 也不写行内 flexShrink；报了行数的写 --dash-shrink 与 --dash-floor，短卡与收起卡不受行内 flexShrink 覆盖', () => withPage(() => {
  const byId = mountAll([
    { id: 'plugin/nosize', order: 100, render(/** @type {any} */ c) { c.title('偷表情包'); c.show(true); } },
    { id: 'tasks', order: 30, keep: 5, shrink: 1, render(/** @type {any} */ c) { c.title('后台任务'); c.size(10); c.show(true); } },
    { id: 'wx/short', order: 101, keep: 2, shrink: 5, render(/** @type {any} */ c) { c.title('短卡'); c.size(2); c.show(true); } },
    { id: 'wx/folded', order: 102, keep: 2, shrink: 5, render(/** @type {any} */ c) { c.title('收起卡'); c.fold(); c.size(5); c.show(true); } },
  ], new Set(['wx/folded']));

  const nosize = /** @type {FakeNode} */ (byId.get('plugin/nosize'));
  assert.equal(nosize.style.flexShrink, '', '不写行内 flexShrink');
  assert.equal(nosize.props.has('--dash-shrink'), false, '没调 size() 不写 --dash-shrink，默认不缩');
  assert.equal(nosize.props.has('--dash-floor'), false);

  const tasks = /** @type {FakeNode} */ (byId.get('tasks'));
  assert.equal(tasks.style.flexShrink, '', '不写行内 flexShrink，改用 CSS 变量');
  assert.equal(tasks.props.get('--dash-shrink'), '1');
  assert.equal(tasks.props.get('--dash-floor'), '204px');
  assert.equal(tasks.classList.contains('is-short'), false);

  const short = /** @type {FakeNode} */ (byId.get('wx/short'));
  assert.equal(short.style.flexShrink, '', '短卡没有行内 flexShrink 盖住 .is-short');
  assert.equal(short.classList.contains('is-short'), true);

  const folded = /** @type {FakeNode} */ (byId.get('wx/folded'));
  assert.equal(folded.style.flexShrink, '', '收起卡没有行内 flexShrink 盖住 .is-folded');
  assert.equal(folded.classList.contains('is-folded'), true);
}));

const css = readFileSync(fileURLToPath(new URL('../packages/dashboard/style.css', import.meta.url)), 'utf8');
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);

test('右栏卡片列表放不下时整栏上下滚；没报行数的卡默认不缩，短卡与收起卡保持不缩', () => {
  const list = rules.find(([sel]) => sel === '.dash-list');
  assert.ok(list, '找得到 .dash-list');
  assert.match(list[1], /overflow-y:\s*auto/, '.dash-list 允许纵向滚动');
  assert.match(list[1], /overflow-x:\s*hidden/, '.dash-list 横向不滚');
  assert.match(list[1], /overscroll-behavior:\s*contain/, '滚到底不把外层带着滚');

  const slot = rules.find(([sel]) => sel === '.dash-slot');
  assert.ok(slot);
  assert.match(slot[1], /flex:\s*0\s+0\s+auto/, '默认不缩');

  const on = rules.find(([sel]) => sel === '.dash-slot.is-on');
  assert.ok(on);
  assert.match(on[1], /flex-shrink:\s*var\(--dash-shrink,\s*0\)/, '没写 --dash-shrink 的卡不缩');
  assert.match(on[1], /min-height:\s*var\(--dash-floor,\s*0px\)/);

  const short = rules.find(([sel]) => sel === '.dash-slot.is-on.is-short');
  assert.ok(short);
  assert.match(short[1], /flex-shrink:\s*0/);
  assert.match(short[1], /min-height:\s*0/);

  const folded = rules.find(([sel]) => sel === '.dash-slot.is-on.is-folded');
  assert.ok(folded);
  assert.match(folded[1], /flex-shrink:\s*0/);
  assert.match(folded[1], /min-height:\s*0/);

  assert.equal(rules.some(([sel]) => sel === '.dash-slot:has(.dash-tasks)'), false, '不再用 :has(.dash-tasks) 硬盖 flex-shrink');
});
