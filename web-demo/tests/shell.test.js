// @ts-check
//! 人用 `!` 跑的命令（蓝图 `web.md`「对话区」的「你跑的命令」、「输入框」的「跑命令」；2026-12-06 主人：「`!` 运行命令要有一块持续刷新的
//! 输出预览」）：视图 `user` 条目的 `shell` 怎么规整、跑完那一行写什么什么颜色、长输出怎么折、框里的字认不认、先画的那一句。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { itemsOf } from '../src/model/entries.js';
import { shellOf, shellCommand, foldOutput, shellStatus, shellRows, KEEP } from '../src/model/shell.js';
import { echoFor, withEcho } from '../src/model/echo.js';

loadRes();

const AT = '2026-12-06T04:02:00.000Z';

test('视图条目的 shell：跑着的、跑完的各自规整；不是跑命令的是 null', () => {
  const entries = [
    { id: 'm2', kind: 'user', text: 'ls -la', turn: 3, shell: { running: true }, at: AT },
    { id: 'm5', kind: 'user', text: 'false', turn: 4, shell: { exit: 1, text: 'boom\n', omitted: 0, duration_ms: 1200 }, at: AT },
    { id: 'm7', kind: 'user', text: '你好', turn: 5, at: AT },
  ];
  const { items } = itemsOf(entries, { state: 'idle' });
  const users = items.filter((it) => it.type === 'user');
  assert.equal(users.length, 3);
  assert.deepEqual(users[0].shell, { running: true, exit: null, signal: null, text: '', omitted: null, duration_ms: null, reason: null });
  assert.equal(users[0].text, 'ls -la', '条目的 text 是那一行命令');
  assert.equal(users[0].seq, 2, '读输出照这个序号');
  assert.deepEqual(users[1].shell, { running: false, exit: 1, signal: null, text: 'boom\n', omitted: 0, duration_ms: 1200, reason: null });
  assert.equal(users[2].shell, null);
});

test('排着的 `!` 命令跟着排着的话走，带着 shell（运行状态行下面写「! 命令」）', () => {
  const { items, queued } = itemsOf([
    { id: 'm2', kind: 'user', text: '在吗', turn: 3, at: AT },
    { id: 'm4', kind: 'user', text: 'make', queued: true, shell: { running: true }, at: AT },
  ], { state: 'running', since: AT });
  assert.equal(items.filter((it) => it.type === 'user').length, 1);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].shell?.running, true);
});

test('规整：认不得的原因、乱写的数不要；信号可以是名字', () => {
  assert.deepEqual(shellOf({ signal: 'SIGKILL', reason: 'nope', exit: 'x', duration_ms: 5 }),
    { running: false, exit: null, signal: 'SIGKILL', text: '', omitted: null, duration_ms: 5, reason: null });
  assert.equal(shellOf(null), null);
  assert.equal(shellOf(undefined), null);
  assert.equal(shellOf(true)?.running, true, '事件流里的 `shell: true` 当成跑着的');
});

test('跑完那一行：退出码 0 暗字；非 0、信号、超时红字；打断、核心重启暗字；跑着的没有', () => {
  const s = (/** @type {any} */ o) => /** @type {any} */ (shellOf(o));
  assert.deepEqual(shellStatus(s({ exit: 0, duration_ms: 1200 })), { text: '退出码 0 · 1.2s', tone: 'dim' });
  assert.deepEqual(shellStatus(s({ exit: 2, duration_ms: 300 })), { text: '退出码 2 · 0.3s', tone: 'error' });
  assert.deepEqual(shellStatus(s({ signal: 9, duration_ms: 65000 })), { text: '信号 9 · 1m 05s', tone: 'error' });
  assert.deepEqual(shellStatus(s({ reason: 'timed_out', duration_ms: 120000 })), { text: '超时', tone: 'error' }, '终端已去掉「（120s）」');
  assert.deepEqual(shellStatus(s({ reason: 'interrupted', signal: 15 })), { text: '已打断', tone: 'dim' }, '原因比信号先认');
  assert.deepEqual(shellStatus(s({ reason: 'aborted' })), { text: '核心重启，没跑完', tone: 'dim' });
  assert.deepEqual(shellStatus(s({})), { text: '核心重启，没跑完', tone: 'dim' }, '什么都没写的照没跑完');
  assert.equal(shellStatus(s({ running: true })), null);
});

test('长输出：多于头尾各 10 行的中间写省了几行；短的整段；末尾空行去掉；没有输出的是 null', () => {
  const lines = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `l${i + 1}`).join('\n');
  assert.equal(KEEP, 10, '照终端');
  assert.deepEqual(foldOutput(`${lines(20)}\n`), { head: lines(20), omitted: 0, tail: '' });
  const got = /** @type {any} */ (foldOutput(lines(25)));
  assert.equal(got.omitted, 5);
  assert.equal(got.head.split('\n').at(-1), 'l10');
  assert.equal(got.tail.split('\n')[0], 'l16');
  assert.equal(foldOutput('\n\n'), null);
  assert.equal(foldOutput(''), null);
});

test('框里的字：头一个字是 `!` 的是跑命令，去掉 `!` 和紧跟的空白；别的不是', () => {
  assert.equal(shellCommand('!ls -la'), 'ls -la');
  assert.equal(shellCommand('!  git status\n'), 'git status\n', '只去掉前面的空白');
  assert.equal(shellCommand('!'), '');
  assert.equal(shellCommand(' !ls'), null, '头一个字不是 ! 的不算');
  assert.equal(shellCommand('你好!'), null);
  assert.equal(shellCommand('/help'), null);
});

test('跑着时露几行照 layout.json 的 shell_rows（同终端 panel_rows）', () => {
  assert.equal(shellRows(), 12);
});

test('先画的那一句（`model/echo.js`）：跑命令的画成跑着的那种；核心交回来了照真的', () => {
  const echo = /** @type {any} */ (echoFor('ls', 's1', false, [], true));
  assert.equal(echo.shell, true);
  const { items, done } = withEcho([], echo, 's1');
  assert.equal(done, false);
  assert.equal(items[0].shell?.running, true);
  assert.equal(items[0].text, 'ls');
  const plain = withEcho([], /** @type {any} */ (echoFor('你好', 's1', false, [])), 's1');
  assert.equal(plain.items[0].shell, null, '说的话照旧');
  const back = withEcho([{ type: 'user', text: 'ls', speaker: { kind: 'person' }, shell: { running: true } }], echo, 's1');
  assert.equal(back.done, true);
});

test('提问抽屉占着框时，框下面那一行（权限级别、用量）也让开、点不到（2026-12-07 主人：跟终端一致，抽屉开着时藏掉）', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../styles/composer.css', import.meta.url), 'utf8');
  assert.match(css, /\.composer-dock:has\(> \.composer\.is-taken\) > \.composer-footer \{ visibility: hidden; pointer-events: none; \}/);
});
