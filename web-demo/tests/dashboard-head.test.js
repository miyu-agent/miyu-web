// @ts-check
//! 右栏卡片头一行的按钮不挪（软件包 `dashboard` 的 `cards.js`，蓝图 `web.md`「仪表盘」第 4 条）：2026-12-07 网页验收，子代理卡右上角
//! 没悬停时是「全部停止」，悬停时「放大看」从右边挤进来、把它往左推，从别处直接移到右上角马上点（触屏直接点）点到的是全部停止，
//! 26 个子代理不用确认全停了。守住两件：「放大看」一直是这一行最后一个、交来的按钮都在它左边；样式表里悬停只改透明度、颜色、底色，
//! 不改宽、边距、显示与否。
//! 2026-12-23：英文、日文的标题长，右边栏拖到最窄时「放大看」被挤出卡片（英文「File changes」那张整个看不到）。守住谁先让：暗字、空档、
//! 标题，按钮和收起箭头一点不缩。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Cards } from '../packages/dashboard/cards.js';
import { useIcons } from '../src/lib/dom.js';

useIcons({ 'maximize-2': [], 'chevron-down': [], 'circle-stop': [] });

/** 够 `cards.js`、`lib/dom.js` 用的假节点：记着子节点、父节点、类名 */
class FakeNode {
  constructor(tag = 'div') {
    this.tag = tag;
    /** @type {FakeNode[]} */
    this.children = [];
    /** @type {FakeNode|null} */
    this.parentNode = null;
    this.attrs = new Map();
    this.style = { setProperty() {}, removeProperty() {} };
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

/** 挂一张卡：`render` 照子代理卡、后台任务卡的样子先 `link` 再换几回头一行 @param {(card: any) => void} render */
function mount(render) {
  const host = new FakeNode();
  const slots = { watch: () => () => {}, list: () => [{ id: 'agents', order: 1, render }], draw: (/** @type {any} */ e, /** @type {any} */ card) => e.render(card) };
  const cards = new Cards(/** @type {any} */ (host), slots, { cards: [], cards_off: [], card_rows: {}, card_rows_default: 8 }, () => /** @type {any} */ (null), () => {},
    { get: () => false, set() {} }, (/** @type {string} */ k) => k);
  cards.start();
  return host;
}

/** 卡片头一行（`.dash-head`）里一个个的类名 @param {FakeNode} host */
function headOf(host) {
  /** @param {FakeNode} n @returns {FakeNode|null} */
  const find = (n) => (n.className.split(' ').includes('dash-head') ? n : n.children.map(find).find(Boolean) ?? null);
  const head = /** @type {FakeNode} */ (find(host));
  return head.children.map((c) => c.className.split(' ')[0] || c.tag);
}

test('「放大看」一直是头一行最后一个：先 link 后 head、换几回头一行，交来的「全部停止」都在它左边紧挨着', () => withPage(() => {
  /** @type {any} */
  let card = null;
  const host = mount((c) => {
    card = c;
    c.title('子代理');
    c.link(() => {});
  });
  const stop = () => new FakeNode('button');
  const stopBtn = () => Object.assign(stop(), { className: 'dash-icon-btn dash-stop-all' });
  assert.equal(headOf(host).at(-1), 'icon-button', '只 link 了：放大看在最后');
  card.head(Object.assign(new FakeNode('span'), { className: 'dash-count' }), card.gap(), stopBtn());
  const a = headOf(host);
  assert.deepEqual(a.slice(-3), ['dash-gap', 'dash-icon-btn', 'icon-button'], '全部停止在放大看左边');
  // 都停完了：全部停止没了，放大看照样在最后
  card.head(Object.assign(new FakeNode('span'), { className: 'dash-count' }), null, null);
  assert.equal(headOf(host).at(-1), 'icon-button');
  // 又有在跑的：回来还是同一格
  card.head(null, card.gap(), stopBtn());
  assert.deepEqual(headOf(host).slice(-2), ['dash-icon-btn', 'icon-button']);
}));

const css = readFileSync(fileURLToPath(new URL('../packages/dashboard/style.css', import.meta.url)), 'utf8');
/** 样式表里一条条规矩：`[选择器, 声明]` */
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
/** 改位置、大小的属性 */
const GEOMETRY = /(^|[\s;])(width|min-width|max-width|margin[\w-]*|padding[\w-]*|display|flex[\w-]*|order|position|left|right|inset)\s*:/;

test('悬停（这一行、按钮自己）只改透明度、颜色、底色：卡片头里谁的宽、边距、显示与否都不跟着悬停变', () => {
  const hovering = rules.filter(([sel]) => /\.dash-head:hover|\.dash-zoom:hover|\.dash-icon-btn:hover|\.dash-stop-all[^,{]*:hover/.test(sel));
  assert.ok(hovering.length >= 2, '找得到悬停的规矩');
  for (const [sel, body] of hovering) assert.doesNotMatch(body, GEOMETRY, `${sel} 改了位置、大小`);
  // 原来有悬停的屏幕上「放大看」没露时 width: 0，悬停才长出来：不许再有
  assert.doesNotMatch(css, /\.dash-zoom\s*\{[^}]*width:\s*0/);
});

test('收着的卡「放大看」藏起来也占着那一格（不用 display: none）；没悬停时淡着、看得见', () => {
  const folded = rules.find(([sel]) => sel === '.dash-card.is-folded .dash-zoom');
  assert.ok(folded);
  assert.match(folded[1], /visibility:\s*hidden/);
  assert.doesNotMatch(folded[1], /display/);
  const zoom = rules.find(([sel]) => sel === '.dash-zoom');
  assert.ok(zoom);
  const op = Number(/opacity:\s*([\d.]+)/.exec(zoom[1])?.[1]);
  assert.ok(op > 0 && op < 1, '淡着、不是看不见');
});

/** 头一行里一样东西的规矩：选择器正好是它的几条连起来（后写的盖前写的） @param {string} sel */
const of = (sel) => rules.filter(([s]) => s.split(',').some((x) => x.trim() === sel)).map(([, body]) => body).join(';');
/** 一样东西能缩多少（`flex-shrink`，或者 `flex` 的第二个数，`none` 是 0） @param {string} sel */
const shrink = (sel) => {
  const [, prop, v] = [...of(sel).matchAll(/(?:^|[;\s])(flex|flex-shrink):\s*([^;]+)/g)].at(-1) ?? [];
  return prop === 'flex-shrink' ? Number(v) : v === 'none' ? 0 : Number(v?.trim().split(/\s+/)[1] ?? NaN);
};

test('头一行放不下时先让暗字，再让空档，再截标题；按钮、收起箭头、加减行数、图标一点不缩（2026-12-23，窄栏里英文标题把「放大看」挤出卡片）', () => {
  for (const sel of ['.dash-icon-btn', '.dash-zoom', '.dash-chevron', '.dash-face', '.dash-head > .dash-lines']) assert.equal(shrink(sel), 0, `${sel} 不缩`);
  const [dim, source, gap, title] = ['.dash-head > .dash-count', '.dash-head > .dash-source', '.dash-head > .dash-gap', '.dash-title'].map(shrink);
  assert.equal(title, 1, '标题能缩');
  // 浏览器照比例一起缩，差得够大才是「先让完再轮到下一个」：标题多缩一丁点也会截出「…」（不到 1/128px 的舍成 0）
  assert.ok(gap >= 1e5 * title, '空档让完才轮到标题');
  assert.ok(dim >= 1e5 * gap && source === dim, '暗字让完才轮到空档');
  assert.match(of('.dash-title'), /min-width:\s*0;.*overflow:\s*clip;.*text-overflow:\s*ellipsis/);
  // 空档垫多宽就用负边距还回去多少：放得下时谁的位置都不变
  assert.match(of('.dash-head > .dash-gap'), /flex:\s*1 1e6 var\(--give\);.*margin-left:\s*calc\(-1 \* var\(--give\)\)/);
  // 搜索框从 0 长到占满剩下的，不和标题抢
  assert.match(of('.dash-search'), /flex:\s*1 1 0;/);
});
