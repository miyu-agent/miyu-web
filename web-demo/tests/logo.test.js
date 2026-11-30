// @ts-check
//! 供应商的图标（`src/lib/logo.js`，蓝图 `web.md`「供应商的图标」）：核心给不给、画成哪一种。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasLogos, logoPlan, svgUrl, logoEl, usePackageLogos } from '../src/lib/logo.js';

const SVG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>';

test('核心给不给图标：有一项带 logo 这一格（哪怕是 null）就是给；老核心没有这一格', () => {
  assert.equal(hasLogos([{ id: 'a' }, { id: 'b', logo: null }]), true);
  assert.equal(hasLogos([{ id: 'a' }]), false);
  assert.equal(hasLogos(null), false);
});

test('画成哪一种：单色照字色、彩色照原样，没有图的写名称的第一个字（大写）', () => {
  assert.deepEqual(logoPlan({ svg: SVG, tint: true }, 'DeepSeek'), { kind: 'tint', url: svgUrl(SVG) });
  assert.equal(logoPlan({ svg: SVG, tint: false }, 'DeepSeek').kind, 'color');
  assert.deepEqual(logoPlan(null, 'openrouter'), { kind: 'initial', text: 'O' });
  assert.deepEqual(logoPlan({ svg: '', tint: true }, '  智谱 GLM'), { kind: 'initial', text: '智' });
  assert.deepEqual(logoPlan(undefined, ''), { kind: 'initial', text: '' });
});

test('data 地址里的引号、尖括号都转义（放进 url("…") 不会断）', () => {
  const url = svgUrl(SVG);
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.ok(!/["<>]/.test(url));
});

/** 够 `h` 用的假节点：记下标签、类、属性、子节点，`replaceWith` 记下换成了谁 */
class FakeNode {
  constructor(/** @type {string} */ tag) {
    this.tag = tag;
    this.className = '';
    this.attrs = new Map();
    /** @type {any[]} */
    this.children = [];
    /** @type {any} */
    this.replacedBy = null;
    this.style = { setProperty() {} };
    this.dataset = {};
  }
  get classList() {
    const self = this;
    return {
      add: (/** @type {string} */ c) => { self.className = [...self.className.split(' ').filter(Boolean), c].join(' '); },
      [Symbol.iterator]: () => self.className.split(' ').filter(Boolean)[Symbol.iterator](),
    };
  }
  setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs.set(k, v); }
  addEventListener() {}
  append(/** @type {any[]} */ ...kids) { this.children.push(...kids); }
  replaceWith(/** @type {any} */ next) { this.replacedBy = next; }
}

/** 装上假的页面跑一段 @param {() => Promise<void>} body */
async function withPage(body) {
  const fakes = { Node: FakeNode, document: { createElement: (/** @type {string} */ t) => new FakeNode(t), createTextNode: (/** @type {string} */ text) => Object.assign(new FakeNode('#text'), { text }) } };
  const keep = Object.fromEntries(Object.keys(fakes).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(fakes)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  try {
    await body();
  } finally {
    usePackageLogos(null);
    for (const [k, d] of Object.entries(keep)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[/** @type {any} */ (k)];
    }
  }
}

test('软件包带的供应商没有目录图标：先画第一个字，取到包自带的图标换成图（带上后加的类），之后当场画图；同一个包只取一次', () => withPage(async () => {
  /** @type {string[]} */
  const asked = [];
  usePackageLogos(async (id) => {
    asked.push(id);
    return id === 'antigravity' ? { package: id, logo: 'v1', media_type: 'image/png', data: 'AAAA' } : { package: id, logo: null, media_type: null, data: null };
  });
  const first = /** @type {any} */ (logoEl(null, 'Antigravity', 'antigravity'));
  first.classList.add('is-big');
  assert.match(first.className, /is-initial/);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(first.replacedBy?.tag, 'img');
  assert.equal(first.replacedBy.attrs.get('src'), 'data:image/png;base64,AAAA');
  assert.match(first.replacedBy.className, /is-package/);
  assert.match(first.replacedBy.className, /is-big/, '设置页大图标后加的类跟着换过去');
  const again = /** @type {any} */ (logoEl(null, 'Antigravity', 'antigravity'));
  assert.equal(again.tag, 'img', '取过的当场画图');
  assert.deepEqual(asked, ['antigravity']);
  // 包没带图标的照旧画第一个字，不换
  const plain = /** @type {any} */ (logoEl(null, 'Magpie', 'no-logo'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(plain.replacedBy, null);
  assert.match(plain.className, /is-initial/);
}));

test('目录里有图标的、不是包带的供应商不取包图标', () => withPage(async () => {
  /** @type {string[]} */
  const asked = [];
  usePackageLogos(async (id) => { asked.push(id); return null; });
  logoEl({ svg: SVG, tint: true }, 'DeepSeek', 'some-pkg');
  logoEl(null, 'magpie', null);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, []);
}));
