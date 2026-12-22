// @ts-check
//! 软件包列出的场所会话（核心 VL-1，蓝图 `web.md`「左栏」第 2c 条）：会话表那一项带 `listed_by` 的一个包一组，组名照 `package.list` 的
//! `connection.sessions`；只能看；打开页面、删了正在看的切到哪个不挑它们。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { listedBy, lockedArchive, lockedListed, ownRows, groupsOf, splitListed } from '../src/model/listed.js';
import { loadHuman } from '../src/core/human.js';
import { Store } from '../src/core/store.js';
import { watchOnly } from '../src/model/watch.js';
import { startupSession } from '../src/model/session.js';

loadRes();

const VOICE = { session: 'voice:private:owner', listed_by: 'voice-assistant', title: '语音' };
const LOCAL = { session: '019a0000-0000-7000-8000-000000000001', title: '修 CI' };
const TERM = { session: '019a0000-0000-7000-8000-000000000002', origin: 'terminal' };

test('带 listed_by 的一个包一组：组名照 connection.sessions，问不到的写包编号；几组照包编号排，组里照原来的先后', () => {
  const qq = { session: 'qq:group:1', listed_by: 'qq' };
  const voice2 = { session: 'voice:private:guest', listed_by: 'voice-assistant' };
  const got = splitListed([VOICE, LOCAL, qq, TERM, voice2], { 'voice-assistant': '语音助手' });
  assert.deepEqual(got.rest, [LOCAL, TERM]);
  assert.deepEqual(got.groups, [
    { package: 'qq', name: 'qq', rows: [qq] },
    { package: 'voice-assistant', name: '语音助手', rows: [VOICE, voice2] },
  ]);
  assert.deepEqual(splitListed([LOCAL], {}).groups, [], '没有列出来的不画组');
});

test('listed_by 不是字、空的照本机会话', () => {
  assert.equal(listedBy(VOICE), 'voice-assistant');
  assert.equal(listedBy(LOCAL), null);
  assert.equal(listedBy({ listed_by: '' }), null);
  assert.equal(listedBy({ listed_by: 3 }), null);
});

test('组名照 package.list 那一项的 connection.sessions，只留写了的', () => {
  assert.deepEqual(groupsOf([
    { package: 'voice-assistant', connection: { platform: 'voice', sessions: '语音助手' } },
    { package: 'qq', connection: { platform: 'qq' } },
    { package: 'blank', connection: { platform: 'b', sessions: ' ' } },
    { package: 'plain' },
  ]), { 'voice-assistant': '语音助手' });
  assert.deepEqual(groupsOf(null), {});
});

test('开机问 package.list 时一起记下组名（human.groups）', async () => {
  const conn = {
    request: (/** @type {string} */ method) => Promise.resolve(method === 'package.list'
      ? { packages: [{ package: 'voice-assistant', icon: 'mic', connection: { platform: 'voice', sessions: '音声アシスタント' } }] }
      : { tools: {}, said: {}, packages: {} }),
  };
  const human = await loadHuman(/** @type {any} */ (conn), 'ja');
  assert.deepEqual(human.groups, { 'voice-assistant': '音声アシスタント' });
  assert.deepEqual(human.icons, { 'voice-assistant': 'mic' });
});

test('左栏的一项带上 listed_by，本机会话是 null', async () => {
  const conn = {
    onPush: () => {},
    request: async (/** @type {string} */ method, /** @type {any} */ params) => (method === 'subscribe' && params.stream === 'sessions' ? { sessions: [VOICE, LOCAL] } : {}),
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.boot();
  assert.equal(store.summary(VOICE.session).listed_by, 'voice-assistant');
  assert.equal(store.summary(LOCAL.session).listed_by, null);
});

test('列出来的场所会话在会话表里也只能看', () => {
  const base = { id: VOICE.session, loaded: true, listed: true, dream: false, gallery: false, subscribed: true };
  assert.equal(watchOnly({ ...base, venue: true }), true);
  assert.equal(watchOnly({ ...base, venue: false }), false, '本机会话照旧能说话');
  assert.equal(watchOnly({ ...base, venue: true, subscribed: false }), false);
});

test('打开页面进最近活动的那个、删了正在看的切到哪个不挑列出来的场所会话', () => {
  const rows = [{ ...VOICE, active: 9 }, { ...LOCAL, active: 1 }];
  const recent = { items: { 'ui.startup': { value: 'recent' } } };
  assert.equal(startupSession(recent, ownRows(rows)), LOCAL.session);
  assert.equal(startupSession(recent, ownRows([VOICE])), null, '只有场所会话的照新会话');
});

test('主人本人的语音会话（operable）照普通会话操作；没写 operable 的列出来的照旧只能看', () => {
  const mine = { ...VOICE, operable: true };
  assert.equal(lockedListed(mine), false);
  assert.equal(lockedListed(VOICE), true);
  assert.equal(lockedListed(LOCAL), false, '本机会话不锁');
  assert.equal(lockedListed({ ...VOICE, operable: 'yes' }), true, '只认 true');
  assert.equal(splitListed([mine], {}).groups[0]?.rows[0], mine, '照旧分在包那一组');
  assert.deepEqual(ownRows([mine, LOCAL]), [LOCAL], '打开页面、删了正在看的照旧不挑它');
});

test('左栏的一项带上 operable', async () => {
  const conn = {
    onPush: () => {},
    request: async (/** @type {string} */ method, /** @type {any} */ params) => (method === 'subscribe' && params.stream === 'sessions' ? { sessions: [{ ...VOICE, operable: true }, LOCAL] } : {}),
  };
  const store = new Store(/** @type {any} */ (conn));
  await store.boot();
  assert.equal(store.summary(VOICE.session).operable, true);
  assert.equal(store.summary(LOCAL.session).operable, false);
});

test('存档只锁通讯平台的：本机的存档照普通会话用（2026-12-22 主人，核心 ARC-2 发话时自己转），列出来的存档照旧锁', () => {
  assert.equal(lockedArchive({ ...LOCAL, archived: true }), false, '迁移过来的本机存档直接能接着聊');
  assert.equal(lockedArchive({ ...VOICE, operable: true, archived: true }), true, '通讯平台的存档转不了');
  assert.equal(lockedArchive({ ...VOICE, operable: true }), false, '不是存档的不锁');
  assert.equal(lockedArchive(LOCAL), false);
  assert.equal(lockedArchive(undefined), false);
});
