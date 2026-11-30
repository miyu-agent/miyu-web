// @ts-check
//! 放在侧边栏的界面块挂成右侧边栏的卡（软件包 `widgets` 的 `cards.js`，蓝图 `web.md`「界面块」第 1 条、「仪表盘」第 4 条「扩展的卡」；
//! 2026-11-30 主人定「面板」那一页拿掉）：一块一张，编号 `<包>/<块>`、排在自带的四张后面；还没内容的整张不出；内容变了叫 `ping`，
//! 头一回出来不叫；块没了拿下来。挂载位、卡都是假的，只记下交来了什么。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sideCards } from '../../packages/widgets/cards.js';
import { useIcons } from '../../src/lib/dom.js';

useIcons({ 'cloud-sun': [], package: [] });

/** 够 `lib/dom.js` 的 `h`、`icon` 用的假节点 */
class FakeNode {
  constructor() {
    /** @type {any[]} */
    this.children = [];
    this.attrs = new Map();
    this.style = { setProperty() {}, removeProperty() {} };
    this.dataset = {};
    this.className = '';
    this.textContent = '';
    this.classList = { toggle() {}, add() {}, remove() {} };
  }
  setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs.set(k, v); }
  addEventListener() {}
  append(/** @type {any[]} */ ...kids) { this.children.push(...kids); }
  appendChild(/** @type {any} */ kid) { this.children.push(kid); return kid; }
  replaceChildren(/** @type {any[]} */ ...kids) { this.children = kids; }
}

/** 装上假的页面跑一段 @param {() => void} body */
function withPage(body) {
  /** @type {Record<string, any>} */
  const fakes = {
    Node: FakeNode,
    document: {
      createElement: () => new FakeNode(),
      createElementNS: () => new FakeNode(),
      createTextNode: (/** @type {string} */ text) => Object.assign(new FakeNode(), { textContent: text }),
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

/** 假的挂载位：挂上来当场叫 `render`，交一张记账的卡 */
function fakeSlots() {
  /** @type {Map<string, {entry: any, card: any, undone: boolean}>} */
  const mounted = new Map();
  const slots = {
    mount(/** @type {string} */ name, /** @type {any} */ entry) {
      assert.equal(name, 'side.cards');
      const card = {
        calls: /** @type {string[]} */ ([]),
        shown: false,
        pings: 0,
        icon(/** @type {string} */ n) { this.calls.push(`icon:${n}`); },
        head(/** @type {any[]} */ ...nodes) { this.calls.push(`head:${nodes.filter(Boolean).map((n) => n.children.map((c) => c.textContent).join('')).join('|')}`); },
        fold() { this.calls.push('fold'); },
        show(/** @type {boolean} */ on) { this.shown = on; },
        body() { this.calls.push('body'); },
        size(/** @type {number} */ n) { this.calls.push(`size:${n}`); },
        ping() { this.pings++; },
      };
      // 卡的 `title` 交来的字记在 `titled`
      const real = /** @type {any} */ ({ ...card, titled: '', title: (/** @type {string} */ t) => { real.titled = t; } });
      const m = { entry, card: real, undone: false };
      mounted.set(entry.id, m);
      entry.render(real);
      return () => { m.undone = true; mounted.delete(entry.id); };
    },
  };
  return { slots, mounted };
}

/** 一块 @param {string} id @param {any} [more] */
const block = (id, more = {}) => ({ package: 'wx', id, place: 'sidebar', scope: 'global', source: '天气预报', icon: 'cloud-sun', running: true, content: null, ...more });

const opts = { text: (/** @type {string} */ k) => (k === 'not_running' ? '未运行' : k), act: () => {} };

test('认不出的图标画通用的 package', () => withPage(() => {
  const { slots, mounted } = fakeSlots();
  sideCards(slots, opts).draw([block('odd', { icon: 'no-such-icon' })]);
  assert.equal(mounted.get('wx/odd')?.entry.icon, 'package');
}));

test('一块一张卡：编号 包/块、排在自带的后面；设置里的名字、图标、软件名跟着挂上；还没内容的整张不出', () => withPage(() => {
  const { slots, mounted } = fakeSlots();
  const cards = sideCards(slots, opts);
  cards.draw([block('today', { title: '今天' }), block('week')]);
  const today = mounted.get('wx/today');
  const week = mounted.get('wx/week');
  assert.ok(today && week);
  assert.ok(today.entry.order >= 100 && week.entry.order > today.entry.order, '排在自带的四张（20～50）后面，照核心给的先后');
  assert.deepEqual([today.entry.name, today.entry.source, today.entry.icon], ['今天', '天气预报', 'cloud-sun']);
  assert.equal(week.entry.name, '天气预报', '没写标题的照软件名');
  assert.equal(today.card.titled, '今天');
  assert.ok(today.card.calls.includes('head:· 天气预报'), '标题和软件名不一样的写暗字「· 软件名」');
  assert.ok(today.card.calls.includes('fold'), '能收起展开');
  assert.equal(today.card.shown, false, '还没内容的整张不出');
}));

test('内容来了出卡、照行数报高；头一回不叫 ping，之后内容变了叫；只换了别的不叫', () => withPage(() => {
  const { slots, mounted } = fakeSlots();
  const cards = sideCards(slots, opts);
  cards.draw([block('today')]);
  const first = [{ type: 'pairs', items: [{ label: '现在', value: '23°C' }, { label: '湿度', value: '40%' }] }, { type: 'buttons', items: [{ label: '刷新', action: { call: 'refresh' } }] }];
  cards.draw([block('today', { content: first })]);
  const card = mounted.get('wx/today')?.card;
  assert.equal(card.shown, true);
  assert.ok(card.calls.includes('size:3'), '两对加一排按钮是三行');
  assert.equal(card.pings, 0, '头一回出来不叫（那一下算自动打开）');
  cards.draw([block('today', { content: first, running: false })]);
  assert.equal(card.pings, 0, '程序停了、内容没变的不叫');
  assert.ok(card.calls.some((c) => c.startsWith('head:') && c.includes('未运行')), '没在跑的头一行写「未运行」');
  cards.draw([block('today', { content: [{ type: 'text', text: '小雨' }] })]);
  assert.equal(card.pings, 1, '内容变了叫一次');
}));

test('块没了拿下卡；全拿下来', () => withPage(() => {
  const { slots, mounted } = fakeSlots();
  const cards = sideCards(slots, opts);
  cards.draw([block('a'), block('b')]);
  cards.draw([block('b')]);
  assert.deepEqual([...mounted.keys()], ['wx/b']);
  cards.drop();
  assert.equal(mounted.size, 0);
}));
