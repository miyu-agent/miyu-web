// @ts-check
//! 预览工作区头一行（`ui/artifacts.js`，蓝图 `web.md`「预览工作区」第 2 条、「仪表盘」第 5 条）：右侧边栏点进去的那一页，返回箭头朝右边那一栏。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { withPage, settle, FakeElement } from './page.js';
import { Artifacts } from '../src/ui/artifacts.js';
import { useHost } from '../src/core/host.js';
import { useRenderers } from '../src/ui/render.js';
import { renderMarkdown } from '../src/markdown/render.js';

loadRes();

/** 造一个工作区 */
const workspace = () => new Artifacts(/** @type {any} */ (new FakeElement('div')), () => {}, () => {}, /** @type {any} */ ({ storage: { get: (/** @type {string} */ _k, /** @type {any} */ d) => d, set() {} } }));

test('返回箭头朝右：从放大的那一页收回右边那一栏（2026-12-23 反馈：图标朝向不对）；点了交给要它的那一边', () => withPage(() => {
  const work = workspace();
  const el = /** @type {any} */ (work.el);
  const back = el.querySelector('.artifact-back');
  assert.equal(back.querySelector('.icon').getAttribute('data-icon'), 'chevron-right');
  assert.equal(back.hidden, true, '没有右侧边栏时不露');
  let went = 0;
  work.claim(() => { went += 1; });
  assert.equal(back.hidden, false);
  back.click();
  assert.equal(went, 1);
}));

test('预览的文档里写的相对路径照这份文档自己的目录找，不照工作目录', () => withPage(async () => {
  useHost(/** @type {any} */ ({ urls: { shown: async () => 'http://x.invalid/a' } }));
  useRenderers(/** @type {any} */ ({ 'render.markdown': { render: renderMarkdown } }));
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('见 [另一篇](../b.md)、[工作目录外的](/etc/c.conf)').buffer }));
  try {
    const work = workspace();
    Object.assign(work, { where: { session: 's1', home: '/home/me', cwd: '/w', platform: 'linux' }, open: true, current: '/w/docs/zh/a.md',
      list: [{ path: '/w/docs/zh/a.md', name: 'a.md', call: 'c1', kind: 'markdown', type: 'text/markdown', size: 9, modified: 1, seq: 1 }] });
    await work.draw(true);
    for (let i = 0; i < 5; i += 1) await settle();
    assert.deepEqual(/** @type {any} */ (work.el).querySelectorAll('a.path-link').map((/** @type {any} */ a) => [a.textContent, a.title]), [['另一篇', '/w/docs/b.md'], ['工作目录外的', '/etc/c.conf']]);
  } finally {
    globalThis.fetch = real;
    useHost(null);
    useRenderers(/** @type {any} */ (null));
  }
}));
