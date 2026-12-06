// @ts-check
//! 运行状态行在你用 `!` 跑命令时（软件包 pulse，蓝图 `web.md`「运行状态行」）：最近那句你说的话是还在跑的命令时，模型还没开始想，
//! 写「运行命令…」加用时，不挑「思考中」那些词；命令跑完、模型开始答照常挑词。用假的节点，只认 `h`、`unfold` 用到的几样。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shellRunning } from '../../packages/pulse/model.js';

class FakeNode {
  constructor(text = '') {
    /** @type {FakeNode[]} */
    this.children = [];
    this.text = text;
    /** @type {FakeNode|null} */
    this.parent = null;
    this.inert = false;
    const classes = new Set();
    this.classes = classes;
    this.classList = {
      add: (/** @type {string} */ c) => classes.add(c),
      toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)),
    };
    this.style = {};
  }
  set className(v) { for (const c of String(v).split(' ').filter(Boolean)) this.classes.add(c); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this.text = String(v); }
  /** @param {any[]} kids */
  append(...kids) {
    for (const k of kids) {
      const n = typeof k === 'string' ? new FakeNode(k) : k;
      n.parent = this;
      this.children.push(n);
    }
  }
  /** @param {FakeNode} n */
  replaceWith(n) {
    const p = this.parent;
    if (!p) return;
    n.parent = p;
    p.children[p.children.indexOf(this)] = n;
  }
  replaceChildren() { this.children = []; }
  setAttribute() {}
  addEventListener() {}
  /** 照类名找第一个 @param {string} cls @returns {FakeNode|null} */
  find(cls) {
    if (this.classes.has(cls)) return this;
    for (const c of this.children) { const got = c.find(cls); if (got) return got; }
    return null;
  }
}
Object.assign(globalThis, {
  Node: FakeNode,
  document: { createElement: () => new FakeNode(), createTextNode: (/** @type {string} */ s) => new FakeNode(s) },
});

const { PulseLine } = await import('../../packages/pulse/line.js');

const manifest = JSON.parse(readFileSync(new URL('../../packages/pulse/manifest.json', import.meta.url), 'utf8'));
const config = Object.fromEntries(Object.entries(manifest.settings).map(([k, s]) => [k, /** @type {any} */ (s).default]));
const words = { ...config.words, tiers: config.words.tiers.map((/** @type {any} */ t) => ({ ...t, words: t.words.zh })) };

test('最近那句你说的话是还在跑的 `!` 命令：算在跑命令；跑完了、说的是话、排着的那句不算', () => {
  const said = { id: 'm1', kind: 'user', text: '你好', turn: 1 };
  const running = { id: 'm2', kind: 'user', text: 'sleep 5', turn: 2, shell: { running: true } };
  assert.equal(shellRunning([said, running]), true);
  assert.equal(shellRunning([said, { ...running, shell: { exit: 0, text: '', duration_ms: 5000 } }]), false, '跑完了');
  assert.equal(shellRunning([running, { id: 'b1', kind: 'reply', text: '好' }, { ...said, id: 'm3' }]), false, '后面又说了话');
  assert.equal(shellRunning([running, { ...said, id: 'm4', queued: true }]), true, '排着的那句还没轮到，不算');
  assert.equal(shellRunning([said]), false);
  assert.equal(shellRunning([]), false);
});

test('跑命令时运行状态行写「运行命令…」加用时，不写「思考中」那些词；跑完、模型开始答照常挑词', () => {
  const line = new PulseLine({ ...config, words }, () => '');
  const start = Date.now() - 3200;
  line.set({ id: 's1:2', start, beat: 'b', retry: null, queued: [], shell: '运行命令…' });
  const row = /** @type {any} */ (line.el).find('pulse-row');
  assert.match(row.textContent, /^运行命令…3s$/);
  assert.ok(!words.tiers.flatMap((/** @type {any} */ t) => t.words).some((/** @type {string} */ w) => row.textContent.includes(w)));
  line.set({ id: 's1:2', start, beat: 'c', retry: null, queued: [], shell: null });
  const word = row.find('pulse-shine').children[0].textContent;
  assert.ok(words.tiers[0].words.includes(word), `命令跑完照常挑词：${word}`);
  assert.ok(!row.textContent.includes('运行命令'));
  line.set(null);
});

test('「运行命令…」三种语言都有', () => {
  assert.equal(manifest.text.zh.running_shell, '运行命令…');
  assert.equal(manifest.text.en.running_shell, 'Running command…');
  assert.equal(manifest.text.ja.running_shell, 'コマンド実行中…');
});
