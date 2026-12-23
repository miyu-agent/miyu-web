// @ts-check
//! 预览工作区头一行（`ui/artifacts.js`，蓝图 `web.md`「预览工作区」第 2 条、「仪表盘」第 5 条）：右侧边栏点进去的那一页，返回箭头朝右边那一栏。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { withPage, FakeElement } from './page.js';
import { Artifacts } from '../src/ui/artifacts.js';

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
