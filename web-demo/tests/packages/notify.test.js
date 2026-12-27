// @ts-check
//! 系统通知写什么（软件包 `notify` 的 `model.js`，2026-10-17 项目主人定，2026-11-10 改成照人格来）：标题是人格的名字，无人格的写 Miyu；
//! 图标是人格的头像，没头像的、无人格的不带；正文是会话的标题接为什么通知，不带 AI 写的字；子会话、一次性的会话不弹。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noteOf, noticeNote, popOf } from '../../packages/notify/model.js';
import { apply } from '../../packages/notify/index.js';

const manifest = JSON.parse(readFileSync(new URL('../../packages/notify/manifest.json', import.meta.url), 'utf8'));
const t = (path, fields = {}) => String(manifest.text.zh[path] ?? path).replace(/\{(\w+)\}/g, (m, k) => fields[k] ?? m);
const MIYUKI = { name: '美雪', avatar: 'blob:x/1' };

test('正文是会话的标题接为什么：回答完了、等你回答、等你确认；没标题的只写为什么；三种语言都有', () => {
  assert.deepEqual(['done', 'ask', 'approve'].map((w) => noteOf(/** @type {any} */ (w), { title: 'a' }, null, t)?.body), ['a · 回答完了', 'a · 等你回答', 'a · 等你确认']);
  assert.equal(noteOf('done', { preview: '帮我看看' }, null, t)?.body, '帮我看看 · 回答完了', '没标题的照第一句');
  assert.equal(noteOf('done', null, null, t)?.body, '回答完了');
  for (const lang of ['zh', 'en', 'ja']) for (const w of ['done', 'ask', 'approve']) assert.ok(manifest.text[lang][w], `${lang} ${w}`);
});

test('标题、图标照会话的人格（2026-11-10 项目主人）：有头像的带头像；没头像的不带图标；无人格的写 Miyu、不带图标', () => {
  assert.deepEqual(noteOf('done', { title: '修登录页' }, MIYUKI, t), { title: '美雪', body: '修登录页 · 回答完了', icon: 'blob:x/1' });
  assert.deepEqual(noteOf('ask', { title: 'a' }, { name: '美雪', avatar: null }, t), { title: '美雪', body: 'a · 等你回答' }, '没头像的不带图标');
  assert.deepEqual(noteOf('done', { title: 'a' }, null, t), { title: 'Miyu', body: 'a · 回答完了' }, '无人格的写程序名');
  assert.equal(noteOf('done', { title: 'a' }, undefined, t)?.title, 'Miyu', '人格列表还没读到的也写程序名');
  assert.equal(noteOf('done', { title: 'a' }, { name: '  ', avatar: 'blob:x' }, t)?.icon, undefined, '没名字的当无人格');
});

test('子会话、一次性的会话不弹', () => {
  assert.equal(noteOf('done', { title: 'a', parent: 's1' }, MIYUKI, t), null);
  assert.equal(noteOf('done', { title: 'a', oneshot: true }, MIYUKI, t), null);
});

test('账号级的提醒（核心 J-3 中）：定时跑完照人格写标题、正文接会话的标题，tag 同「回答完了」；没跑完另一句；唤醒表坏了写 Miyu、页面里也说；认不得的不弹', () => {
  const ran = noticeNote({ kind: 'schedule.ran', schedule: 't3', session: 's1', ok: true }, { title: '早报' }, MIYUKI, null, t);
  assert.deepEqual(ran, { title: '美雪', body: '早报 · 定时任务跑完了', icon: 'blob:x/1', tag: 's1:done', session: 's1', say: null });
  assert.equal(noticeNote({ kind: 'schedule.ran', schedule: 't3', session: 's1', ok: false }, null, null, '整理今天的新闻', t)?.body, '整理今天的新闻 · 定时任务没跑完', '会话表里还没有的照那句话');
  assert.equal(noticeNote({ kind: 'schedule.ran', schedule: 't3', session: 's1', ok: false }, null, null, null, t)?.body, '定时任务没跑完');
  assert.deepEqual([noticeNote({ kind: 'schedule.ran', session: 's1' }, null, null, null, t)?.title, noticeNote({ kind: 'schedule.ran', session: 's1' }, null, null, null, t)?.icon], ['Miyu', undefined]);
  const reset = noticeNote({ kind: 'schedules.reset' }, null, null, null, t);
  assert.equal(reset?.say, reset?.body);
  assert.equal(reset?.session, null);
  assert.deepEqual([reset?.title, reset?.icon], ['Miyu', undefined]);
  assert.equal(noticeNote({ kind: 'later' }, null, null, null, t), null);
  for (const lang of ['zh', 'en', 'ja']) for (const k of ['schedule_ran', 'schedule_failed', 'schedules_reset']) assert.ok(manifest.text[lang][k], `${lang} ${k}`);
});

test('扩展发来的通知（核心 VL-1 的 package）：标题是包名、正文是那一句，页面里也说一句；同一个包的换掉上一条（同托盘）；缺字的不弹', () => {
  const note = noticeNote({ kind: 'package', package: 'voice-assistant', title: '语音助手', text: '朗读的余额不足', at: '2026-12-11T00:00:00Z' }, null, null, null, t);
  assert.deepEqual(note, { title: '语音助手', body: '朗读的余额不足', tag: 'package:voice-assistant', session: null, say: '语音助手：朗读的余额不足' });
  assert.equal(noticeNote({ kind: 'package', package: 'p', title: '', text: 'x' }, null, null, null, t), null);
  assert.equal(noticeNote({ kind: 'package', package: 'p', title: 'P', text: 3 }, null, null, null, t), null);
  assert.equal(noteOf('done', { title: '语音', listed_by: 'voice-assistant' }, null, t), null, '列出来的场所会话只能看、不为它弹');
  for (const lang of ['zh', 'en', 'ja']) assert.match(String(manifest.text[lang].package_say), /\{title\}.*\{text\}/, lang);
});

test('正在看的会话只在标签页不在前台时弹；别的会话前台也弹、不出声（2026-11-02）', () => {
  assert.equal(popOf('a', 'a', false), null);
  assert.deepEqual(popOf('a', 'a', true), { silent: false });
  assert.deepEqual(popOf('a', 'b', false), { silent: true });
  assert.deepEqual(popOf('a', null, false), { silent: true });
  assert.deepEqual(popOf('a', 'b', true), { silent: false });
  // 没有会话的（唤醒表坏了）照旧只在不在前台时弹
  assert.equal(popOf(null, 'b', false), null);
  assert.deepEqual(popOf(null, 'b', true), { silent: false });
});

test('别的头开着的后台会话不弹，由开着它的那个头出；正在看的照旧（核心 HV-1，2026-11-02）', () => {
  assert.equal(popOf('a', 'b', false, true), null);
  assert.equal(popOf('a', 'b', true, true), null);
  // 正在看的：这一页自己也开着它（viewed 里有这一页的一份），照旧只在不在前台时弹
  assert.equal(popOf('a', 'a', false, true), null);
  assert.deepEqual(popOf('a', 'a', true, true), { silent: false });
  assert.deepEqual(popOf('a', 'b', false, false), { silent: true });
});

test('托盘认领了后台通知：只为正在看的会话弹（标签页不在前台时），别的会话不弹（W-1088）', () => {
  assert.deepEqual(popOf('a', 'a', true, false, true), { silent: false });
  assert.equal(popOf('a', 'a', false, false, true), null);
  assert.equal(popOf('b', 'a', true, false, true), null);
  assert.equal(popOf('b', 'a', false, false, true), null);
  assert.deepEqual(popOf('b', 'a', false, false, false), { silent: true }, '没认领的照旧');
});

test('推演人生移除以后（核心 RM-1，W-1216）：认不得的提醒都不弹，旧的 life.ended 也一样；词条里没有人生的字', () => {
  const tf = (/** @type {string} */ path) => String(manifest.text.zh[path] ?? path);
  assert.equal(noticeNote({ kind: 'life.ended', session: 's9', name: '美雪', by: 'self' }, { title: '日子' }, MIYUKI, null, tf), null);
  for (const lang of ['zh', 'en', 'ja']) assert.doesNotMatch(JSON.stringify(manifest.text[lang]), /life|人生/i, lang);
});

test('没标题的会话：提问、要确认当场照第一句弹，不等标题；回答完了照旧等标题', (c) => {
  c.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.document = /** @type {any} */ ({ addEventListener() {}, removeEventListener() {} });
  c.after(() => { delete (/** @type {any} */ (globalThis)).document; });
  /** @type {any[]} */
  const shown = [];
  let tell = (/** @type {string} */ _id, /** @type {string} */ _what) => {};
  apply({
    text: t,
    host: { notify: { permission: () => 'granted', away: () => true, show: (/** @type {any} */ n) => shown.push([n.tag, n.body]) } },
    storage: { get: () => true, set() {} },
    effect: (/** @type {() => any} */ fn) => fn(),
    chat: { current: () => 's1', open() {} },
    sessions: { index: { get: () => ({ preview: '帮我看看' }) }, onAttention: (/** @type {any} */ fn) => { tell = fn; return () => {}; } },
  });
  tell('s1', 'ask');
  tell('s1', 'approve');
  assert.deepEqual(shown, [['s1:ask', '帮我看看 · 等你回答'], ['s1:approve', '帮我看看 · 等你确认']]);
  tell('s1', 'done');
  assert.equal(shown.length, 2, '回答完了先等标题');
  c.mock.timers.tick(5000);
  assert.deepEqual(shown[2], ['s1:done', '帮我看看 · 回答完了']);
  // 上一轮的「回答完了」还在等标题，这一轮又问了：只弹提问的，过时的那条不再跟在后面弹；别的会话在等的不受影响
  shown.length = 0;
  tell('s1', 'done');
  tell('s2', 'done');
  tell('s1', 'ask');
  c.mock.timers.tick(5000);
  assert.deepEqual(shown.map((x) => x[0]), ['s1:ask', 's2:done']);
});
