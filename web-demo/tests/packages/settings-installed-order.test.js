// @ts-check
//! 「软件包」页的先后（2026-12-07 主人：「如果软件包页是按照安装时间排序的，最新装的在最上面，也能更好地寻找软件包。现在找起来是有些麻烦的」）：
//! 照 `package.list` 的 `installed_at` 从新到旧，出厂的（没有这一格）排在后面、彼此照原来的先后；列表、组那一层、设置页搜出来的软件包都照它。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { byInstalled } from '../../packages/settings/model.js';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../../packages/settings/${path}`, import.meta.url), 'utf8');

test('最新装的在最上面，出厂的、读不出时刻的在后面照原来的先后；不改原来的数组', () => {
  const list = [
    { package: 'base-read' },
    { package: 'voice', installed_at: '2026-12-01T08:00:00Z' },
    { package: 'base-shell' },
    { package: 'image-gen', installed_at: '2026-12-07T18:00:00+08:00' },
    { package: 'odd', installed_at: '不是时刻' },
    { package: 'tts', installed_at: '2026-12-07T10:30:00Z' },
  ];
  const ids = byInstalled(list).map((p) => p.package);
  assert.deepEqual(ids, ['tts', 'image-gen', 'voice', 'base-read', 'base-shell', 'odd'], '时区照换算后的时刻比（18:00+08:00 是 10:00Z，比 10:30Z 早）');
  assert.equal(list[0].package, 'base-read', '原来的数组不动');
  assert.deepEqual(byInstalled([]), []);
});

test('同一时刻的照原来的先后', () => {
  const at = '2026-12-07T00:00:00Z';
  assert.deepEqual(byInstalled([{ package: 'b', installed_at: at }, { package: 'a', installed_at: at }]).map((p) => p.package), ['b', 'a']);
});

test('软件包页的列表、组那一层、设置页搜出来的软件包都照这个先后', () => {
  const pkgs = read('core-packages.js');
  assert.match(pkgs, /const packages = byInstalled\(\(dialog\.packages \?\? \[\]\)\.filter\(\(p\) => p\.status\)\);/, '列表（搜、筛都从它取）');
  assert.match(pkgs, /const shown = byInstalled\(all\.filter/, '组那一层');
  assert.match(read('dialog.js'), /const packages = byInstalled\(\(this\.packages \?\? \[\]\)\.filter/, '设置页的搜索');
});
