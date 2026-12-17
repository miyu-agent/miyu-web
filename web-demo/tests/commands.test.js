// @ts-check
//! 斜杠命令怎么认、怎么筛（蓝图 `web.md`「斜杠命令」「命令列表」，照 TUI 演示 `commands.rs`、`menu.rs` 的测试）：
//! 像不像命令名、带参数的、别名、先前缀后包含、`Esc` 关掉以后字变了才再开、撤销放回框里的那句。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { typed, menuTyped, filter, find, read, Menu, keptAttachments, revertedEntries, talkAfterRefusal, refusalText, contextMin, baseName, dirName, compactLineArg, lineOutOfRange, pinnedLine, undoQueued, interjects, forVenue } from '../src/model/commands.js';
import { readFileSync } from 'node:fs';

const res = loadRes();
const list = res.commands.commands;
const names = (specs) => specs.map((s) => s.name);

test('出厂的清单照蓝图：去掉 /icons、/exit，加 /clear、/stop（O-6，2026-10-07）、/recap、/language、/redo、/edit（/settings、/config、/pkg 由软件包 settings 登记）；/compact、/sessions（带着搜的词，2026-10-02）、/language、/model 带参数；每条都是真的，各有各的做法（/model 2026-10-01 起是真的；假命令 2026-10-07 删了，/help 做成真的）', () => {
  assert.deepEqual(names(list), ['undo', 'restore', 'redo', 'edit', 'compact', 'clear', 'stop', 'recap', 'new', 'delete', 'sessions', 'rename', 'language', 'model', 'context', 'compact-line', 'status', 'copy', 'help']);
  assert.deepEqual(list.filter((s) => s.args).map((s) => s.name), ['compact', 'sessions', 'rename', 'language', 'model', 'context', 'compact-line'], '/context 带数值设会话上限（W-1129）；/compact-line 带数（W-1163）');
  const runs = Object.fromEntries(list.map((s) => [s.name, s.run]));
  assert.deepEqual(runs, { undo: 'revert', restore: 'unrevert', redo: 'redo', edit: 'edit', compact: 'compact', clear: 'clear', stop: 'stop', recap: 'recap', new: 'new', delete: 'delete', sessions: 'sessions', rename: 'rename', context: 'context', 'compact-line': 'compact_line', status: 'status', copy: 'copy',
    language: 'language', model: 'model', help: 'help' });
  assert.deepEqual(find(list, 'resume')?.name, 'sessions', '2026-10-02：/sessions 加 /resume 别名');
});

test('像命令名的才算：英文字母打头，只有字母、数字、-、_；刚打一个 / 也算；路径、中文不算', () => {
  assert.equal(typed('/undo'), 'undo');
  assert.equal(typed('/'), '');
  assert.equal(typed('/home/me/a.txt'), null);
  assert.equal(typed('undo'), null);
  assert.equal(typed('/你吃了吗'), null);
  assert.equal(typed('/1st'), null);
  assert.equal(typed('/foo-bar_2'), 'foo-bar_2');
  assert.equal(typed('/foo 带参数'), 'foo');
  assert.equal(typed(''), null);
});

test('列表开不开：名字后面打了空格就收起（名字打全了）', () => {
  assert.equal(menuTyped('/comp'), 'comp');
  assert.equal(menuTyped('/'), '');
  assert.equal(menuTyped('/compact '), null);
  assert.equal(menuTyped('/compact 重点'), null);
  assert.equal(menuTyped('/你吃了吗'), null);
  assert.equal(menuTyped('/ compact'), null, '名字要紧挨着 /');
  assert.equal(menuTyped('/undo\n'), null, '换行也是空白');
});

test('回车时这一行是什么：命令带着参数；列表里没有的名字交外面（会话里问核心）；别的照普通的话发', () => {
  const r = read(list, '/compact 重点保留 数据库设计');
  assert.equal(r.kind, 'command');
  assert.equal(r.spec?.name, 'compact');
  assert.equal(r.words, '重点保留 数据库设计');
  assert.deepEqual([read(list, '/compact').kind, read(list, '/compact').words], ['command', null]);
  assert.equal(read(list, '/compact   ').words, null, '只有空白：没写');
  assert.equal(read(list, '/undo').spec?.name, 'undo');
  assert.equal(read(list, '/rewind').spec?.name, 'undo', '别名一样执行');
  assert.equal(read(list, '/resume').spec?.name, 'sessions', '别名一样执行（2026-10-02）');
  assert.equal(read(list, '/new 一个话题').kind, 'talk', '不带参数的命令后面跟了字：一句话');
  assert.deepEqual(read(list, '/etc 目录是干什么的'), { kind: 'unlisted', name: 'etc', words: '目录是干什么的' }, '核心不认的外面照话发');
  assert.deepEqual(read(list, '/nosuch'), { kind: 'unlisted', name: 'nosuch', words: null });
  assert.deepEqual(read(list, '/nosuch   '), { kind: 'unlisted', name: 'nosuch', words: null }, '只有空白：没写');
  assert.equal(read(list, '/').kind, 'unknown');
  assert.equal(read(list, '你好').kind, 'talk');
  assert.equal(read(list, '/你吃了吗').kind, 'talk');
  assert.equal(read(list, '/home/me/a.txt').kind, 'talk');
  assert.equal(read(list, '/ compact').kind, 'talk', '名字要紧挨着 /');
});

test('边打边筛：名字（或别名）开头的排前面，含着的排后面，各照清单的先后；不分大小写', () => {
  assert.deepEqual(names(filter(list, 're')), ['undo', 'restore', 'redo', 'clear', 'recap', 'sessions', 'rename'], 'rewind、reset（别名）、restore、redo、recap、resume（别名）、rename 开头');
  assert.deepEqual(names(filter(list, 'e')), ['edit', 'undo', 'restore', 'redo', 'clear', 'recap', 'new', 'delete', 'sessions', 'rename', 'language', 'model',
    'context', 'compact-line', 'help'], 'e 开头的只有 /edit，排前面；别的都是含着的，照清单的先后');
  assert.deepEqual(names(filter(list, 'rew')), ['undo'], '筛的时候别名也算，列表里写正名');
  assert.deepEqual(names(filter(list, 'T')), ['restore', 'edit', 'compact', 'clear', 'stop', 'delete', 'context', 'compact-line', 'status']);
  assert.equal(filter(list, '').length, list.length, '刚打一个 /：全部');
  assert.deepEqual(filter(list, 'zzz'), []);
});

test('名字或别名正好对上的那一条；/redo 是重做（原来恢复撤销的旧名字，现在照 TUI 是 session.redo）', () => {
  assert.equal(find(list, 'restore')?.run, 'unrevert');
  assert.equal(find(list, 'rewind')?.run, 'revert');
  assert.equal(find(list, 'redo')?.run, 'redo');
  assert.equal(find(list, 'resume')?.name, 'sessions', '2026-10-02：/resume 别名');
  assert.equal(find(list, ''), null);
});

test('列表：字变了选中回到第一条；上下到头就停', () => {
  const m = new Menu();
  assert.equal(m.sync('/', list).length, list.length);
  m.step(true, list.length);
  m.step(true, list.length);
  assert.equal(m.selected, 2);
  m.step(false, list.length);
  m.step(false, list.length);
  m.step(false, list.length);
  assert.equal(m.selected, 0, '到头就停');
  for (let i = 0; i < 30; i++) m.step(true, list.length);
  assert.equal(m.selected, list.length - 1);
  m.sync('/t', list);
  assert.equal(m.selected, 0, '字变了回到第一条');
});

test('列表：Esc 关掉以后，字变了才再打开；删掉 / 再打一个照常打开', () => {
  const m = new Menu();
  assert.ok(m.sync('/u', list).length > 0);
  m.dismiss('/u');
  assert.deepEqual(m.sync('/u', list), []);
  assert.ok(m.sync('/un', list).length > 0);
  m.dismiss('/un');
  assert.deepEqual(m.sync('', list), []);
  assert.ok(m.sync('/', list).length > 0, '不是命令了再打 /：照常打开');
  assert.deepEqual(m.sync('/compact ', list), [], '打了空格收起');
  assert.deepEqual(m.sync('/zzz', list), [], '一条都没有不开');
});

test('撤掉的那一句带的附件回到框里：照条目的附件换成附件包的样子，大小照输入历史，查不到是 null，没名字的照种类起一个', () => {
  const said = { id: 'm41', kind: 'user', text: '看看这两张', turn: 42, attachments: [
    { kind: 'image', blob: 'b1', media_type: 'image/png', width: 10, height: 10 },
    { kind: 'file', blob: 'b2', media_type: 'application/pdf', name: '报告.pdf' },
  ] };
  const history = [{ sent: '看看这两张', parts: { attachments: [{ blob: 'b2', name: '报告.pdf', media_type: 'application/pdf', size: 2048 }] } }];
  assert.deepEqual(keptAttachments(said, history), [
    { blob: 'b1', name: 'image.png', media_type: 'image/png', size: null },
    { blob: 'b2', name: '报告.pdf', media_type: 'application/pdf', size: 2048 },
  ]);
  assert.deepEqual(keptAttachments({ attachments: [{ kind: 'image', blob: 'b3', media_type: 'image/svg+xml' }] }, []), [{ blob: 'b3', name: 'image.svg', media_type: 'image/svg+xml', size: null }]);
  assert.deepEqual(keptAttachments({}, []), [], '不带附件的');
});

test('撤掉、要放回框里的那几句（核心 UN-2）：只撤一句的照 turn.reverted 的 messages 找，撤整轮的照旁白里最早那一轮的第一句', () => {
  const list = [
    { id: 'm10', kind: 'user', text: '开头那句', turn: 10 },
    { id: 'b11', kind: 'reply', turn: 10 },
    { id: 'm14', kind: 'user', text: '中途说的', turn: 10 },
    { id: 'm15', kind: 'user', text: '一起带上的', turn: 10 },
    { id: 'm16', kind: 'user', text: '别处来的', turn: 10, from: { name: 'x' } },
    { id: 'n20', kind: 'notice', what: 'reverted', turns: [10] },
  ];
  const point = [{ seq: 20, kind: 'turn.reverted', body: { turns: [10], from: 14, messages: [14, 15, 16] } }];
  assert.deepEqual(revertedEntries(list, point).map((e) => e.text), ['中途说的', '一起带上的'], '别处来的不放回');
  assert.deepEqual(revertedEntries(list, [{ seq: 20, kind: 'turn.reverted', body: { turns: [10] } }]).map((e) => e.text), ['开头那句'], '撤整轮的');
  assert.deepEqual(revertedEntries(list, undefined).map((e) => e.text), ['开头那句'], '回应里没有事件的照旁白');
  assert.deepEqual(revertedEntries([], []), []);
});

test('核心认的命令（command.catalog）：写成交给核心的命令，带参数的照提示；和网页自己的撞名、撞别名的不要，接在后面', async () => {
  const { coreSpecs, mergeSpecs } = await import('../src/model/commands.js');
  const core = coreSpecs([
    { name: 'clear', aliases: ['reset'], summary: '清空上下文' },
    { name: 'remember', aliases: [], summary: '记一条记忆', argument: '<内容>' },
    { name: 'wipe', aliases: ['reset'], summary: '撞了网页的别名' },
  ]);
  assert.deepEqual(core[1], { name: 'remember', aliases: [], summary: '记一条记忆', run: 'core', args: true, argument: '<内容>' });
  const local = [{ name: 'clear', aliases: ['reset'], summary: '网页的清空', run: 'clear' }, { name: 'help', summary: '帮助', run: 'help' }];
  assert.deepEqual(mergeSpecs(local, core).map((s) => `${s.name}:${s.run}`), ['clear:clear', 'help:help', 'remember:core']);
  // 同名的说明照核心清单（2026-11-13 主人验收 1113），核心没列的照网页自己的
  const merged = mergeSpecs(local, core);
  assert.equal(merged[0].summary, '清空上下文');
  assert.equal(merged[1].summary, '帮助');
});

test('空会话里打了核心认的命令（要造好的会话才能用）：不当话发出去，交 later；别的照旧（2026-10-10）', () => {
  const later = new Set(['remember', 'dream', 'memo', 'reset']);
  assert.equal(read(list, '/remember 我喜欢猫', later).kind, 'later', '带着内容的也不发');
  assert.equal(read(list, '/remember', later).kind, 'later');
  assert.equal(read(list, '/Dream', later).kind, 'later', '不分大小写');
  assert.equal(read(list, '/memo', later).kind, 'later', '别名一样');
  assert.equal(read(list, '/reset', later).kind, 'command', '网页自己也有的（/clear 的别名）照网页的，它自己管空会话怎么说');
  assert.equal(read(list, '/etc 目录是干什么的', later).kind, 'unlisted', '不是核心的照旧交外面');
  assert.equal(read(list, '/nosuch', later).kind, 'unlisted');
  assert.equal(read(list, '/compact 重点', later).kind, 'command', '网页自己的照旧执行');
});

test('空会话里打 /loop <话>（opens_session）：交外面先开会话；不带字的、别的核心命令照旧要等会话（2026-10-27）', () => {
  const later = new Set(['loop', 'remember']);
  const opens = new Set(res.commands.opens_session);
  assert.deepEqual([...opens], ['loop']);
  assert.deepEqual(read(list, '/loop 5m 看看 CI', later, opens), { kind: 'unlisted', name: 'loop', words: '5m 看看 CI', opens: true });
  assert.equal(read(list, '/Loop 5m 看看 CI', later, opens).kind, 'unlisted', '不分大小写');
  assert.equal(read(list, '/loop', later, opens).kind, 'later', '不带字的看不了，照旧');
  assert.equal(read(list, '/remember 喜欢猫', later, opens).kind, 'later');
});

test('列表里没有的命令被核心拒了：只有认不出、带着字的照话发；数字码一样的别的拒绝不发（2026-10-12）', () => {
  assert.equal(talkAfterRefusal('unknown_command', '目录是干什么的'), true);
  assert.equal(talkAfterRefusal('unknown_command', null), false, '不带字的写拒绝那一句');
  assert.equal(talkAfterRefusal('memory_unavailable', '喜欢猫'), false, '没开记忆的会话里的 /remember 内容不发给她');
  assert.equal(talkAfterRefusal(null, '喜欢猫'), false);
});

test('拒绝写什么：有 why 的写 why；扩展的命令答了错（command_failed，核心 X-14 下）两行：拒绝的话、扩展的原话', () => {
  assert.equal(refusalText({ message: '命令不可用。', reason: 'command_not_allowed', data: { why: '这个预设关了 /review' } }), '这个预设关了 /review');
  assert.equal(refusalText({ message: '命令执行失败。', reason: 'command_failed', data: { why: 'token expired' } }), '命令执行失败。\ntoken expired');
  assert.equal(refusalText({ message: '命令暂时不可用。', reason: 'command_unavailable', data: null }), '命令暂时不可用。');
  assert.equal(refusalText(new Error('断了')), '断了');
});

test('有几种写法的命令（核心 O-6 四补的 usage）：只收它自己的写法，帮助里一行一种；没有 usage 的照旧', async () => {
  const { coreSpecs } = await import('../src/model/commands.js');
  const [looped, dream] = coreSpecs([
    { name: 'loop', summary: '循环执行', argument: '[<间隔>] <内容> | off', usage: [
      { form: '/loop <间隔> <内容>', summary: '每隔一段时间' }, { form: '/loop <内容>', summary: '由 AI 定' },
      { form: '/loop off', summary: '停' }, { form: '/other', summary: '不是它的不要' }, { summary: '没写法的不要' },
    ] },
    { name: 'dream', summary: '整理记忆' },
  ]);
  assert.deepEqual(looped.usage?.map((u) => u.form), ['/loop <间隔> <内容>', '/loop <内容>', '/loop off']);
  assert.equal(looped.argument, '[<间隔>] <内容> | off');
  assert.equal(dream.usage, undefined, '没有 usage 的照旧');
});

test('空会话里列着的核心的命令（later）：带着字、开会话的先开会话再交核心；只打名字的提示写上内容，固定写法照核心「没有」的那一句；别的提示开了会话才能用', async () => {
  const { coreSpecs, read } = await import('../src/model/commands.js');
  const list = coreSpecs([
    { name: 'loop', summary: '循环执行', argument: '[<间隔>] <内容> | off', usage: [{ form: '/loop <间隔> <内容>', summary: '每隔一段时间' }, { form: '/loop <内容>', summary: '由 AI 定' }, { form: '/loop off', summary: '停' }] },
    { name: 'dream', summary: '整理记忆' },
  ]).map((s) => ({ ...s, later: true }));
  const opens = new Set(['loop']);
  assert.deepEqual(read(list, '/loop 写完文档', new Set(), opens), { kind: 'unlisted', name: 'loop', words: '写完文档', opens: true });
  assert.equal(read(list, '/loop', new Set(), opens).kind, 'needs_words', '只打 /loop：提示写上内容，不开会话');
  assert.equal(read(list, '/loop off', new Set(), opens, new Set(['loop'])).kind, 'empty_fixed', '固定写法照核心「没有」的那一句，不为它白开一个会话');
  assert.deepEqual(read(list, '/loop off 以后再说', new Set(), opens).kind, 'unlisted', '话里带着固定写法的字的照话');
  assert.deepEqual(read(list, '/dream', new Set(), opens), { kind: 'later', name: 'dream', words: null });
  assert.deepEqual(read(list, '/dream 现在', new Set(), opens), { kind: 'later', name: 'dream', words: '现在' });
});

test('空会话里打 /loop（核心 J-2）：带着话的先开会话；只打 /loop 提示写上要说的话；/loop off 照核心「这个会话没有循环。」，不开会话（2026-10-27 项目主人）', async () => {
  const { coreSpecs } = await import('../src/model/commands.js');
  const list = coreSpecs([
    { name: 'loop', summary: '循环执行', argument: '[<间隔>] <内容> | off', usage: [{ form: '/loop <间隔> <内容>', summary: '每隔一段时间' }, { form: '/loop <内容>', summary: '由 AI 定' }, { form: '/loop off', summary: '停' }] },
  ]).map((s) => ({ ...s, later: true }));
  const opens = new Set(res.commands.opens_session);
  const nones = new Set(res.commands.empty_none);
  assert.deepEqual(read(list, '/loop 5m 看一下邮件', new Set(), opens, nones), { kind: 'unlisted', name: 'loop', words: '5m 看一下邮件', opens: true });
  assert.equal(read(list, '/loop 看一下邮件', new Set(), opens, nones).kind, 'unlisted');
  assert.equal(read(list, '/loop', new Set(), opens, nones).kind, 'needs_words');
  assert.equal(read(list, '/loop off', new Set(), opens, nones).kind, 'empty_fixed');
});

test('核心目录里没有的（BS-1 下下：包没装就没有它带的命令）：照列表里没有的名字交外面，不带 opens，空会话里不为它先开会话', () => {
  const opens = new Set(res.commands.opens_session);
  const nones = new Set(res.commands.empty_none);
  const got = read([], '/loop 5m 看邮件', new Set(), opens, nones);
  assert.deepEqual(got, { kind: 'unlisted', name: 'loop', words: '5m 看邮件' });
});

test('空会话里照「没有」说的（/loop 的固定写法）：网页照抄的那一份和核心资源的一字不差', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = process.env.MIYU_RESOURCES;
  assert.ok(dir, '没设 MIYU_RESOURCES');
  for (const lang of ['zh', 'en', 'ja']) {
    const core = JSON.parse(readFileSync(join(/** @type {string} */ (dir), 'core', 'human', `${lang}.json`), 'utf8')).said;
    const web = JSON.parse(readFileSync(new URL(`../resources/text/${lang}.json`, import.meta.url), 'utf8')).commands.empty_fixed;
    // /loop（核心 J-2）比 CI 钉的核心新：钉的那份核心还没有这一句的不比
    if (core['commands/loop-none'] !== undefined) assert.equal(web.loop, core['commands/loop-none'], lang);
    assert.deepEqual(Object.keys(web).sort(), [...res.commands.empty_none].sort(), 'empty_none 里的每一条都有一句');
  }
});

test('MCP 服务的提示词做成的命令（核心 X-39）：名字中间可以有一个 `:`，正在打的 `/github:` 也算；两个 `:`、`:` 打头的不算', () => {
  assert.equal(typed('/github:review-pr 123'), 'github:review-pr');
  assert.equal(typed('/github:'), 'github:');
  assert.equal(menuTyped('/github:rev'), 'github:rev');
  assert.equal(typed('/a:b:c'), null);
  assert.equal(typed('/:x'), null);
  assert.equal(typed('/http://x'), null);
  assert.deepEqual(read([], '/github:review-pr 123'), { kind: 'unlisted', name: 'github:review-pr', words: '123' }, '列表里没有的交外面（会话里问核心）');
  assert.deepEqual(read([], '/github: 你好'), { kind: 'unlisted', name: 'github:', words: '你好' }, '`:` 结尾的回车时也算命令、交核心（同终端：不把打一半的命令当话发）');
  const spec = { name: 'github:review-pr', summary: '', args: true };
  assert.deepEqual(read([spec], '/github:review-pr 123'), { kind: 'command', spec, words: '123' });
});

test('能点名用的技能（核心 PT-2下 command.catalog 的 skill: true）：名字后面接的字交给技能当参数，不当话发', async () => {
  const { coreSpecs } = await import('../src/model/commands.js');
  const list = coreSpecs([{ name: 'pdf', aliases: [], summary: '读 PDF', skill: true }, { name: 'dream', summary: '整理记忆' }]);
  assert.equal(list[0].args, true);
  assert.deepEqual(read(list, '/pdf 把这份合同摘要一下'), { kind: 'command', spec: list[0], words: '把这份合同摘要一下' });
  assert.deepEqual(read(list, '/pdf'), { kind: 'command', spec: list[0], words: null });
  // 不是技能、没写参数的照旧：带了字的当话
  assert.equal(list[1].args, false);
  assert.equal(read(list, '/dream 随便').kind, 'talk');
});

test('/context <数值> 设得太小（核心 CTX-1：bad_params、data.field 是 context、data.min，W-1129）：认出最少要多少；别的拒绝不认', () => {
  assert.equal(contextMin({ reason: 'bad_params', data: { field: 'context', min: 23000 } }), 23000);
  assert.equal(contextMin({ reason: 'bad_params', data: { field: 'model' } }), null);
  assert.equal(contextMin({ reason: 'stopped' }), null);
  assert.equal(contextMin(null), null);
});

test('/rename 不带名字时 session.retitle 拒 bad_params 是「没东西可起」，别的拒绝照原话（核心 TT-1，W-1157）', async () => {
  const { nothingToTitle } = await import('../src/model/commands.js');
  assert.equal(nothingToTitle({ reason: 'bad_params' }), true);
  assert.equal(nothingToTitle({ reason: 'session_not_found' }), false);
  assert.equal(nothingToTitle(null), false);
  const rename = list.find((s) => s.name === 'rename');
  assert.match(JSON.stringify(rename), /不带名字/, '说明写清两种用法');
});

test('/rename 后面写的什么：不带字（交来的是 null）重起，- 去掉标题，别的照改（2026-11-13 主人 1113 初验：words is null）', async () => {
  const { renameArg } = await import('../src/model/commands.js');
  assert.deepEqual(renameArg(null), { kind: 'retitle' });
  assert.deepEqual(renameArg(undefined), { kind: 'retitle' });
  assert.deepEqual(renameArg('   '), { kind: 'retitle' });
  assert.deepEqual(renameArg(' - '), { kind: 'clear' });
  assert.deepEqual(renameArg(' 新标题 '), { kind: 'set', title: '新标题' });
  assert.deepEqual(renameArg('-x'), { kind: 'set', title: '-x' });
});

test('撤掉的那一句里只给路径的附件（核心 AT-1，没有 blob）：放回框里还是只给路径的；有内容的知道原来路径的照带', async () => {
  const said = { id: 'm7', kind: 'user', text: '剪一下', attachments: [
    { kind: 'file', path: '/home/a/Movies/录像.mp4', name: '录像.mp4', size: 3_000_000_000, path_only: true },
    { path: 'D:\\v\\b.mkv' },
    { kind: 'file', blob: 'b2', media_type: 'text/markdown', name: '说明.md', path: '/home/a/说明.md' },
  ] };
  assert.deepEqual(keptAttachments(said, []), [
    { path: '/home/a/Movies/录像.mp4', name: '录像.mp4', size: 3_000_000_000, media_type: '', path_only: true },
    { path: 'D:\\v\\b.mkv', name: 'b.mkv', size: null, media_type: '', path_only: true },
    { blob: 'b2', name: '说明.md', media_type: 'text/markdown', size: null, path: '/home/a/说明.md' },
  ]);
  // 条目画成你的话：只给路径的带着路径、大小和 path_only，有内容的不带 path_only
  const { itemsOf } = await import('../src/model/entries.js');
  const user = itemsOf([said], { state: 'idle' }).items.find((it) => it.type === 'user');
  assert.deepEqual(user.attachments.map((x) => [x.path ?? null, x.path_only ?? false, x.size ?? null, x.blob ?? null]), [
    ['/home/a/Movies/录像.mp4', true, 3_000_000_000, null],
    ['D:\\v\\b.mkv', true, null, null],
    ['/home/a/说明.md', false, null, 'b2'],
  ]);
});

test('路径的最后一段、所在的文件夹：两种分隔符都认', () => {
  assert.equal(baseName('/home/a/Movies/录像.mp4'), '录像.mp4');
  assert.equal(baseName('C:\\Users\\a\\v.mp4'), 'v.mp4');
  assert.equal(baseName(''), 'file');
  assert.equal(dirName('/home/a/Movies/录像.mp4'), '/home/a/Movies');
  assert.equal(dirName('C:\\Users\\a\\v.mp4'), 'C:\\Users\\a');
  assert.equal(dirName('/a.txt'), '/');
  assert.equal(dirName('a.txt'), 'a.txt');
});

test('/compact-line 后面写的（核心 CT-1，W-1163）：空的看、off 回到跟着设置、整数（可带 %）设，别的写法不对；超范围的拒绝认得出；会话钉的照 view.status 顶层的百分数', () => {
  assert.deepEqual(compactLineArg(''), { kind: 'show' });
  assert.deepEqual(compactLineArg('  '), { kind: 'show' });
  assert.deepEqual(compactLineArg('OFF'), { kind: 'off' });
  assert.deepEqual(compactLineArg('70'), { kind: 'set', value: 70 });
  assert.deepEqual(compactLineArg('70%'), { kind: 'set', value: 70 }, '带百分号也认');
  assert.deepEqual(compactLineArg('120'), { kind: 'set', value: 120 }, '范围交给核心查');
  for (const bad of ['7.5', 'abc', '-3', '70 80', '1000']) assert.deepEqual(compactLineArg(bad), { kind: 'bad' }, bad);
  assert.equal(lineOutOfRange({ reason: 'bad_params', data: { field: 'compaction_line' } }), true);
  assert.equal(lineOutOfRange({ reason: 'bad_params', data: { field: 'context', min: 4096 } }), false);
  assert.equal(lineOutOfRange({ reason: 'session_not_found' }), false);
  assert.equal(pinnedLine({ compaction_line: 70, context: { compaction_line: 89600 } }), 70, '顶层的是百分数');
  assert.equal(pinnedLine({ context: { compaction_line: 89600 } }), null, '只有生效的 token 数、没钉的不算');
  assert.equal(pinnedLine(null), null);
  const spec = list.find((s) => s.name === 'compact-line');
  assert.equal(spec?.run, 'compact_line');
  assert.match(JSON.stringify(spec?.summary), /off/);
});

test('提示里的回执（W-1211；2026-11-17 核心实测：长的回执被截成「…(pa…」）：整句的折行不截、长的多停一会儿（最多 4 倍）；别的一行照旧截', async () => {
  const { noticeShape } = await import('../src/model/commands.js');
  const long = '这个会话没有人格，有好几个人格能用：回声（默认），缪斯（自建）。先用 /persona 选一个再用这条命令。'.repeat(2);
  assert.deepEqual(noticeShape('已复制', false), { wrap: false, span: 1 });
  assert.deepEqual(noticeShape('已复制', true), { wrap: true, span: 1 });
  assert.deepEqual(noticeShape(long, true), { wrap: true, span: 2 });
  assert.deepEqual(noticeShape(long.repeat(5), true), { wrap: true, span: 4 });
  assert.deepEqual(noticeShape(long, false), { wrap: false, span: 1 }, '不是整句的照旧一行截掉');
  assert.deepEqual(noticeShape('a\nb\nc', false), { wrap: true, span: 3 }, '好几行的照旧折行');
});

test('/undo 撤排着的：你发的里最新的那句，别处来的不撤（WD-2）', () => {
  assert.equal(undoQueued([{ seq: 7, own: false }, { seq: 8, own: true }, { seq: 9, own: false }]), 8, '别处来的排在后面也撤你的');
  assert.equal(undoQueued([{ seq: 7, own: false }]), null, '只有别处来的：撤上一轮');
  assert.equal(undoQueued([]), null);
});

test('Ctrl+Enter 在回答时打断的条件（照 TUI）：这一下发出去了，或者自己还有排着的；别处来的排着的不算', () => {
  assert.equal(interjects(true, []), true, '框里的字刚发出去');
  assert.equal(interjects(false, [{ own: true }]), true, '框空着、自己还有排着的');
  assert.equal(interjects(false, [{}]), true, '没写 own 的当自己的（同 undoQueued）');
  assert.equal(interjects(false, [{ own: false }]), false, '只有别处来的排着');
  assert.equal(interjects(false, []), false, '框空着、什么都没排着：不做事');
});

test('平台会话（listed_by）里网页自己碰会话的命令只在核心给这个会话的目录里有同名时列（2026-12-17 主人定）', () => {
  const local = [{ name: 'new', summary: '', run: 'new' }, { name: 'undo', session: true, summary: '', run: 'revert' },
    { name: 'stop', session: true, summary: '', run: 'stop' }, { name: 'help', summary: '', run: 'help' }];
  const core = [{ name: 'stop', summary: '', run: 'core' }, { name: 'remember', aliases: ['rem'], summary: '', run: 'core' }];
  assert.deepEqual(forVenue(local, core, true).map((s) => s.name), ['new', 'stop', 'help'], '/undo 核心目录里没有：不列');
  assert.deepEqual(forVenue(local, core, false).map((s) => s.name), ['new', 'undo', 'stop', 'help'], '本机会话照旧全列');
  assert.deepEqual(forVenue([{ name: 'rem', session: true, summary: '', run: 'x' }], core, true).map((s) => s.name), ['rem'], '别名对得上也算');
  // 出厂的 commands.json 里碰会话的几条都标了 session
  const tagged = JSON.parse(readFileSync(new URL('../resources/commands.json', import.meta.url), 'utf8')).commands.filter((/** @type {any} */ c) => c.session).map((/** @type {any} */ c) => c.name);
  for (const name of ['undo', 'edit', 'clear', 'rename', 'delete', 'model']) assert.ok(tagged.includes(name), name);
  for (const name of ['new', 'sessions', 'language', 'help']) assert.ok(!tagged.includes(name), name);
});
