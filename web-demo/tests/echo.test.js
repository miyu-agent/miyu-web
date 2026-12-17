// @ts-check
//! 刚按了发送、核心还没交回来的那一句先画（`model/echo.js`；2026-12-02 主人：回车发送以后先空等一会儿、自己那句才出现）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { echoFor, withEcho } from '../src/model/echo.js';

const said = (text, kind = 'person') => ({ type: 'user', key: `k-${text}-${kind}`, text, speaker: { kind, name: '' } });

test('按下发送就先接在正文末尾，核心交回来了（你说的这句多了一条）就不再接', () => {
  const before = [said('你好'), { type: 'reply', key: 'r' }];
  const echo = echoFor('你好', 's1', false, before);
  assert.deepEqual(echo, { session: 's1', text: '你好', base: 1 }, '一字不差的已经有一条');
  const shown = withEcho(before, echo, 's1');
  assert.equal(shown.done, false);
  assert.equal(shown.items.length, 3);
  assert.deepEqual([shown.items[2].type, shown.items[2].key, shown.items[2].text], ['user', 'echo', '你好']);
  const back = [...before, said('你好')];
  assert.deepEqual(withEcho(back, echo, 's1'), { items: back, done: true }, '交回来了：不再接，叫调用方拿掉');
});

test('在回答时发的（照排队的消息画）、只带附件没有字的不先画', () => {
  assert.equal(echoFor('再看看', 's1', true, []), null);
  assert.equal(echoFor('   ', 's1', false, []), null);
});

test('新会话：开出来以前就先画，开出来以后照新会话算；看着别的会话时不接、也不算交回来', () => {
  const echo = /** @type {any} */ (echoFor('开个头', null, false, []));
  assert.equal(withEcho([], echo, null).items.length, 1, '还没开出来');
  assert.equal(withEcho([], echo, 'new').items.length, 1, '开出来了、还没记下是哪个会话');
  echo.session = 'new';
  assert.deepEqual(withEcho([said('开个头')], echo, 'new').done, true);
  const other = [said('别处')];
  assert.deepEqual(withEcho(other, echo, 'elsewhere'), { items: other, done: false });
});

test('别人说的、一样的字不算你这句交回来了', () => {
  const echo = /** @type {any} */ (echoFor('好', 's1', false, []));
  assert.equal(withEcho([said('好', 'session')], echo, 's1').done, false);
});

test('能操作的场所会话（核心 VL-4）：主人在界面上说的话记成平台上认出是主人的那个人（external、owner），交回来了照样换掉先画的那句', () => {
  const said = (/** @type {any} */ speaker) => ({ type: 'user', text: '再说一段长的', speaker });
  const echo = echoFor('再说一段长的', 'live', false, []);
  const back = [said({ kind: 'external', name: 'shorin', owner: true })];
  assert.equal(withEcho(back, echo, 'live').done, true, '原来只认 person，先画的那句一直挂着（2026-12-17 直播会话）');
  // 平台上别人说了一字不差的话不算交回来
  assert.equal(withEcho([said({ kind: 'external', name: '路人' })], echo, 'live').done, false);
});
