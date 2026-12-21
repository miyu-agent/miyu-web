// @ts-check
//! 时间线上的字（蓝图 `web.md`「时间线」）：一步那一行照核心给的标题那一句（9-8），思考收着时的那一小段、在想时的窗口、命令写在
//! 下面的几行、点开的细节。收起那一行核心算好了（`entries.test.js`）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes, ms } from './support.js';
import { res } from '../src/util/res.js';
import { row, peek, messagePeek, thinkingTail, plainMarkdown, rollStart, commandLines, details, quiet, keepsHead, thoughtTitle } from '../src/model/words.js';

loadRes();

/** 造一步：没写的照做完了、没出错；`title` 是核心给的标题那一句。 */
function tool(name, args, more = {}) {
  return { key: name, kind: 'tool', name, args: JSON.stringify(args), parsed: args, state: 'done', status: 'ok', output: '', said: null, start: ms(0), end: ms(1), duration: null, title: null, ...more };
}
function thought(text, start = null, end = null, more = {}) {
  return { key: 'th', kind: 'thought', text, state: 'done', start, end, ...more };
}

test('思考：在想的写「正在思考」、整秒走表；想完「已思考」、用时一位小数；历史里不知道的不写用时', () => {
  const busy = row(thought('x', ms(3), null, { state: 'thinking' }));
  assert.deepEqual([busy.icon, busy.name, busy.timer, busy.took], ['atom', '正在思考', { since: ms(3), format: 'secs' }, null]);
  const done = row(thought('x', ms(0), ms(12.34)));
  assert.deepEqual([done.name, done.timer, done.took], ['已思考', null, '12.3s']);
  assert.equal(row(thought('x')).took, null);
});

test('执行命令里脚本调过工具的（核心 M-5 上）：那一行带最近那一个；别的工具、没调过的没有', () => {
  const title = { name: '执行命令', object: '批量' };
  const nested = { count: 2, last: { n: 2, name: 'memory_search', title: { name: '翻记忆' }, state: 'needs_approval' } };
  assert.deepEqual(row(tool('shell', { command: 'x' }, { title, nested })).nested, { text: '#2 翻记忆', tone: 'warn' });
  assert.equal(row(tool('shell', { command: 'x' }, { title })).nested, null);
  assert.equal(row(tool('read', { file_path: 'a' }, { title: { name: '读取' }, nested })).nested, undefined);
});

test('执行命令：图标 square-terminal（带外框），名字写核心标题里的短标题；用时照这一步的用时，在跑的走表', () => {
  const title = { name: '执行命令', object: '列目录' };
  const r = row(tool('shell', { command: 'ls -la', description: '列目录' }, { duration: 23, title }));
  assert.deepEqual([r.icon, r.name, r.subject, r.took, r.mono], ['square-terminal', '列目录', null, '23 ms', false]);
  assert.equal(row(tool('shell', { command: 'x' }, { duration: 1234, title })).took, '1.2 s');
  assert.equal(row(tool('shell', { command: 'x' }, { duration: 12_400, title })).took, '12 s');
  const running = row(tool('shell', { command: 'x' }, { state: 'running', status: null, start: ms(5), title }));
  assert.deepEqual([running.took, running.timer], [null, { since: ms(5), format: 'job' }]);
  // 被拒绝的没有用时
  assert.equal(row(tool('shell', { command: 'x' }, { status: 'denied', title })).took, null);
});

test('别的工具：名字、等宽的对象、结果那一句照核心的标题；核心没给标题的照显示名、工具名写，图标照工具', () => {
  const r = row(tool('read', { file_path: '/home/me/notes.md' }, { title: { name: '读取', object: '~/notes.md', said: '12 行' } }));
  assert.deepEqual([r.icon, r.name, r.subject, r.said, r.mono, r.took], ['file-text', '读取', '~/notes.md', '12 行', true, null]);
  assert.equal(row(tool('read', { file_path: '/tmp/x' }, { title: { name: '读取', object: '/tmp/x' } })).said, null, '没有结果那一句的不写');
  const via = row(tool('web_search', { query: 'Rust 1.90 release notes' }, { title: { name: '网络搜索', via: 'Exa', object: 'Rust 1.90 release notes', said: '8 条' } }));
  assert.deepEqual([via.name, via.subject, via.said], ['网络搜索（Exa）', 'Rust 1.90 release notes', '8 条'], '经谁做的写在名字后面的括号里（核心 3c40e3c3）');
  const unknown = row(tool('mystery_tool', { x: 1 }));
  assert.deepEqual([unknown.icon, unknown.name, unknown.subject], ['wrench', 'mystery_tool', null]);
  assert.equal(row(tool('read', {})).name, res.human.tools.read.name, '没给标题的照显示名');
  assert.equal(row(tool('grep', { pattern: 'todo' })).icon, 'search');
  assert.equal(row(tool('edit', { file_path: '/a' })).icon, 'square-pen');
});

test('出错的、被拒的：图标换成 circle-alert、整行红（被拒的写入不能看着像写成了，照 TUI）；打断的不算', () => {
  const r = row(tool('shell', { command: 'x' }, { status: 'error' }));
  assert.deepEqual([r.icon, r.failed], ['circle-alert', true]);
  const d = row(tool('write', { file_path: '/home/me/a.txt', content: 'x' }, { status: 'denied' }));
  assert.deepEqual([d.icon, d.failed], ['circle-alert', true]);
  assert.equal(row(tool('shell', { command: 'x' }, { status: 'cancelled' })).failed, false);
});

test('还在写参数：名字照核心的标题（「准备执行命令」这种），图标转圈，一位小数走表', () => {
  const r = row(tool('shell', null, { state: 'preparing', status: null, parsed: null, start: ms(2), title: { name: '准备执行命令' } }));
  assert.deepEqual([r.icon, r.name, r.timer], ['loader-circle', '准备执行命令', { since: ms(2), format: 'tenths' }]);
});

test('思考收着时的那一小段：最后 160 个字，空白压成一个空格，截了的打头写 …、不留半个英文词；在想时的窗口是最后 10 行', () => {
  const text = `开头  很长\n\n${'字'.repeat(200)}  结尾`;
  const p = peek(thought(text));
  assert.equal(p.length, 160);
  assert.ok(p.startsWith('…字') && p.endsWith('字 结尾'), '截掉了前面的打头写 …');
  assert.equal(peek(thought('  \n ')), '');
  assert.equal(peek(thought('想  好了')), '想 好了', '没截的不加 …');
  const english = peek(thought(`abc what${' y'.repeat(78)}`));
  assert.equal(english, `…${' y'.repeat(78).trimStart()}`, '截在 what 中间：留下的 hat 不要');
  const lines = Array.from({ length: 14 }, (_, i) => `第${i + 1}行`).join('\n');
  assert.deepEqual(thinkingTail(`\n${lines}\n`).split('\n'), Array.from({ length: 10 }, (_, i) => `第${i + 5}行`));
  assert.deepEqual(thinkingTail(lines, 3).split('\n'), ['第12行', '第13行', '第14行'], '要几行给几行');
});

test('思考那一行的一小段去掉 Markdown 记号（2026-10-29 思考照 Markdown 画）：加粗、反引号、标题、列表、引用拿掉，链接只留字', () => {
  assert.equal(plainMarkdown('## 先看结构\n**关键**是 `fs.list` 的 __path__'), '先看结构\n关键是 fs.list 的 path');
  assert.equal(plainMarkdown('- 第一步\n2. 第二步\n> 引用一句\n看 [文档](https://x.y/z) 和 ![图](a.png)'), '第一步\n第二步\n引用一句\n看 文档 和 图');
  assert.equal(plainMarkdown('a * b - c'), 'a * b - c', '行中间的星号、减号不动');
  assert.equal(peek({ kind: 'thought', text: '**结论**：用 `rollStart`' }), '结论：用 rollStart');
});

test('滚着的那几行从哪画起（2026-10-29）：末尾往回数几行，开头不切进代码块、表格、缩进的接续行；不早于上一次的开头', () => {
  const plain = Array.from({ length: 30 }, (_, i) => `第${i}行`).join('\n');
  assert.equal(plain.slice(rollStart(plain, 3)), '第27行\n第28行\n第29行');
  assert.equal(rollStart('只有两行\n第二行', 5), 0, '不够数的从头画');
  const fenced = ['开头', '```js', 'a()', 'b()', 'c()', '```', '收尾'].join('\n');
  assert.equal(fenced.slice(rollStart(fenced, 3)), '```js\na()\nb()\nc()\n```\n收尾', '切点在代码块里的退到围栏那一行');
  const table = ['前面', '| a | b |', '| - | - |', '| 1 | 2 |', '| 3 | 4 |'].join('\n');
  assert.equal(table.slice(rollStart(table, 2)), table, '表格行不做开头，退到表格前面那一行');
  const nested = ['一', '- 项', '  接着写', '  再接着'].join('\n');
  assert.equal(nested.slice(rollStart(nested, 1)), '- 项\n  接着写\n  再接着', '缩进的接续行不做开头');
  const from = rollStart(plain, 10);
  assert.equal(rollStart(plain, 20, from), from, '往回数到上一次开头前面的：照旧上一次的');
  assert.ok(rollStart(plain, 3, from) > from, '能往后挪的往后挪');
});

test('命令写在下面的几行：最多 8 行，放不下时让出最后一行写 ⋮；还没有命令的没有', () => {
  const eight = Array.from({ length: 8 }, (_, i) => `c${i}`).join('\n');
  assert.deepEqual(commandLines(tool('shell', { command: eight })), { lines: eight.split('\n'), more: false });
  const nine = `${eight}\nc8`;
  assert.deepEqual(commandLines(tool('shell', { command: nine })), { lines: eight.split('\n').slice(0, 7), more: true });
  assert.equal(commandLines(tool('shell', {}, { state: 'preparing', parsed: null })), null);
  assert.equal(commandLines(tool('read', { file_path: '/a' })), null);
  // 预览行数 0（2026-12-15 主人）：不画那几行，点开时命令写进参数
  const before = res.timeline.command_rows;
  res.timeline.command_rows = 0;
  try {
    assert.equal(commandLines(tool('shell', { command: 'ls' })), null);
    assert.ok(details(tool('shell', { command: 'ls', description: '列目录' }, { output: 'a' }))[0].text.includes('ls'), '命令全文进参数');
  } finally {
    res.timeline.command_rows = before;
  }
});

test('点开的细节：参数一行一个「键: 值」，再是结果；没有的段不写', () => {
  const d = details(tool('read', { file_path: '/a', limit: 30, env: { A: 1 } }, { output: 'a\nb\n' }));
  assert.deepEqual(d, [
    { kind: 'text', label: '参数', text: 'file_path: /a\nlimit: 30\nenv: {"A":1}' },
    { kind: 'text', label: '结果', text: 'a\nb' },
  ]);
  assert.deepEqual(details(tool('read', {}, { output: '' })), []);
});

test('记忆、知识库点开画给人看的（2026-10-17 项目主人在终端定的）：记下的、写进去的、差异；忘掉、删文档点不开；出错的接着结果', () => {
  assert.deepEqual(details(tool('remember', { text: 'alice 最喜欢的动物是猫。', class: 'user' }, { output: 'Saved as m9.' })),
    [{ kind: 'text', label: '记下的', text: 'alice 最喜欢的动物是猫。' }], '不画 Saved as m9.');
  assert.deepEqual(details(tool('kb_save', { kb: 'notes', path: 'fruit.md', text: '# 水果' }, { output: 'Saved fruit.md in notes.' })),
    [{ kind: 'text', label: '写进去的', text: '# 水果' }]);
  assert.equal(details(tool('kb_save', { kb: 'notes', path: 'fruit.md', text: '- 梨', append: true }))[0].label, '接在后面的');
  const [card] = details(tool('kb_edit', { kb: 'notes', path: 'fruit.md', old: '苹果', new: '香蕉' }, { output: 'Edited fruit.md in notes.' }));
  assert.equal(card.kind, 'diff');
  assert.equal(/** @type {any} */ (card).path, 'fruit.md');
  assert.deepEqual(/** @type {any} */ (card).diff.lines.map((l) => [l.mark, l.text, l.number]), [['removed', '苹果', null], ['added', '香蕉', null]]);
  for (const name of ['forget', 'kb_delete']) {
    assert.deepEqual(details(tool(name, { id: 'm9' }, { output: 'Retired m9.' })), [], name);
    assert.ok(quiet(tool(name, { id: 'm9' })), name);
  }
  assert.ok(!quiet(tool('remember', {})));
  assert.ok(keepsHead(tool('remember', {})) && keepsHead(tool('kb_save', {})), '只有它一步的一段点开时照常画标题行');
  assert.ok(['memory_search', 'kb_search', 'kb_read'].every((n) => keepsHead(tool(n, {}))), '找到的、读到的不说是哪一步、找到几条');
  assert.ok(keepsHead(tool('edit', {})) && keepsHead(tool('shell', {})), '所有工具都画（10-18）');
  assert.ok(!keepsHead(thought('x')), '思考的不画');
  const failed = details(tool('remember', { text: '很长' }, { status: 'error', output: 'Too long.' }));
  assert.deepEqual(failed.map((d) => d.label), ['记下的', '结果']);
});

test('翻记忆、查知识库、读文档照核心给人看的 detail（10-17，和终端一样）；没有 detail 的（老日志、出错）照一般的画', () => {
  const sid = 'sess-0123456789abcdef';
  const m = details(tool('memory_search', { query: '动物' }, { output: 'm9 fact 2026-10-17: …', detail: {
    memories: [{ id: 'm9', class: 'user', date: '2026-10-17', text: '最喜欢猫' }, { id: 'm3', class: 'user', date: '2026-10-01', text: '喜欢狗', forgotten: true }],
    turns: [{ date: '2026-10-12', session: sid, text: '你：我家有只猫\n她：真好' }] } }));
  assert.deepEqual(m.map((d) => [d.kind, d.label]), [['rows', '记忆'], ['blocks', '对话']]);
  assert.deepEqual(/** @type {any} */ (m[0]).rows, [{ head: '2026-10-17', text: '最喜欢猫', struck: false }, { head: '2026-10-01', text: '喜欢狗', struck: true }]);
  assert.match(/** @type {any} */ (m[1]).blocks[0].head, /^2026-10-12 · 会话 /);
  assert.deepEqual(details(tool('memory_search', { query: 'x' }, { detail: { memories: [], turns: [] } })), [], '没找到的点开没东西（标题写了没找到）');
  assert.ok(quiet(tool('memory_search', { query: 'x' }, { detail: { memories: [], turns: [] } })), '没找到的点不开');
  assert.ok(quiet(tool('kb_search', { query: 'x' }, { detail: { hits: [] } })));
  assert.ok(!quiet(tool('kb_search', { query: 'x' }, { detail: { hits: [{ kb: 'n', path: 'a', snippet: 's' }] } })));
  assert.ok(!quiet(tool('memory_search', { query: 'x' })), '老日志没有 detail 的照旧能点开');
  const k = details(tool('kb_search', { query: '苹果' }, { detail: { hits: [{ kb: 'notes', path: 'fruit.md', heading: '苹果', snippet: '红的' }, { kb: 'notes', path: 'a.pdf', page: 2, snippet: '第二页' }, { kb: 'n', path: 'b.md', snippet: 's' }] } }));
  assert.deepEqual(/** @type {any} */ (k[0]).blocks.map((b) => b.head), ['notes / fruit.md · 苹果', 'notes / a.pdf · 第 2 页', 'n / b.md']);
  assert.ok(/** @type {any} */ (k[0]).blocks.every((b) => b.md), '片段是文档原文，照 Markdown 画');
  assert.deepEqual(details(tool('kb_read', { kb: 'notes', path: 'fruit.md' }, { output: '# 水果\n(Page 1 of 3.)', detail: { kb: 'notes', path: 'fruit.md', page: 1, pages: 3, text: '# 水果' } })),
    [{ kind: 'markdown', label: '内容', text: '# 水果' }], '不带 (Page 1 of 3.)');
  assert.deepEqual(details(tool('memory_search', { query: '动物' }, { output: 'raw' })).map((d) => d.label), ['参数', '结果'], '老日志照一般的画');
  assert.deepEqual(details(tool('kb_read', { path: 'x' }, { status: 'error', output: 'No such document.', detail: null })).map((d) => d.label), ['参数', '结果']);
});

test('通用的结构化结果（核心 W-11 补）：links、table、images 换掉「结果」，参数照旧；认不出的、出错的照一般的画', () => {
  const links = details(tool('ext_search', { q: '猫' }, { output: 'raw', detail: { kind: 'links', links: [
    { title: '猫的百科', url: 'https://example.org/cat', snippet: '猫是……', site: 'example.org', date: '2026-10-01' },
    { title: '坏的', url: 'javascript:alert(1)' },
    { url: 'http://a.test/' },
  ] } }));
  assert.deepEqual(links.map((d) => d.label), ['参数', '结果']);
  assert.deepEqual(/** @type {any} */ (links[1]).links, [
    { title: '猫的百科', url: 'https://example.org/cat', snippet: '猫是……', meta: 'example.org · 2026-10-01' },
    { title: 'http://a.test/', url: 'http://a.test/', snippet: '', meta: '' },
  ], '只收 http、https；没标题的写网址');
  const table = details(tool('ext_q', {}, { detail: { kind: 'table', columns: ['名', '数'], rows: [['a', 1], ['b', null], 'x'] } }));
  assert.deepEqual(/** @type {any} */ (table[0]), { kind: 'table', label: '结果', columns: ['名', '数'], rows: [['a', '1'], ['b', '']] });
  const blob = `sha256:${'b'.repeat(64)}`;
  const images = details(tool('ext_img', {}, { detail: { kind: 'images', images: [{ blob, media_type: 'image/png', caption: '一张图' }, { blob, media_type: 'text/plain' }] } }));
  assert.deepEqual(/** @type {any} */ (images[0]).images, [{ blob, media_type: 'image/png', caption: '一张图' }]);
  assert.deepEqual(details(tool('ext_x', {}, { output: 'raw', detail: { kind: 'chart' } })).map((d) => d.label), ['结果'], '认不出的形状照一般的画');
  assert.deepEqual(details(tool('ext_x', {}, { status: 'error', output: 'boom', detail: { kind: 'links', links: [{ title: 't', url: 'https://x.test' }] } })).map((d) => d.text), ['boom'], '出错的照原文');
});

test('读图的结果：点开时「结果」下面是那几张图（照 blob 取，蓝图「图片」第 2 条）；没有字的也有「结果」', () => {
  const images = [{ blob: `sha256:${'a'.repeat(64)}`, media_type: 'image/png', width: 800, height: 600 }];
  const d = details(tool('read', { file_path: '/tmp/a.png' }, { output: '', images }));
  assert.deepEqual(d, [
    { kind: 'text', label: '参数', text: 'file_path: /tmp/a.png' },
    { kind: 'images', label: '结果', images },
  ]);
});

test('点开执行命令：命令那几行留着，参数里不再写 command、description；命令被截了的才把全文写进参数', () => {
  const short = details(tool('shell', { command: 'ls', description: '列目录', timeout: 30 }, { output: 'a\n' }));
  assert.deepEqual(short, [
    { kind: 'text', label: '参数', text: 'timeout: 30' },
    { kind: 'text', label: '结果', text: 'a' },
  ]);
  assert.deepEqual(details(tool('shell', { command: 'ls', description: '列目录' }, { output: 'a' })).map((s) => s.label), ['结果']);
  const long = Array.from({ length: 12 }, (_, i) => `echo ${i}`).join('\n');
  const cut = details(tool('shell', { command: long, description: '很长' }, { output: '' }));
  assert.deepEqual(cut, [{ kind: 'text', label: '参数', text: `command: ${long}` }]);
});

test('点开的细节：编辑、写入是差异卡片，做成了不写结果；新建的照核心给的改了哪些文件写「新建」；没做成的接着结果', () => {
  const edit = details(tool('edit', { file_path: '/a.rs', edits: [{ old_string: 'a\n', new_string: 'b\n' }] }, { output: 'ok', files: [{ path: '/w/a.rs', action: 'changed' }] }));
  assert.equal(edit.length, 1);
  assert.deepEqual([edit[0].kind, edit[0].op, edit[0].path, edit[0].diff.added, edit[0].diff.removed], ['diff', '修改', '/a.rs', 1, 1]);
  const created = details(tool('write', { file_path: '/b.md', content: 'x\n' }, { files: [{ path: '/w/b.md', action: 'created' }] }));
  assert.deepEqual([created[0].op, created[0].created], ['新建', true]);
  assert.equal(details(tool('write', { file_path: '/b.md', content: 'x\n' }))[0].op, '修改', '核心没给的照修改');
  const failed = details(tool('edit', { file_path: '/a.rs', edits: [{ old_string: 'a', new_string: 'b' }] }, { status: 'error', output: '没读过' }));
  assert.deepEqual(failed.map((s) => s.kind === 'diff' ? 'diff' : s.label), ['diff', '结果']);
});

test('派子代理那一步：写「编号 · 描述」（对象是核心给的描述），不写结果那一句；还没派出去的只写描述；点开是完整的提示词', () => {
  const args = { description: 'Fix 2 mismatches', prompt: '你是子代理。\n先读 docs/，再改两处不一致。' };
  const title = { name: '派子代理', object: 'Fix 2 mismatches', said: '派出了 j2' };
  const spawned = tool('subagent', args, { job: 'j2', title, output: 'started j2' });
  const r = row(spawned);
  assert.deepEqual([r.icon, r.name, r.subject, r.said], ['bot', '派子代理', 'j2 · Fix 2 mismatches', null]);
  assert.deepEqual(details(spawned), [{ kind: 'text', label: '提示词', text: '你是子代理。\n先读 docs/，再改两处不一致。' }]);
  assert.equal(row(tool('subagent', args, { state: 'running', status: null, title })).subject, 'Fix 2 mismatches');
});

test('留言那一步：对象照核心写好的（任务编号、父会话、会话 短编号），送到了不写结果那一句；收着时后面是留言开头的预览，点开是发给谁、完整的消息', () => {
  const text = '先别改 a.rs，\n  我这边刚发现它被别处引用了。';
  const sent = tool('send_message', { to: 'j2', message: text }, { toTitle: 'Fix 2 mismatches', title: { name: '留言', object: 'j2' }, output: 'Message sent to j2.' });
  const r = row(sent);
  assert.deepEqual([r.icon, r.subject, r.mono, r.said], ['bot-message-square', 'j2', false, null]);
  assert.equal(messagePeek(sent), '先别改 a.rs， 我这边刚发现它被别处引用了。', '空白压成一个空格');
  assert.deepEqual(details(sent), [
    { kind: 'text', label: '发给', text: 'j2 · Fix 2 mismatches' },
    { kind: 'text', label: '消息', text },
  ]);
  // 点开的「发给」照参数写：找不到标题的只写编号；父会话写「父会话」；会话编号整个的、后缀的都写最后 8 位
  assert.equal(details(tool('send_message', { to: 'j3', message: 'x' }))[0].text, 'j3');
  assert.equal(details(tool('send_message', { to: 'parent', message: 'x' }))[0].text, '父会话');
  assert.equal(details(tool('send_message', { to: '019a6f2e-7c41-7d3b-9a52-1f0e8c3b4d5a', message: 'x' }))[0].text, '会话 8c3b4d5a');
  assert.equal(details(tool('send_message', { to: 'j12', message: 'x' }))[0].text, 'j12', '任务编号不是会话');
  // 没送到、存下了的照写结果那一句，点开接着结果
  const stopped = tool('send_message', { to: 'j2', message: 'x' }, { status: 'error', title: { name: '留言', object: 'j2', said: 'j2 已停止' }, output: 'Subagent j2 was stopped.' });
  assert.equal(row(stopped).said, 'j2 已停止');
  assert.equal(details(stopped).at(-1)?.label, '结果');
  const held = tool('send_message', { to: '8c3b4d5a', message: 'x' }, { title: { name: '留言', object: '会话 8c3b4d5a', said: '给 8c3b4d5a 存下了' }, output: 'Saved.' });
  assert.equal(row(held).said, '给 8c3b4d5a 存下了');
  assert.equal(details(held).at(-1)?.label, '结果');
});

test('留言的预览：长的截开头 peek_chars 个字、末尾写 …；别的步没有', () => {
  const long = 'a'.repeat(400);
  const p = messagePeek(tool('send_message', { to: 'j2', message: long }));
  assert.equal(p.length, 160);
  assert.ok(p.endsWith('…'));
  assert.equal(messagePeek(tool('read', { file_path: 'x' })), '');
  assert.equal(messagePeek(thought('想')), '');
});

test('每件工具都有自己的图标，不落到扳手：列会话 sessions 和左栏「会话」同一个（2026-10-01 项目主人指出）', () => {
  assert.equal(row(tool('sessions', {})).icon, 'message-circle');
  for (const name of ['shell', 'read', 'glob', 'grep', 'history', 'write', 'edit', 'trash', 'subagent', 'send_message', 'jobs', 'sessions', 'ask_user', 'session_usage']) {
    assert.notEqual(row(tool(name, {})).icon, res.timeline.icon_default, name);
  }
});

test('编辑、写入那一行：后面接这一步加减的行数（核心给的，没给的照参数）；加减都是 0、没改成的不写（2026-10-01）', () => {
  const write = tool('write', { file_path: '/tmp/a.txt', content: '一行\n' });
  assert.deepEqual(row(write).diff, { added: 1, removed: 0 });
  assert.deepEqual(row(tool('write', write.parsed, { lines: { added: 7, removed: 2 } })).diff, { added: 7, removed: 2 }, '核心给的真数');
  const edit = tool('edit', { file_path: '/tmp/a.txt', edits: [{ old_string: 'a\nb\n', new_string: 'a\nc\nd\n' }] });
  assert.deepEqual(row(edit).diff, { added: 2, removed: 1 });
  assert.deepEqual(row(tool('edit', edit.parsed, { state: 'running', status: null })).diff, { added: 2, removed: 1 }, '在跑的照参数写');
  assert.equal(row(tool('edit', edit.parsed, { status: 'error' })).diff, null, '出错的不写');
  assert.equal(row(tool('edit', edit.parsed, { status: 'cancelled' })).diff, null, '打断的不写');
  assert.equal(row(tool('edit', { file_path: '/tmp/a.txt', edits: [{ old_string: 'x', new_string: 'x' }] })).diff, null, '加减都是 0');
  assert.equal(row(tool('read', { file_path: '/tmp/a.txt' })).diff, null, '不是编辑');
});

test('读了技能的 SKILL.md（视图条目的 skill）：写「使用技能 · 显示名」、技能的图标；没有显示名的写技能名；出错的照读文件（2026-10-12）', async () => {
  const { stepOf } = await import('../src/model/entries.js');
  const base = { id: 'b1.0', kind: 'tool', name: 'read', state: 'ok', args: '{"file_path":"/p/skills/skill-creator/SKILL.md"}', title: { name: '读取', object: '~/…/SKILL.md' }, at: '2026-10-12T00:00:00Z', took_ms: 5 };
  const r = row(stepOf({ ...base, skill: { name: 'skill-creator', title: '写技能' } }));
  assert.deepEqual([r.icon, r.name, r.subject, r.mono], ['sparkles', '使用技能', '写技能', false]);
  assert.equal(row(stepOf({ ...base, skill: { name: 'notes' } })).subject, 'notes');
  const plain = row(stepOf(base));
  assert.deepEqual([plain.name, plain.subject], ['读取', '~/…/SKILL.md'], '没有 skill 的照读文件');
  assert.equal(row(stepOf({ ...base, state: 'error', skill: { name: 'notes' } })).name, '读取');
});

test('软件包的工具用包的图标（2026-10-16 项目主人）：照 human.get 的 packages 认包、package.list 的 icon；包没写图标的、旧核心不给的照扳手；自带的工具照自己的图标；出错的照出错', () => {
  const saved = res.human;
  try {
    res.human = { ...saved, packages: { meme_send: 'memes', plain_tool: 'plain-pkg', read: 'basesystem' }, icons: { 'memes': 'smile', basesystem: 'cpu' } };
    assert.equal(row(tool('meme_send', { id: 'm1' })).icon, 'smile');
    assert.equal(row(tool('plain_tool', {})).icon, 'wrench');
    assert.equal(row(tool('read', { file_path: '/tmp/a' })).icon, 'file-text');
    assert.equal(row(tool('meme_send', {}, { state: 'done', status: 'error' })).icon, 'circle-alert');
    res.human = { ...saved, packages: undefined, icons: undefined };
    assert.equal(row(tool('meme_send', {})).icon, 'wrench');
  } finally {
    res.human = saved;
  }
});

test('派子代理那一步：参数里 fork 是真的画分叉 git-fork，别的照 bot（核心 A-F；2026-10-24 项目主人：只换图标）', () => {
  const title = { name: '派子代理', object: 'j2 · 查资料' };
  assert.equal(row(tool('subagent', { description: '查资料', prompt: '…', fork: true }, { title })).icon, 'git-fork');
  assert.equal(row(tool('subagent', { description: '查资料', prompt: '…' }, { title })).icon, 'bot');
  assert.equal(row(tool('subagent', null, { args: '{"description":"查资料","fork":true}', parsed: undefined, title })).icon, 'git-fork', '只有一段字的照字认');
  assert.equal(row(tool('subagent', null, { args: '{"description":"查资料","fork":tr', parsed: undefined, state: 'running', status: null, title })).icon, 'bot', '参数还在写');
  assert.equal(res.timeline.icon_fork, 'git-fork');
});

test('问顾问（核心 ADV-1、ADV-2，设计 69，W-1129）：点开是问题、回答（照 Markdown）、进顾问会话的按钮；没答成的照常写结果', () => {
  const ok = details(tool('advisor', { question: '先 A 还是先 B？' }, { output: 'Take **A** first.\n', status: 'ok', detail: { session: 's-adv' } }));
  assert.deepEqual(ok.map((s) => s.kind), ['text', 'markdown', 'session']);
  assert.equal(ok[0].text, '先 A 还是先 B？');
  assert.equal(ok[1].text, 'Take **A** first.');
  assert.equal(/** @type {any} */ (ok[2]).session, 's-adv');
  const bad = details(tool('advisor', { question: 'q' }, { output: 'No model is set in the flagship pool.', status: 'error', detail: null }));
  assert.deepEqual(bad.map((s) => s.kind), ['text', 'text'], '没答成：问题、结果那一句，没有按钮');
  assert.equal(bad[1].text, 'No model is set in the flagship pool.');
});

test('执行命令有短标题的只写短标题，没写的照旧「执行命令」（2026-11-12 项目主人）', () => {
  const titled = row(tool('shell', { command: 'ls' }, { title: { name: '执行命令', object: '列目录' } }));
  assert.equal(titled.name, '列目录');
  assert.equal(titled.subject, null, '不再写「执行命令 · 列目录」');
  assert.equal(titled.titled, true);
  const bare = row(tool('shell', { command: 'ls' }, { title: { name: '执行命令' } }));
  assert.equal(bare.name, '执行命令');
  assert.equal(bare.subject, null);
});

test('供应商侧工具（视图的 `hosted: true`，W-1198）：名字照核心的 `title.name`，谁跑的照 `title.via` 写在括号里，准备中也写', async () => {
  const { stepOf } = await import('../src/model/entries.js');
  const entry = (state, title, args = '') => ({ id: 'e1', kind: 'tool', group: 'g1', name: 'search_web', hosted: true, state, args, title });
  const preparing = row(stepOf(entry('preparing', { name: '准备网络搜索', via: 'agy' })));
  assert.equal(preparing.name, '准备网络搜索（agy）');
  const done = row(stepOf(entry('ok', { name: '网络搜索', object: 'rust', via: 'agy' }, '{"query":"rust"}')));
  assert.deepEqual([done.name, done.subject, done.said], ['网络搜索（agy）', 'rust', null]);
  const raw = row(stepOf({ ...entry('ok', { name: 'code_execution', via: 'agy' }), name: 'code_execution' }));
  assert.deepEqual([raw.name, raw.subject], ['code_execution（agy）', null], '认不得的照原名');
});

test('DeepSeek 自己跑的搜索、读网页（核心 DSR-4 的 `deepseek_web_search`、`deepseek_read_url`）：照核心的标题写「网络搜索（DeepSeek）· 第一句查的词」，不露它自己的工具名', async () => {
  const { stepOf } = await import('../src/model/entries.js');
  const entry = (name, args, title) => ({ id: 'e1', kind: 'tool', group: 'g1', name, hosted: true, state: 'ok', args: JSON.stringify(args), title });
  const search = row(stepOf(entry('deepseek_web_search', { type: 'search', queries: ['rust 1.90 release', 'rust blog'] }, { name: '网络搜索', object: 'rust 1.90 release', via: 'DeepSeek' })));
  assert.deepEqual([search.name, search.subject, search.said], ['网络搜索（DeepSeek）', 'rust 1.90 release', null]);
  const page = row(stepOf(entry('deepseek_read_url', { type: 'open_page', url: 'https://blog.rust-lang.org/' }, { name: '抓取网页', object: 'https://blog.rust-lang.org/', via: 'DeepSeek' })));
  assert.deepEqual([page.name, page.subject], ['抓取网页（DeepSeek）', 'https://blog.rust-lang.org/']);
  assert.ok(![search.name, page.name].some((n) => n.includes('deepseek_')));
});

test('思考摘要的标题（Responses 的 reasoning summary：每段打头单独一行 `**标题**`）：名字写最新那一段的，收着时那一小段不带标题', () => {
  const text = '**Planning the search**\n\nI need to look at the files first.\n\n**Checking file sizes**\n\nNow the sizes.';
  const done = row(thought(text, 0, 2000, { key: 't-sum', summary: true }));
  assert.deepEqual([done.name, done.titled, done.took], ['Checking file sizes', true, '2.0s']);
  const busy = row(thought(text, 0, null, { key: 't-sum-live', state: 'thinking', summary: true }));
  assert.deepEqual([busy.name, busy.titled, !!busy.timer], ['Checking file sizes', true, true], '在想的照样走表，名字换成标题');
  const p = peek(thought(text, null, null, { key: 't-sum-peek', summary: true }));
  assert.ok(!p.includes('Planning') && !p.includes('Checking') && p.endsWith('Now the sizes.'), p);
});

test('原样的思考（核心没标 `summary`，deepseek 这类）：单独一行的加粗不当标题，照写「已思考」「正在思考」，加粗那句留在收着时的一小段里（2026-12-22 主人）', () => {
  const text = '用户想看思考。\n\n**这是模型自己写的一句很长的加粗句子，不是摘要标题**\n\n继续想一想。';
  const done = row(thought(text, 0, 2000, { key: 't-raw' }));
  assert.deepEqual([done.name, done.titled], ['已思考', undefined]);
  const busy = row(thought(text, 0, null, { key: 't-raw-live', state: 'thinking' }));
  assert.deepEqual([busy.name, busy.titled], ['正在思考', undefined]);
  const raw = peek(thought('想一想。\n\n**要点**\n\n再想', null, null, { key: 't-raw-peek' }));
  assert.ok(raw.includes('要点'), raw);
});

test('思考标题：句子里的加粗、没写完的半截都不算；流式长出来的照新来的那一截认', () => {
  assert.equal(thoughtTitle({ key: 't-inline', text: 'I think **this** matters.' }), null, '句子里的加粗');
  assert.equal(row(thought('I think **this** matters.', null, null, { key: 't-inline2' })).name, '已思考');
  const half = '**Plan**\n\nfirst part\n\n**Check';
  assert.equal(thoughtTitle({ key: 't-half', text: half }), 'Plan', '半截的还不是标题');
  assert.ok(!peek(thought(half, null, null, { key: 't-half2', summary: true })).includes('Check'), '半截的标题不进那一小段');
  // 同一步的字一截截长：标题跟着换
  const key = 't-grow';
  assert.equal(thoughtTitle({ key, text: '**First**\n\nsome' }), 'First');
  assert.equal(thoughtTitle({ key, text: '**First**\n\nsome words\n\n**Sec' }), 'First');
  assert.equal(thoughtTitle({ key, text: '**First**\n\nsome words\n\n**Second**\n\nmore' }), 'Second');
  // 换了一段字（不是接着长的）：从头认
  assert.equal(thoughtTitle({ key, text: 'plain thinking, no titles' }), null);
});

test('没有加粗标题的思考摘要：段落不当标题，那一行写「正在思考」接窥视（2026-12-16 主人：段落写长了退回去，来回跳）', () => {
  const text = 'The user wants three separate ls commands, each in its own call.';
  const step = thought(text, 0, null, { key: 't-plain-summary', state: 'thinking', endpoint: 'opencode-go' });
  assert.equal(thoughtTitle(step), null);
  assert.equal(row(step).name, '正在思考');
  assert.ok(peek(step).endsWith('its own call.'), peek(step));
});
