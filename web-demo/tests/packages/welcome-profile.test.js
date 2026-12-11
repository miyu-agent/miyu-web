// @ts-check
//! 引导「AI 怎么认识你」那一屏的主按钮（蓝图 `web.md`「第一次引导」第 8 条下面一款）：称呼、描述、回复语言三项都空着、原来也都没写的才是
//! 「跳过」，只选了回复语言的也是「下一步」（2026-12-11 主人验收：选了语言按钮还写「跳过」）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileSkips } from '../../packages/welcome/screens.js';

const none = { name: '', about: '', language: '' };

test('三项都空着、原来也都没写：跳过', () => {
  assert.equal(profileSkips({ name: '', about: '  ', language: null }, none), true);
  assert.equal(profileSkips({ name: ' ', about: '', language: '' }, none), true);
});

test('只选了回复语言、只写了称呼或描述：下一步', () => {
  assert.equal(profileSkips({ name: '', about: '', language: '中文' }, none), false, '只选语言');
  assert.equal(profileSkips({ name: '小林', about: '', language: null }, none), false);
  assert.equal(profileSkips({ name: '', about: '写代码', language: null }, none), false);
});

test('原来写过的（这一屏要清空它们）：下一步', () => {
  for (const was of [{ ...none, name: '小林' }, { ...none, about: '写代码' }, { ...none, language: 'English' }]) {
    assert.equal(profileSkips({ name: '', about: '', language: null }, was), false, JSON.stringify(was));
  }
});
