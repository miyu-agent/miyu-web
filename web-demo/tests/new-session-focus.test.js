// @ts-check
//! 点「新建会话」以后光标在输入框里（2026-12-07 网页验收：原来焦点停在点的那个按钮上，要再点一下框才能打字）。左栏、全部会话那一页、
//! 项目里新建、只能看的会话那一句的按钮、`/new` 都走 `App.newSession`：开新会话、光标放进框；手机上不放（一放就弹输入法，W-1208）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { App } from '../src/ui/app.js';
import { runCommand } from '../src/ui/commands.js';

/** 假的 App：记下开了哪个会话、光标放没放 @param {boolean} coarse 主要指针是不是手指 */
function fakeApp(coarse) {
  /** @type {string[]} */
  const log = [];
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', { configurable: true, writable: true, value: (/** @type {string} */ q) => ({ matches: coarse && q === '(pointer: coarse)' }) });
  const app = {
    open: (/** @type {string|null} */ id) => log.push(`open:${id}`),
    composer: { focus: (/** @type {any} */ o) => log.push(`focus:${o?.preventScroll ? 'still' : 'scroll'}`) },
    newSession() { App.prototype.newSession.call(this); },
  };
  const done = () => { if (keep) Object.defineProperty(globalThis, 'matchMedia', keep); else delete /** @type {any} */ (globalThis).matchMedia; };
  return { app, log, done };
}

test('新建会话：先开新会话，再把光标放进框（不滚页面）；手机上只开不放', () => {
  const desk = fakeApp(false);
  try {
    App.prototype.newSession.call(desk.app);
    assert.deepEqual(desk.log, ['open:null', 'focus:still']);
  } finally { desk.done(); }
  const phone = fakeApp(true);
  try {
    App.prototype.newSession.call(phone.app);
    assert.deepEqual(phone.log, ['open:null']);
  } finally { phone.done(); }
});

test('`/new` 也走同一条：开新会话、光标放进框', async () => {
  const desk = fakeApp(false);
  try {
    await runCommand(/** @type {any} */ (desk.app), { name: 'new', run: 'new' }, null);
    assert.deepEqual(desk.log, ['open:null', 'focus:still']);
  } finally { desk.done(); }
});

test('左栏、全部会话那一页、项目里新建、只能看的那一句的「新建会话」都接到 newSession，不直接 open(null)', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/ui/app.js', import.meta.url)), 'utf8');
  assert.equal((src.match(/newSession: \(\) => this\.newSession\(\)/g) ?? []).length, 2, '左栏、全部会话那一页');
  assert.doesNotMatch(src, /newSession: \(\) => this\.open\(null\)/);
  assert.match(src, /label: t\('new_session'\), run: \(\) => this\.newSession\(\)/);
  assert.match(src, /newIn\(id\) \{\n\s+const p = [^\n]+\n\s+this\.newSession\(\);/);
});
