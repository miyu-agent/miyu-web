// @ts-check
//! `/delete` 删除当前会话并进入新建会话的画面（蓝图 `web.md`「斜杠命令」）：
//! 正常删除连子会话一起标 leaving、发 `session.delete`、drop、进 `newSession()` 并提示；
//! 空会话和皮肤样张不发请求、提示没有可删除的会话；核心拒绝时恢复 leaving 且留在原会话；
//! 等待回应期间已切到别的会话时，只清掉被删会话，不打断当前查看的会话。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { App } from '../src/ui/app.js';
import { runCommand } from '../src/ui/commands.js';
import { Refusal } from '../src/core/connection.js';

loadRes();

/**
 * 造一个最小化的假 App，用于测 `App.prototype.deleteCurrent` 和 `runCommand` 的 `/delete`。
 * @param {{current?: string|null, title?: string|null, kids?: string[], request?: (method: string, params: any) => Promise<any>}} [opts]
 */
function fakeApp(opts = {}) {
  /** @type {string[]} */
  const log = [];
  /** @type {Map<string, {gone?: boolean}>} */
  const sessions = new Map();
  /** @type {any} */
  const app = {
    current: 'current' in opts ? opts.current : 's1',
    titleOf: () => ('title' in opts ? opts.title : '测试会话'),
    descendants: () => opts.kids ?? [],
    store: {
      sessions,
      leaving: (/** @type {string} */ id, on = true) => {
        const s = sessions.get(id) ?? {};
        s.gone = on;
        sessions.set(id, s);
        log.push(`leaving:${id}:${on}`);
      },
      drop: (/** @type {string} */ id) => {
        sessions.delete(id);
        log.push(`drop:${id}`);
      },
      conn: {
        request: async (/** @type {string} */ method, /** @type {any} */ params) => {
          log.push(`req:${method}:${params?.session}`);
          if (opts.request) return opts.request(method, params);
          return {};
        },
      },
    },
    desks: {
      drop: (/** @type {string} */ id) => log.push(`desk-drop:${id}`),
    },
    composer: {
      say: (/** @type {string} */ text, good = false) => log.push(`say:${text}:${good}`),
    },
    newSession() {
      log.push('newSession');
      this.current = null;
    },
    deleteCurrent() {
      return App.prototype.deleteCurrent.call(this);
    },
  };
  return { app, log };
}

test('/delete 删除当前会话（连子会话），删完进入新建会话画面并提示标题', async () => {
  const { app, log } = fakeApp({ current: 's1', title: '重构计划', kids: ['c1', 'c2'] });
  await runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  assert.equal(app.current, null);
  assert.deepEqual(log, [
    'leaving:s1:true',
    'leaving:c1:true',
    'leaving:c2:true',
    'req:session.delete:s1',
    'drop:c1',
    'drop:c2',
    'drop:s1',
    'newSession',
    'desk-drop:s1',
    'desk-drop:c1',
    'desk-drop:c2',
    'say:已删除「重构计划」:false',
  ]);
});

test('/delete 删掉无标题会话时，提示用「新会话」兜底', async () => {
  const { app, log } = fakeApp({ current: 's1', title: null });
  await runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  assert.equal(app.current, null);
  assert.equal(log.at(-1), 'say:已删除「新会话」:false');
});

test('空会话或皮肤样张里执行 /delete：不发请求，提示没有可删除的会话', async () => {
  for (const current of [null, 'gallery:skin']) {
    const { app, log } = fakeApp({ current });
    await runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
    assert.deepEqual(log, ['say:没有可删除的会话:false']);
  }
});

test('核心拒绝删除（如回合进行中）：恢复 leaving、不删状态、不离开当前会话，提示核心原话', async () => {
  const { app, log } = fakeApp({
    current: 's1',
    kids: ['c1'],
    request: async () => { throw new Refusal('回合进行中。', -32010, 'turn_running'); },
  });
  await runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  assert.equal(app.current, 's1');
  assert.deepEqual(log, [
    'leaving:s1:true',
    'leaving:c1:true',
    'req:session.delete:s1',
    'leaving:s1:false',
    'leaving:c1:false',
    'say:回合进行中。:false',
  ]);
});

test('等待删除回应期间人切到了别的会话：不切回新会话，仍清掉已删会话的状态', async () => {
  /** @type {any} */
  let handle;
  const { app, log } = fakeApp({
    current: 's1',
    title: '旧会话',
    request: () => new Promise((resolve) => { handle = resolve; }),
  });
  const pending = runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  app.current = 's2';
  handle({});
  await pending;
  assert.equal(app.current, 's2');
  assert.ok(!log.includes('newSession'));
  assert.ok(log.includes('drop:s1'));
  assert.ok(log.includes('desk-drop:s1'));
  assert.equal(log.at(-1), 'say:已删除「旧会话」:false');
});

test('删除请求在途中再执行 /delete：不重复发 session.delete', async () => {
  /** @type {any} */
  let handle;
  const { app, log } = fakeApp({
    current: 's1',
    title: '重复删',
    request: () => new Promise((resolve) => { handle = resolve; }),
  });
  const first = runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  await runCommand(app, /** @type {any} */ ({ name: 'delete', run: 'delete' }), null);
  assert.equal(log.filter((x) => x.startsWith('req:')).length, 1);
  handle({});
  await first;
  assert.equal(app.current, null);
  assert.equal(log.at(-1), 'say:已删除「重复删」:false');
});
