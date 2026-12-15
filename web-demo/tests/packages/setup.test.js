// @ts-check
//! 人格、工作区（软件包 setup，蓝图 web.md「人格、预设、工作区」）：按钮上写什么、默认的人格能不能用、路径怎么认、最近用过的。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { personaName, presetName, presetTokens, validId, defaultUsable, presetInUse, personaInUse, dirName, readPath, remember, tilde, problemsOf, cleanPairs, halfPair, personaSave, plainPath } from '../../packages/setup/model.js';
import { filterTree, withChanges, fallbackSections, toolChange } from '../../packages/setup/feature-tree.js';

const list = [{ persona: 'engineer', name: null }, { persona: 'miyu', name: 'Miyu' }, { persona: 'bad', problem: 'persona.toml:2: …' }];

test('人格的名字：有显示名的写显示名，没有的写编号', () => {
  assert.equal(personaName(list[0]), 'engineer');
  assert.equal(personaName(list[1]), 'Miyu');
});

test('默认的人格能不能用：在列表里、没写错才算；没设、指着没有的、写错的都锁住（第 2 条）', () => {
  assert.equal(defaultUsable(list, 'engineer'), true);
  assert.equal(defaultUsable(list, 'nope'), false);
  assert.equal(defaultUsable(list, 'bad'), false);
  assert.equal(defaultUsable(list, null), false);
});

test('路径：只认 ~、~/…、/…，去掉前后空白和末尾的 /；相对的不认', () => {
  assert.equal(readPath('  ~/src/miyu/ '), '~/src/miyu');
  assert.equal(readPath('~'), '~');
  assert.equal(readPath('/'), '/');
  assert.equal(readPath('src/miyu'), null);
  assert.equal(readPath(''), null);
});

test('路径在 Windows 上的写法也认（核心在哪个系统上都行）：C:\\…、C:/…、\\\\服务器\\…，盘符的根留着分隔符', () => {
  assert.equal(readPath('C:\\Users\\a\\'), 'C:\\Users\\a');
  assert.equal(readPath('C:\\'), 'C:\\');
  assert.equal(readPath('D:/work/'), 'D:/work');
  assert.equal(readPath('\\\\srv\\share'), '\\\\srv\\share');
  assert.equal(dirName('C:\\Users\\a'), 'a');
  assert.equal(tilde('C:\\Users\\a\\src', 'C:\\Users\\a'), '~\\src');
});

test('按钮上写目录名；家目录下的写成 ~/…', () => {
  assert.equal(dirName('~/Documents/github/Miyu'), 'Miyu');
  assert.equal(dirName('~'), '~');
  assert.equal(dirName('/'), '/');
  assert.equal(tilde('/home/a/src', '/home/a'), '~/src');
  assert.equal(tilde('/home/a', '/home/a'), '~');
  assert.equal(tilde('/home/ab', '/home/a'), '/home/ab');
});

test('最近用过的：排到最前、去重、最多几个，默认工作区不记', () => {
  assert.deepEqual(remember(['/b', '/a'], '/a', '/w', 3), ['/a', '/b']);
  assert.deepEqual(remember(['/a', '/b', '/c'], '/d', '/w', 3), ['/d', '/a', '/b']);
  assert.deepEqual(remember(['/a'], '/w', '/w', 3), ['/a']);
});

test('预设：名字照显示名、没有的写编号；默认的能不能用照 preset 那一格认（P-2）', () => {
  const presets = [{ preset: 'dev', name: '开发' }, { preset: 'full', name: null }, { preset: 'bad', problem: 'x' }];
  assert.equal(presetName(presets[0]), '开发');
  assert.equal(presetName(presets[1]), 'full');
  assert.equal(defaultUsable(presets, 'dev', 'preset'), true);
  assert.equal(defaultUsable(presets, 'bad', 'preset'), false);
  assert.equal(defaultUsable(presets, 'nope', 'preset'), false);
});

test('没选时实际用哪个：预设照 preset.default、没写是 full；人格照选的 → persona.default，指着没有的当没设，都没有是没有人格；选了「无人格」是没有；预设不参与', () => {
  assert.equal(presetInUse('dev', 'full'), 'dev');
  assert.equal(presetInUse(null, 'dev'), 'dev');
  assert.equal(presetInUse(null, null), 'full');
  assert.equal(personaInUse('miyu', 'engineer', list), 'miyu');
  assert.equal(personaInUse(null, 'miyu', list), 'miyu');
  assert.equal(personaInUse(null, 'gone', list), null, '默认人格没了：没有人格，不锁');
  assert.equal(personaInUse(null, null, list), null, '出厂不带人格');
  assert.equal(personaInUse(false, 'miyu', list), null, '明着选了无人格');
  assert.equal(personaInUse(null, 'bad', list), 'bad', '写错的照样算出来，由锁那边管');
});

test('写错的人格、预设：照 check 的文件认是谁的（哪一层都算、Windows 的分隔符也认），只挑这一种、这一个；文件只留人格目录里的那一截', () => {
  const problems = [
    { kind: 'config', file: 'system/config.toml', line: 6, message: '环境变量没设' },
    { kind: 'persona', file: 'home/admin/personas/broken/persona.toml', line: 3, message: '未知的键：persona.color' },
    { kind: 'persona', file: '/opt/miyu/personas/broken/prompts/examples.md', message: '示范对话要一问一答' },
    { kind: 'persona', file: 'home/admin/personas/broken2/persona.toml', line: 1, message: '别的' },
    { kind: 'preset', file: 'C:\\miyu\\home\\admin\\presets\\dev.toml', line: 2, message: '不是开关' },
  ];
  assert.deepEqual(problemsOf(problems, 'persona', 'broken'), [
    { line: 3, message: '未知的键：persona.color', file: 'persona.toml' },
    { line: null, message: '示范对话要一问一答', file: 'prompts/examples.md' },
  ]);
  assert.deepEqual(problemsOf(problems, 'preset', 'dev'), [{ line: 2, message: '不是开关', file: 'dev.toml' }]);
  assert.deepEqual(problemsOf(problems, 'persona', 'dev'), []);
});

test('示范对话：去掉空白和两头都空的；只写了一头的那一对是第几对', () => {
  const pairs = [{ user: ' 你好 ', assistant: '嗨 ' }, { user: '', assistant: '  ' }, { user: '在吗', assistant: '' }];
  assert.deepEqual(cleanPairs(pairs), [{ user: '你好', assistant: '嗨' }, { user: '在吗', assistant: '' }]);
  assert.equal(halfPair(pairs), 2);
  assert.equal(halfPair(pairs.slice(0, 2)), -1);
});

test('人格点「保存」发什么：只发变了的，提示词带读进来的版本；清空的发空字；什么都没变是 null；名字清空不发；说明清空发空字', () => {
  const before = { name: 'Miyu', summary: '陪你聊天', persona: '你是 Miyu', reminders: '', pairs: [{ user: '累', assistant: '歇会儿' }], versions: { persona: 'sha256:a', reminders: null, examples: 'sha256:e' } };
  assert.equal(personaSave(before, { ...before, persona: '你是 Miyu  ', pairs: [...before.pairs, { user: '', assistant: '' }] }), null);
  assert.deepEqual(personaSave(before, { ...before, name: '小美' }), { changes: [{ key: 'persona.name', value: '小美' }] });
  // 子代理可选（核心 P-10 补）：拨了才发，没读到这一格的当关着
  assert.deepEqual(personaSave(before, { ...before, subagent: true }), { changes: [{ key: 'persona.subagent', value: true }] });
  assert.deepEqual(personaSave({ ...before, subagent: true }, { ...before, subagent: false }), { changes: [{ key: 'persona.subagent', value: false }] });
  assert.equal(personaSave(before, { ...before, subagent: false }), null);
  assert.deepEqual(personaSave(before, { ...before, persona: '', reminders: '别变成客服腔' }), {
    prompts: { persona: { text: '', expect: 'sha256:a' }, reminders: { text: '别变成客服腔', expect: null } },
  });
  assert.deepEqual(personaSave(before, { ...before, pairs: [] }), { prompts: { examples: { pairs: [], expect: 'sha256:e' } } });
  assert.equal(personaSave(before, { ...before, name: '  ' }), null);
  assert.deepEqual(personaSave(before, { ...before, summary: '写代码的帮手' }), { changes: [{ key: 'persona.summary', value: '写代码的帮手' }] });
  assert.deepEqual(personaSave(before, { ...before, summary: ' ' }), { changes: [{ key: 'persona.summary', value: '' }] });
});

test('新会话先选上上一次的：最新的顶层会话的人格、预设（工作区不跟）；没人格的选无人格；没了的不选；子会话、一次性的不算', async () => {
  const { lastChoice } = await import('../../packages/setup/model.js');
  const personas = [{ persona: 'miyu', name: 'Miyu' }, { persona: 'bad', problem: 'x' }];
  const presets = [{ preset: 'full', name: '全部功能' }, { preset: 'dev', name: '基础功能' }];
  assert.deepEqual(lastChoice([{ parent: 'p', persona: 'miyu' }, { oneshot: true }, { persona: 'miyu', preset: 'dev', cwd: '/w' }], personas, presets), { persona: 'miyu', preset: 'dev' }, '工作区不跟（2026-10-22 项目主人）');
  assert.deepEqual(lastChoice([{ preset: 'full', cwd: '/w' }], personas, presets), { persona: false, preset: 'full' });
  assert.deepEqual(lastChoice([{ persona: 'miyu', preset: null, no_tools: true }], personas, presets), { persona: 'miyu', preset: false }, '上一个是「无工具」的接着选它（核心 P-16 下）');
  // 上一个会话在它自己的默认工作区里（核心 5-14）：不预选目录
  assert.deepEqual(lastChoice([{ preset: 'full', cwd: '/w/s1', default_workspace: '/w/s1' }], personas, presets), { persona: false, preset: 'full' });
  assert.deepEqual(lastChoice([{ preset: 'full', cwd: '/src', default_workspace: '/w/s1' }], personas, presets), { persona: false, preset: 'full' });
  assert.deepEqual(lastChoice([{ persona: 'gone', preset: 'gone', cwd: '/w' }], personas, presets), {});
  assert.equal(lastChoice([], personas, presets), null);
  // 新核心（P-17）没有单拿的无工具，换成出厂的「无功能」：上一个是无工具的选 `none`；列表里没有它的不选
  const withNone = [...presets, { preset: 'none', name: '无功能' }];
  assert.deepEqual(lastChoice([{ persona: 'miyu', preset: null, no_tools: true }], personas, withNone, 'none'), { persona: 'miyu', preset: 'none' });
  assert.deepEqual(lastChoice([{ persona: 'miyu', preset: null, no_tools: true }], personas, presets, null), { persona: 'miyu' });
  assert.deepEqual(lastChoice([{ preset: 'none' }], personas, withNone, 'none'), { persona: false, preset: 'none' });
});

test('无工具的老会话算在哪个预设上：旧核心单拿的那一项（false），新核心出厂的 none（P-17），都没有的 null', async () => {
  const { Catalog } = await import('../../packages/setup/catalog.js');
  const reply = (presets) => ({ request: async (m) => (m === 'preset.list' ? { presets } : m === 'persona.list' ? { personas: [] } : { items: {} }) });
  const old = new Catalog(reply([{ preset: 'full', name: '全部' }, { preset: null, name: '无工具' }]));
  await old.load();
  assert.equal(old.noToolsAs(), false);
  assert.deepEqual(old.presets.map((p) => p.preset), ['full']);
  const fresh = new Catalog(reply([{ preset: 'full', name: '全部' }, { preset: 'none', name: '无功能' }]));
  await fresh.load();
  assert.equal(fresh.noTools, null);
  assert.equal(fresh.noToolsAs(), 'none');
  assert.deepEqual(fresh.presets.map((p) => p.preset), ['full', 'none'], '「无功能」是普通预设，照列表画、能编辑');
  const neither = new Catalog(reply([{ preset: 'full', name: '全部' }]));
  await neither.load();
  assert.equal(neither.noToolsAs(), null);
});

test('功能树照宽度分列（2026-12-06 主人：「这种瘦长的布局不太合适」）：CSS 多栏一列至少 220px、最多 4 列，一组不拆开；有功能树的窗口加宽、「功能」那一格名字写在上面', () => {
  const css = readFileSync(new URL('../../packages/setup/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.setup-tree \{ columns: 220px 4;/);
  assert.match(css, /\.setup-feature-block \{ break-inside: avoid;/);
  assert.match(css, /\.setup-float:has\(\.setup-tree\) \{ width: min\(1100px, 100%\); \}/);
  assert.match(css, /\.setup-field:has\(\.setup-tree\) \{ grid-template-columns: minmax\(0, 1fr\);/);
});

test('功能树的搜索：组名对得上整组留着；功能名、编号对得上留它（连工具）；只有工具对得上的留那几件；没剩的组不要；空的原样', () => {
  const sections = [
    { id: 'basesystem', kind: 'group', name: '基础系统', items: [{ id: 'read', name: '读文件' }, { id: 'sessions', name: '跨会话消息', tools: [{ id: 'sessions', name: '列出会话' }, { id: 'send_message', name: '发消息' }] }] },
    { id: 'research', kind: 'group', name: '查资料', items: [{ id: 'web', name: '网络搜索' }] },
  ];
  const shape = (/** @type {string} */ q) => filterTree(sections, q).map((s) => `${s.id}:${s.items.map((f) => `${f.id}${f.tools ? `(${f.tools.map((t) => t.id).join(',')})` : ''}`).join(',')}`);
  assert.deepEqual(shape('查资料'), ['research:web']);
  assert.deepEqual(shape('文件'), ['basesystem:read']);
  assert.deepEqual(shape('发消息'), ['basesystem:sessions(send_message)'], '只有工具对得上');
  assert.deepEqual(shape('跨会话'), ['basesystem:sessions(sessions,send_message)']);
  assert.deepEqual(shape('WEB'), ['research:web'], '编号、不分大小写');
  assert.deepEqual(shape('没有这个'), []);
  assert.equal(filterTree(sections, '  '), sections);
});

test('引导「自定义」改的是还没存的那一份：照改动换开关，组头重算开了几项；旧核心照 features 拼一组', () => {
  const sections = [{ id: 'g', kind: 'group', name: 'G', on: 2, total: 2, items: [{ id: 'a', on: true }, { id: 'b', on: true, tools: [{ id: 'x', on: true }] }] }];
  const got = withChanges(sections, [{ key: 'features.a', value: false }, { key: 'tools.x', value: false }]);
  assert.equal(got[0].on, 1);
  assert.equal(got[0].total, 2);
  assert.equal(got[0].items[0].on, false);
  assert.equal(got[0].items[1].tools?.[0].on, false);
  assert.equal(sections[0].items[0].on, true, '原来那一份不动');
  const old = fallbackSections([{ id: 'a', on: true }, { id: 'b', on: false }, { id: 'c', installed: false }], '功能');
  assert.deepEqual(old.map((s) => `${s.name}:${s.on}/${s.total}:${s.items.map((f) => f.id).join(',')}`), ['功能:1/2:a,b'], '没装的不列');
});

test('预设里的工具只能单独关掉（核心 preset-problems/not_false）：关了写 false，再打开是删掉那一项，不写 true（2026-12-11 主人：关了 qq_avatar 打不开）', () => {
  assert.deepEqual(toolChange('qq_avatar', false), { key: 'tools.qq_avatar', value: false });
  assert.deepEqual(toolChange('qq_avatar', true), { key: 'tools.qq_avatar', unset: true });
  const sections = [{ id: 'g', kind: 'group', name: 'G', on: 1, total: 1, items: [{ id: 'b', on: true, tools: [{ id: 'x', on: false }] }] }];
  assert.equal(withChanges(sections, [toolChange('x', true)])[0].items[0].tools?.[0].on, true, '引导「自定义」那一份：删掉那一项就是开着');
});

test('Windows 的原样路径换成平常的写法（2026-10-30 桌面端：\\\\?\\ 开头的让选目录、文件夹浏览器都卡住）；别的照原样', () => {
  assert.equal(plainPath('\\\\?\\C:\\Users\\me\\.miyu\\workspace'), 'C:\\Users\\me\\.miyu\\workspace');
  assert.equal(plainPath('\\\\?\\UNC\\srv\\share\\x'), '\\\\srv\\share\\x');
  assert.equal(plainPath('C:\\work'), 'C:\\work');
  assert.equal(plainPath('\\\\srv\\share'), '\\\\srv\\share');
  assert.equal(plainPath('/home/me'), '/home/me');
});

test('预设右边的 token 数：核心给了的写，0（「无功能」）也写（W-1123），没给的不写', () => {
  assert.equal(presetTokens({ preset: 'full', tokens: 3712 }), 3712);
  assert.equal(presetTokens({ preset: 'none', tokens: 0 }), 0);
  assert.equal(presetTokens({ preset: 'old' }), null);
});

test('人自己填的编号（W-1125）：小写字母开头，小写字母、数字、- 和 _，最多 64 个', () => {
  for (const ok of ['dev', 'my-preset_2', 'a', 'a'.repeat(64)]) assert.equal(validId(ok), true, ok);
  for (const bad of ['', 'Dev', '1dev', '-dev', 'my preset', '小白', 'a.b', 'a'.repeat(65)]) assert.equal(validId(bad), false, bad);
});

test('新建会话的「选项」（W-1208 手机、W-1209 桌面，主人 38）：宽屏窄屏都只有「选项」一个按钮，只写图标和「选项」、不写里面选了什么（2026-11-20 主人验收）；三种语言都有字', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../packages/setup/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.setup-opts \{[^}]*display: none/, '宽屏也露「选项」');
  const js = readFileSync(new URL('../../packages/setup/index.js', import.meta.url), 'utf8');
  const row = js.match(/const row = h\('div\.setup-row', \{ hidden: true \}, ([^)]*)\)/);
  assert.ok(row, '输入框上面那一排');
  assert.equal(row[1], 'optsBtn, menu.el', '那一排只有「选项」（不再有人格、预设、工作区三个按钮）');
  const button = js.match(/const optsBtn = h\('button\.setup-btn\.setup-opts', \{[^\n]*\n\s*icon\('sliders-horizontal'\), h\('span', t\('options\.title'\)\)\);/);
  assert.ok(button, '按钮上只有图标和「选项」');
  assert.doesNotMatch(js, /replace\(optsBtn/, '画的时候不往按钮上写人格、预设、工作区');
  assert.doesNotMatch(css, /setup-opts-text|setup-opts-more/, '没有写值的那一行小字');
  const manifest = JSON.parse(readFileSync(new URL('../../packages/setup/manifest.json', import.meta.url), 'utf8'));
  const want = { zh: '选项', en: 'Options', ja: 'オプション' };
  for (const [lang, title] of Object.entries(want)) {
    const o = manifest.text[lang].options;
    assert.equal(o.title, title);
    for (const k of ['close', 'back', 'persona', 'preset', 'workspace', 'path', 'path_hint', 'use', 'browse']) assert.ok(o[k], `${lang} options.${k}`);
  }
});

test('列子目录（文件夹浏览器、手机的「选项」共用）：只列目录、不列点开头的、照名字排；列不了的写为什么', async () => {
  const { listDirs } = await import('../../packages/setup/folders.js');
  const ctx = (/** @type {any} */ reply) => ({ text: (/** @type {string} */ k) => `<${k}>`, core: { request: async () => { if (reply instanceof Error) throw reply; return reply; } } });
  const got = await listDirs(ctx({ items: [{ path: 'b/', full: '/h/b', dir: true }, { path: '.git/', full: '/h/.git', dir: true }, { path: 'a.txt', full: '/h/a.txt', dir: false }, { path: 'a/', full: '/h/a', dir: true }], partial: true }), '/h');
  assert.deepEqual(got, { dirs: [{ name: 'a', full: '/h/a' }, { name: 'b', full: '/h/b' }], note: '<folders.partial>', bad: false });
  const denied = await listDirs(ctx(Object.assign(new Error('x'), { reason: 'path_forbidden' })), '/root');
  assert.deepEqual(denied, { dirs: [], note: '<forbidden>', bad: true });
});

test('「选项」点开是贴着按钮的小菜单（2026-11-20 主人验收：原来是盖整页的大卡片）：三行「名字　暗字的值 ›」（同换模型菜单里「思考程度」那一行），点了翻进那一页、菜单不收；读不到列表的那一样不列', async () => {
  const { optionsView } = await import('../../packages/setup/options.js');
  /** @type {string[]} */
  const opened = [];
  const d = {
    t: (/** @type {string} */ k) => `<${k}>`, personas: true, presets: true, persona: () => 'Miyu', preset: () => '开发', workspace: () => '默认工作区',
    openPersona: () => opened.push('persona'), openPreset: () => opened.push('preset'), openWorkspace: () => opened.push('workspace'),
  };
  const view = optionsView(d);
  assert.equal(view.title, '', '不画标题那一行');
  const rows = /** @type {any[]} */ (view.rows);
  assert.deepEqual(rows.map((r) => [r.title, r.side, r.more, r.keep]), [
    ['<options.persona>', 'Miyu', true, true], ['<options.preset>', '开发', true, true], ['<options.workspace>', '默认工作区', true, true],
  ]);
  for (const r of rows) r.pick();
  assert.deepEqual(opened, ['persona', 'preset', 'workspace']);
  assert.deepEqual(/** @type {any[]} */ (optionsView({ ...d, personas: false }).rows).map((r) => r.title), ['<options.preset>', '<options.workspace>']);
  assert.deepEqual(/** @type {any[]} */ (optionsView({ ...d, presets: false }).rows).map((r) => r.title), ['<options.persona>', '<options.workspace>']);
});

test('「选项」里选的和默认的不一样时，人格、预设那一行多一个软盘图标，点了设成默认（2026-12-15 主人）；一样的不画', async () => {
  const { optionsView } = await import('../../packages/setup/options.js');
  const { unsavedDefaults } = await import('../../packages/setup/model.js');
  /** @type {string[]} */
  const saved = [];
  const d = {
    t: (/** @type {string} */ k) => `<${k}>`, personas: true, presets: true, persona: () => 'Miyu', preset: () => '开发', workspace: () => '默认工作区',
    openPersona: () => {}, openPreset: () => {}, openWorkspace: () => {},
  };
  const rows = /** @type {any[]} */ (optionsView({ ...d, savePersona: () => saved.push('persona'), savePreset: null }).rows);
  assert.deepEqual(rows.map((r) => r.action?.icon ?? null), ['save', null, null], '只有给了的那一行有');
  assert.equal(rows[0].action.title, '<options.save_default>');
  assert.equal(rows[0].action.lead, true, '放在值前面，值和别的行右对齐');
  rows[0].action.run();
  assert.deepEqual(saved, ['persona']);
  assert.ok(/** @type {any[]} */ (optionsView(d).rows).every((r) => !r.action), '都没给的一行都不画');

  const personas = /** @type {any[]} */ ([{ persona: 'miyu' }, { persona: 'dev' }]);
  assert.deepEqual(unsavedDefaults({ persona: 'miyu', preset: 'full' }, 'miyu', null, personas), {}, '没写预设的默认是 full');
  assert.deepEqual(unsavedDefaults({ persona: 'dev', preset: 'chat' }, 'miyu', 'full', personas), { persona: 'dev', preset: 'chat' });
  assert.deepEqual(unsavedDefaults({ persona: null, preset: 'full' }, 'miyu', null, personas), { persona: null }, '无人格写 null（删掉这一项）');
  assert.deepEqual(unsavedDefaults({ persona: null, preset: 'full' }, 'gone', null, personas), {}, '默认指着没有的人格当没设');
  assert.deepEqual(unsavedDefaults({ persona: 'miyu', preset: false }, 'miyu', null, personas), {}, '旧核心的无工具写不进配置');
});

test('系统的选目录对话框（W-1209，菜单和「选项」卡片共用）：交回选的、取消、已经开着一个；开不了的是 null', async () => {
  const { askDir } = await import('../../packages/setup/folders.js');
  const ctx = (/** @type {any} */ pickDir) => ({ text: (/** @type {string} */ k) => k, host: pickDir ? { files: { pickDir } } : undefined });
  assert.equal(await askDir(ctx(null), '/h'), null, '没有宿主');
  assert.equal(await askDir(ctx(() => null), '/h'), null, '这台电脑上开不了');
  assert.equal(await askDir(ctx(async () => '/h/src'), '/h'), '/h/src');
  assert.equal(await askDir(ctx(async () => false), '/h'), false);
  assert.equal(await askDir(ctx(async () => { throw new Error('x'); }), '/h'), null);
  /** @type {(v: any) => void} */
  let finish = () => {};
  const first = askDir(ctx(() => new Promise((r) => { finish = r; })), '/h');
  assert.deepEqual(await askDir(ctx(async () => '/x'), '/h'), { busy: true }, '等着的时候再点不另开');
  finish('/h/a');
  assert.equal(await first, '/h/a');
});
