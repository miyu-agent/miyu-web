// @ts-check
//! 图片卡片的大小（蓝图 `web.md`「图片」第 4 条）：表情包长边缩到 `layout.json` 的 `sticker`，小的不放大。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRes } from './support.js';
import { stickerCard, stickerSize } from '../src/ui/media.js';

loadRes();

/** 最小假 DOM：`stickerCard` 用到的建节点、属性、子节点、事件 */
class FakeNode {
  constructor(tag = '') {
    this.tag = tag;
    this.className = '';
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {FakeNode[]} */
    this.children = [];
    this.style = { removeProperty() {} };
  }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { this.attrs[k] = v; }
  /** @param {string} k */
  getAttribute(k) { return this.attrs[k] ?? null; }
  /** @param {any[]} kids */
  append(...kids) { this.children.push(...kids); }
  replaceChildren() { this.children = []; }
  addEventListener() {}
}

Object.assign(globalThis, {
  Node: FakeNode,
  document: {
    createElement: (/** @type {string} */ tag) => new FakeNode(tag),
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeNode(tag),
    createTextNode: (/** @type {string} */ s) => new FakeNode(s),
  },
});

test('表情包：长边缩到 160，宽高比不变；比它小的照原样；竖的照高算', () => {
  assert.deepEqual(stickerSize(300, 240, 160), [160, 128]);
  assert.deepEqual(stickerSize(240, 480, 160), [80, 160]);
  assert.deepEqual(stickerSize(96, 64, 160), [96, 64]);
  assert.deepEqual(stickerSize(4000, 1, 160), [160, 1]);
});

test('表情包卡片：定宽写在外框 figure 上、内层占满宽，不在 fit-content 外框里写循环百分比 min(100%, Npx)', () => {
  const fig = /** @type {any} */ (stickerCard({ url: '/media?k=1', width: 314, height: 175, alt: '开心' }));
  const visual = fig.children[0];
  assert.equal(fig.tag, 'figure');
  assert.equal(fig.className, 'conversation-media is-sticker');
  assert.equal(fig.getAttribute('style'), 'width: min(100%, 160px)');
  assert.equal(visual.getAttribute('style'), 'aspect-ratio: 160 / 89');
  const css = readFileSync(fileURLToPath(new URL('../styles/media.css', import.meta.url)), 'utf8');
  assert.match(css, /\.conversation-media\.is-sticker\s+\.conversation-media-visual\s*\{[^}]*\bwidth:\s*100%/);
});

test('用户附件栏：.user-attachments 定宽 100%，避免在 justify-items: end 下退成 shrink-to-fit 导致里面的图片卡在 Firefox 里塌成 0', () => {
  const css = readFileSync(fileURLToPath(new URL('../styles/chat.css', import.meta.url)), 'utf8');
  assert.match(css, /\.user-attachments\s*\{[^}]*\bwidth:\s*100%/);
});
