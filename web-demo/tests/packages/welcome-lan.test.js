// @ts-check
//! 第一次引导的「在别的设备上用」那一屏（软件包 `welcome` 的 `lan.js`，蓝图 `web.md`「第一次引导」第 9 条下面一款，W-1086）：出不出照宿主有没有
//! `listen`、配置清单里有没有 `web.listen`；点「下一步」做什么照选的、走到哪一段、设没设过访问密码。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lanAction, lanState, lanOpen, LISTEN_KEY } from '../../packages/welcome/lan.js';
import { mainLabel } from '../../packages/welcome/guide.js';

/** 假的 ctx：`config.schema` 回 `schema`（是 Error 的照它拒）；宿主有没有 `listen` 照 `listen`。 @param {any} schema @param {boolean} [listen] */
const ctx = (schema, listen = true) => ({
  host: listen ? { listen: { get: async () => null, relisten: async () => null } } : { listen: null },
  core: {
    request: async (/** @type {string} */ method) => {
      assert.equal(method, 'config.schema');
      if (schema instanceof Error) throw schema;
      return schema;
    },
  },
});

test('出不出：直接连着网页软件、配置清单里有 web.listen 的才出', async () => {
  assert.equal(await lanState(ctx({ items: [{ key: LISTEN_KEY }] })), true);
  assert.equal(await lanState(ctx({ items: [{ key: LISTEN_KEY }] }, false)), false, '走桥的没有 listen');
  assert.equal(await lanState(ctx({ items: [] })), false, '网页软件没装');
  assert.equal(await lanState(ctx(Object.assign(new Error('unknown'), { reason: 'unknown_config_key' }))), false);
});

test('主按钮：没选的不动；不开放到完成，开过的先关上；开放的没设过密码先设，设过的、旧核心直接开', () => {
  assert.equal(lanAction('choose', null, false, false), null);
  assert.equal(lanAction('choose', 'closed', false, false), 'done');
  assert.equal(lanAction('choose', 'closed', true, true), 'close', '开好以后回去改选了不开放');
  assert.equal(lanAction('choose', 'open', false, false), 'ask');
  assert.equal(lanAction('choose', 'open', true, false), 'open');
  assert.equal(lanAction('choose', 'open', null, false), 'open', '旧核心不说设没设');
  assert.equal(lanAction('password', 'open', false, false), 'set');
});

test('这时开没开着：回环的不算，问不到的不算，别的地址算', () => {
  for (const x of ['127.0.0.1', '127.0.1.1', '::1', '[::1]', 'localhost', '', null, undefined]) assert.equal(lanOpen(x), false, String(x));
  for (const x of ['0.0.0.0', '::', '192.168.1.10', '[fe80::1]']) assert.equal(lanOpen(x), true, String(x));
});

test('主按钮的字：步骤条上最后一步写「完成」、点了就走完，别的写「下一步」（2026-12-01 主人：开了局域网以后不再先出二维码那一下）', () => {
  const list = ['language', 'model', 'persona', 'preset', 'embed', 'lan'];
  assert.equal(mainLabel(list, 'lan'), 'finish');
  assert.equal(mainLabel(list, 'embed'), 'next');
  assert.equal(mainLabel(list.slice(0, -1), 'embed'), 'finish', '局域网那一屏不出的，语义模型那一屏就是最后一步');
  assert.equal(mainLabel(list, 'hello'), 'next', '欢迎页不在步骤条上');
});
