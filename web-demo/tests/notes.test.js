// @ts-check
//! 正文里不是你说的、不挂在她头下的几样（蓝图 `web.md`「不是你说的话」，收尾那一行的出错写法）：谁说的、出错那一句。
//! 旁白（压缩、清空、后台任务、换了模型……）照条目画的见 `entries.test.js`。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { failureText, speakerOf, workspaceText, waitSpan } from '../src/model/notes.js';

loadRes();

const CHILD = '0199a000-0000-7000-8000-000000000002';
const PARENT = '0199a000-0000-7000-8000-0000000000ff';

test('谁说的：你的、别的账号的、子代理发给她的（标题照派它的那次）、派它的会话、别的会话、别的 harness、平台上的人', () => {
  const jobs = new Map([['j2', { what: 'agent', title: '查文档', session: CHILD, command: null }]]);
  const of = (by) => speakerOf(by, jobs, PARENT);
  assert.deepEqual(of({ kind: 'person' }), { kind: 'person', name: '' });
  assert.deepEqual(of({ kind: 'person', via: 'qq' }), { kind: 'person', name: '' }, '私聊认出的带 via，照样是你');
  assert.deepEqual(of({ kind: 'session', id: CHILD }), { kind: 'agent', name: '子代理 · 查文档' });
  assert.equal(of({ kind: 'session', id: PARENT }).kind, 'parent');
  assert.match(of({ kind: 'session', id: '0199a000-0000-7000-8000-00000000abcd' }).name, /0000abcd/);
  assert.deepEqual(of({ kind: 'harness', name: 'claude-code' }), { kind: 'harness', name: 'claude-code · 外部 agent' });
  assert.deepEqual(of({ kind: 'external', platform: 'qq' }), { kind: 'external', name: '外部' });
});

test('场所里的人（核心 VW-2：from 多一格 name，venue.name）：写「昵称（qq:号）」，管理员接「 · 管理员」；没名字的写号，号也没有的照旧「外部」', () => {
  const of = (by) => speakerOf(by, new Map(), null);
  const venue = 'qq:group:960101';
  assert.deepEqual(of({ kind: 'external', venue, id: 'qq:20001', role: 'member', name: '阿杰' }), { kind: 'external', name: '阿杰（qq:20001）' });
  assert.deepEqual(of({ kind: 'external', venue, id: 'qq:20002', role: 'manager', name: '小美' }), { kind: 'external', name: '小美（qq:20002） · 管理员' });
  assert.deepEqual(of({ kind: 'external', venue, id: 'qq:20003' }), { kind: 'external', name: 'qq:20003' }, '没写名字的写号');
  assert.deepEqual(of({ kind: 'external', venue, id: 'qq:20003', name: '  ' }), { kind: 'external', name: 'qq:20003' }, '空白的名字当没有');
  // 名字不可信：原样当字交出去，画的时候照字放（`h` 写 textContent），不当标签
  assert.equal(of({ kind: 'external', venue, id: 'qq:1', name: '<b>x</b>' }).name, '<b>x</b>（qq:1）');
});

test('场所里认出是主人的（by.owner，2026-12-17 主人看直播会话：「shorin（live:owner）」看着奇怪）：只写名字，没名字的写「主人」', () => {
  const of = (by) => speakerOf(by, new Map(), null);
  const venue = 'live:260445';
  assert.deepEqual(of({ kind: 'external', venue, id: 'live:owner', owner: true, name: 'shorin' }), { kind: 'external', name: 'shorin', owner: true });
  assert.deepEqual(of({ kind: 'external', venue, id: 'live:owner', owner: true }), { kind: 'external', name: '主人', owner: true }, '没名字的不写号');
  assert.deepEqual(of({ kind: 'external', venue: 'qq:group:1', id: 'qq:10001', owner: true, role: 'manager', name: 'shorin' }), { kind: 'external', name: 'shorin · 管理员', owner: true });
  assert.deepEqual(of({ kind: 'external', venue, id: 'live:fan', owner: false, name: '路人' }), { kind: 'external', name: '路人（live:fan）' }, '别人照旧带号');
});

test('模型连上了却一直不出字（核心 YC-3 的 stalled，W-1138）：写「模型没有响应」，原话接在后面', () => {
  assert.equal(failureText({ class: 'stalled', message: '空闲超时：180 秒没有收到新的内容' }), '模型没有响应：空闲超时：180 秒没有收到新的内容');
  assert.equal(failureText({ class: 'stalled' }), '模型没有响应');
});

test('定时任务、循环交进来的（核心 J-1 上、J-2）：人建的写「定时任务 编号」，带 loop 的写「循环」，AI 挂的定时触发（核心 FX-21）写「定时触发」', () => {
  const of = (by) => speakerOf(by, new Map());
  assert.deepEqual(of({ kind: 'schedule', schedule: 't3', person: true }), { kind: 'schedule', name: '定时任务 t3' });
  assert.equal(of({ kind: 'schedule', schedule: 't4', loop: 'fixed' }).name, '循环');
  assert.equal(of({ kind: 'schedule', schedule: 't5', loop: 'dynamic' }).name, '循环');
  assert.equal(of({ kind: 'schedule', schedule: 't6' }).name, '定时触发');
  assert.equal(of({ kind: 'schedule', person: true }).name, '定时任务', '没写编号的不留空格');
});

test('出错那一句：402、404 加人话；内核自己查出来的写分类，有原话的接后面；没原话的写分类', () => {
  assert.equal(failureText({ class: 'other', message: 'no money', status: 402 }), '额度已用完：no money');
  // 一轮里连着写到输出上限（核心 3-10）：内核的分类，写人话
  assert.equal(failureText({ class: 'output_limit' }), '回复超过了输出上限');
  assert.equal(failureText({ class: 'other', message: 'model not found', status: 404 }), '未找到，请检查端点地址和模型名：model not found');
  assert.equal(failureText({ class: 'bad_stream', message: 'eof' }), '响应流异常：eof');
  assert.equal(failureText({ class: 'empty_reply', message: '' }), '响应为空');
  assert.equal(failureText({ class: 'auth', message: '' }), '认证失败');
  assert.equal(failureText({ class: 'no_model', message: 'models.chat is not set' }), '没有可用的模型：models.chat is not set', '没有可用的模型（8-6）是内核查出来的');
  assert.equal(failureText({ class: 'cooling', message: 'all candidates cooling: dev/m key 1 rate_limited until 10:05' }), '模型都在冷却：all candidates cooling: dev/m key 1 rate_limited until 10:05', '模型都在冷却（8-9）没发出去，也是内核查出来的');
});

test('额度用完（核心 Q-4 中的 quota）：不管状态码照 402 写，回 429 的也不写成请求受限；说了要等多久的接上', () => {
  assert.equal(failureText({ class: 'quota', message: 'insufficient_quota', status: 429 }), '额度已用完：insufficient_quota');
  assert.equal(failureText({ class: 'quota', message: '' }), '额度已用完');
  assert.equal(failureText({ class: 'quota', message: 'x', retry_after_ms: 3 * 3600_000 }), '额度已用完，约 3 小时后恢复：x');
  assert.equal(failureText({ class: 'rate_limited', message: 'slow', status: 429 }), '请求受限或额度不足，请稍后重试：slow', '别的分类照旧');
});

test('换了工作区那一行：换回会话自己的默认工作区写「默认工作区」，别的写路径（家目录写 ~），旧核心没给默认的照路径', () => {
  const def = '/home/a/.miyu/home/admin/workspace/0199a000-0000-7000-8000-000000000002';
  assert.equal(workspaceText(def, def, '/home/a'), '工作区切换：默认工作区');
  assert.equal(workspaceText('/home/a/src', def, '/home/a'), '工作区切换：~/src');
  assert.equal(workspaceText(def, null, '/home/a'), '工作区切换：~/.miyu/home/admin/workspace/0199a000-0000-7000-8000-000000000002');
});

test('说了还要等多久的（核心 3-5 四补 retry_after_ms）：429 写「约 N 小时后恢复」，别的接在人话后面；档位同终端', () => {
  assert.equal(failureText({ class: 'auth', status: 429, message: 'HTTP 429: Free usage limit reached.', retry_after_ms: 47137000 }), '请求受限或额度不足，约 13 小时后恢复：HTTP 429: Free usage limit reached.');
  assert.equal(failureText({ class: 'cooling', retry_after_ms: 90000, message: 'all candidates cooling' }), '模型都在冷却，约 2 分钟后恢复', '冷却的不接原话（同终端）');
  assert.equal(failureText({ class: 'other', status: 402, message: 'quota', retry_after_ms: 7_200_000 }), '额度已用完，约 2 小时后恢复：quota');
  assert.equal(failureText({ class: 'other', status: 429 }), '请求受限或额度不足，请稍后重试', '没说要等多久的照旧');
  assert.deepEqual(waitSpan(500), { n: 1, unit: 'seconds' });
  assert.deepEqual(waitSpan(59_400), { n: 60, unit: 'seconds' });
  assert.deepEqual(waitSpan(60_001), { n: 2, unit: 'minutes' });
  assert.deepEqual(waitSpan(3_600_000), { n: 1, unit: 'hours' });
  assert.deepEqual(waitSpan(5_400_000), { n: 2, unit: 'hours' });
  assert.deepEqual(waitSpan(86_400_000 * 2.4), { n: 2, unit: 'days' });
  assert.equal(waitSpan(0), null);
  assert.equal(waitSpan(undefined), null);
});
