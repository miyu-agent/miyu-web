// @ts-check
//! 复现浮层刷新签名缺陷：`ring.used` 变化而 `parts` 文案未变时，已打开的 `ContextPop` 仍应收到新的签名并触发重新拉取；
//! 且 `toggle` 与 `refresh` 使用同一口径的签名（不含 `room` 宽度），避免打开后首次重排误触发重复拉取。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';

loadRes();

class FakeNode {
  constructor(tag = '', text = '') {
    this.tag = tag;
    this.text = text;
    /** @type {FakeNode[]} */
    this.children = [];
    this.attrs = new Map();
    this.hidden = false;
    this.title = '';
    this.type = '';
    this.clientWidth = 800;
    this.scrollWidth = 100;
    this.offsetWidth = 120;
    /** @type {(() => void)|null} */
    this.onclick = null;
    /** @type {Map<string, Function[]>} */
    this.listeners = new Map();
    this.style = { setProperty() {} };
    this.dataset = {};
    /** @type {Set<string>} */
    this.classes = new Set();
    const classes = this.classes;
    this.classList = {
      add: (/** @type {string} */ c) => classes.add(c),
      remove: (/** @type {string} */ c) => classes.delete(c),
      contains: (/** @type {string} */ c) => classes.has(c),
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)),
      [Symbol.iterator]: () => classes[Symbol.iterator](),
    };
  }
  set className(v) { for (const c of String(v).split(' ').filter(Boolean)) this.classes.add(c); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) {
    this.attrs.set(k, v);
    if (k === 'hidden') this.hidden = true;
    if (k === 'title') this.title = v;
    if (k === 'class') this.className = v;
  }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  click() {
    this.onclick?.();
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
  /** @param {FakeNode[]} kids */
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids.filter(Boolean); }
}

class FakeButton extends FakeNode {
  constructor() { super('button'); }
}

Object.assign(globalThis, {
  Node: FakeNode,
  HTMLElement: FakeNode,
  HTMLButtonElement: FakeButton,
  getComputedStyle: () => ({ paddingLeft: '0', paddingRight: '0', marginLeft: '0', marginRight: '0' }),
  document: {
    createElement: (/** @type {string} */ tag) => (tag === 'button' ? new FakeButton() : new FakeNode(tag)),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeNode(tag),
    createTextNode: (/** @type {string} */ s) => new FakeNode('#text', s),
  },
});

const { Composer } = await import('../src/ui/composer.js');

test('ring.used 变化但 parts 文案不变时，contextPop.refresh 应收到变化后的签名并触发重拉', () => {
  /** @type {string[]} */
  const toggled = [];
  /** @type {Array<{el: any, text: string}|null>} */
  const refreshed = [];

  const fake = {
    footer: new FakeNode('div'),
    left: new FakeNode('div'),
    middle: new FakeNode('div'),
    status: new FakeNode('div'),
    right: new FakeNode('div'),
    rightSig: '',
    compact: null,
    parts: [{ text: '82.5M(C90%)', weight: 1 }, { text: '$0.00', weight: 2 }],
    ring: { used: 111_400, window: 1_048_576, ratio: 0.106, stuck: null },
    contextPop: {
      toggle: (/** @type {any} */ _el, /** @type {string} */ sig) => toggled.push(sig),
      refresh: (/** @type {any} */ cell) => refreshed.push(cell),
    },
  };
  fake.middle.offsetWidth = 0;
  fake.status.offsetWidth = 0;

  Composer.prototype.drawRight.call(/** @type {any} */ (fake));
  const btn = fake.right.children.find((n) => n instanceof FakeButton);
  assert.ok(btn, '应渲染用量按钮');
  btn.click();

  assert.equal(toggled.length, 1);
  assert.equal(refreshed.length, 1);
  assert.equal(
    toggled[0],
    refreshed[0]?.text,
    'toggle 与 refresh 传给 ContextPop 的签名必须一致（不含容器宽度 room）',
  );

  // 仅 ring.used 发生变化，parts 文案保持完全一致
  fake.ring = { used: 764_100, window: 1_048_576, ratio: 0.729, stuck: null };
  Composer.prototype.drawRight.call(/** @type {any} */ (fake));

  assert.equal(refreshed.length, 2);
  assert.notEqual(
    refreshed[1]?.text,
    refreshed[0]?.text,
    'ring.used 变化时 refresh 签名必须变化，否则已打开的浮层不会刷新',
  );
});
