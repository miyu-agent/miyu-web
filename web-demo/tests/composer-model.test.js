// @ts-check
//! 模型放进框里（蓝图 `web.md`「输入框」的「模型按钮」，2026-12-07 主人：「空间这么大，完全可以放在输入框里面……模型有 logo，有模型名，
//! 设置了 effort 的话有 effort」）：按钮画什么（`ui/model-button.js`）、图标从哪来（`modelLogo`）、宽屏窄屏都在框里那一排。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { loadRes } from './support.js';
import { modelLogo, menuOf } from '../src/model/model-menu.js';

loadRes();

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

/** 够 `h`、`icon`、`logoEl` 用的假节点：类、属性、子节点、`hidden`、`title` */
class FakeNode {
  constructor(tag = '', text = '') {
    this.tag = tag;
    this.text = text;
    /** @type {FakeNode[]} */
    this.children = [];
    this.attrs = new Map();
    this.hidden = false;
    this.title = '';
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
  addEventListener() {}
  /** @param {FakeNode[]} kids */
  append(...kids) { this.children.push(...kids); }
  replaceChildren() { this.children = []; }
  /** 有这个类的子节点 @param {string} c */
  kid(c) { return this.children.find((k) => k.classes.has(c)) ?? null; }
}
Object.assign(globalThis, {
  Node: FakeNode,
  document: {
    createElement: (/** @type {string} */ tag) => new FakeNode(tag),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeNode(tag),
    createTextNode: (/** @type {string} */ s) => new FakeNode('#text', s),
  },
});

const { ModelButton } = await import('../src/ui/model-button.js');

const deepseek = { logo: { svg: SVG, tint: true }, brand: 'DeepSeek', pkg: null };

test('模型按钮：供应商图标、模型名、设了的思考强度（暗字）、一个向下的小箭头；悬停写完整的 供应商/模型', () => {
  const b = new ModelButton(() => {});
  assert.equal(b.el.hidden, true, '还没照模型画以前不露');
  b.draw({ model: 'DeepSeek V4 Flash', effort: '高', full: 'deepseek/deepseek-v4-flash', logo: deepseek });
  const el = /** @type {any} */ (b.el);
  assert.equal(el.hidden, false);
  assert.deepEqual(el.children.map((/** @type {FakeNode} */ k) => [...k.classes][0] ?? k.tag),
    ['prov-logo', 'composer-model-name', 'composer-model-effort', 'icon'], '图标、名字、档位、箭头，照这个先后');
  assert.equal(el.kid('composer-model-name').textContent, 'DeepSeek V4 Flash');
  assert.equal(el.kid('composer-model-effort').textContent, '高');
  assert.equal(el.kid('icon').attrs.get('data-icon'), 'chevron-down');
  assert.equal(el.title, 'deepseek/deepseek-v4-flash');
  assert.equal(el.kid('composer-model-prov'), null, '供应商不再写字：图标就是它');
});

test('模型按钮：没设思考强度（默认的）不写档位；没有图标的（池、老核心）不画图标位；还没有模型写「选择模型」', () => {
  const b = new ModelButton(() => {});
  b.draw({ model: 'DeepSeek V4 Flash', effort: null, logo: deepseek });
  const el = /** @type {any} */ (b.el);
  assert.equal(el.kid('composer-model-effort'), null, '默认的不写');
  assert.ok(el.kid('prov-logo'));
  b.draw({ model: '@日常池', effort: null, logo: null });
  assert.equal(el.kid('prov-logo'), null, '池没有图标');
  assert.equal(el.kid('composer-model-name').textContent, '@日常池');
  b.draw({ model: null });
  assert.equal(el.kid('composer-model-none').textContent, '选择模型');
  assert.equal(el.kid('icon').attrs.get('data-icon'), 'chevron-down', '没有模型也有箭头：点了开同一个菜单');
});

test('模型按钮的图标和菜单里那一行同一个来源：照供应商编号找；池、找不到的、老核心不给图标的不画', () => {
  const list = { providers: [{ id: 'ds', name: { value: 'DeepSeek' }, logo: { svg: SVG, tint: true }, models: [{ ref: 'ds/v4', model: 'v4', state: 'ok' }] },
    { id: 'ag', name: 'Antigravity', logo: null, package: 'antigravity', models: [] }] };
  const row = menuOf(list, 'ds/v4').models[0];
  assert.deepEqual(modelLogo({ model: 'v4', endpoint: 'ds' }, list), { logo: row.logo, brand: row.brand, pkg: null });
  assert.deepEqual(modelLogo({ model: 'x', endpoint: 'ag' }, list), { logo: null, brand: 'Antigravity', pkg: 'antigravity' }, '软件包带的供应商画包自带的图标');
  assert.equal(modelLogo({ model: '@normal', endpoint: null }, list), null);
  assert.equal(modelLogo({ model: 'v4', endpoint: 'gone' }, list), null);
  assert.equal(modelLogo({ model: 'v4', endpoint: 'ds' }, { providers: [{ id: 'ds', models: [] }] }), null, '老核心没有 logo 这一格');
  assert.equal(modelLogo({ model: 'v4', endpoint: 'ds' }, null), null);
});

test('模型按钮宽屏窄屏都在框里那一排：`+` 后面；不再照屏幕宽窄挪，框下面那一行只有级别', () => {
  const src = read('src/ui/composer.js');
  assert.match(src, /h\('div\.composer-left', this\.plus\.button, this\.model, /, '框里下面一排左边：+、模型');
  assert.match(src, /this\.left = h\('span\.footer-left', this\.levelButton\);/, '框下面那一行左边只有级别，没有「 · 」');
  assert.doesNotMatch(src, /placeModel|model-place|modelSep/);
  assert.equal(existsSync(new URL('../src/ui/model-place.js', import.meta.url)), false);
  // 菜单挂在框里，贴着按钮往上开
  assert.match(src, /this\.plus\.el, this\.modelMenu\.el\);/);
  const css = read('styles/composer.css');
  assert.doesNotMatch(css, /is-model-up|footer-model/);
  // 没有哪条媒体查询把框里的模型按钮藏起来
  for (const m of css.matchAll(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) assert.doesNotMatch(m[1], /\.composer-model[^{]*\{[^}]*display: none/, m[0].slice(0, 60));
  // 放不下只截名字：图标、档位、箭头不缩
  assert.match(css, /\.composer-model-name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/);
  assert.match(css, /\.composer-model-effort \{ flex: none;/);
});
