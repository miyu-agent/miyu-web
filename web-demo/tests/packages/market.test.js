// @ts-check
//! 下载软件页（蓝图 `web.md`「设置页」第 12a 条，`packages/settings/market-model.js`）：筛选、个数、按钮是哪一种、带了什么写成一行。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUICK_KINDS, shownOf, actionOf, kindsOf, faceOf, needsLook, hasProgram, providesLine, percentOf, found, capabilityRows, newCapabilities, conflictsOf, toolRows, approveOf, takesApprove } from '../../packages/settings/market-model.js';

const embed = { package: 'embed', version: '1.0.0', name: '语义模型', summary: '本机的语义检索模型', official: true, installed: '1.0.0', blocked: null, provides: { features: ['embed'] }, depends: [] };
const memes = { package: 'memes', version: '0.2.0', name: '表情包', summary: '发表情包的技能', official: true, installed: null, blocked: null, provides: { skills: ['memes'], content: ['stickers'] }, depends: [] };
const cat = { package: 'cat', version: '0.1.0', name: '猫', summary: '一个人格', official: false, installed: null, blocked: null, provides: { personas: ['cat'] }, depends: [] };
const bad = { package: 'bad', version: '1.0.0', name: '坏的', summary: '', official: false, installed: null, blocked: '偷东西', provides: {}, depends: [] };
const all = [embed, memes, cat, bad];

test('筛选：已安装、可升级、官方、社区、种类；搜索照名字、说明、编号，几个词都得有', () => {
  const up = new Set(['embed']);
  const view = (filter, kind = null, query = '') => shownOf(all, { query, filter, kind }, up).list.map((p) => p.package);
  assert.deepEqual(view('all'), ['embed', 'memes', 'cat', 'bad']);
  assert.deepEqual(view('installed'), ['embed']);
  assert.deepEqual(view('upgradable'), ['embed']);
  assert.deepEqual(view('official'), ['embed', 'memes']);
  assert.deepEqual(view('community'), ['cat', 'bad']);
  assert.deepEqual(view('all', 'skills'), ['memes']);
  assert.deepEqual(view('community', 'personas'), ['cat']);
  assert.deepEqual(view('all', null, '表情 技能'), ['memes']);
  assert.deepEqual(view('all', null, 'EMBED'), ['embed']);
  const got = shownOf(all, { query: '', filter: 'all', kind: null }, up);
  assert.deepEqual(got.kinds, ['skills', 'personas', 'features', 'content'], '只露有的种类，照先后');
  assert.equal(got.counts.community, 2);
  assert.equal(got.counts.skills, 1);
  assert.ok(found(cat, '人格'));
});

test('按钮：被拉黑的不画、在装的进度、能升级的、装着的、没装的', () => {
  const up = new Set(['embed']);
  assert.equal(actionOf(bad, up, null), 'blocked');
  assert.equal(actionOf(memes, up, 'memes'), 'busy');
  assert.equal(actionOf(memes, up, 'embed', new Set(['memes'])), 'queued', '装着别的时候点的排着队（2026-12-01 主人：原来别的「安装」全灰了）');
  assert.equal(actionOf(embed, up, 'memes', new Set(['memes'])), 'upgrade', '没排队的照常');
  assert.equal(actionOf(embed, up, null), 'upgrade');
  assert.equal(actionOf(embed, new Set(), null), 'installed');
  assert.equal(actionOf(memes, up, null), 'install');
});

test('卡片上点安装：要权限、要一起装依赖的先开详情；带了什么写成一行；进度的百分数', () => {
  assert.equal(needsLook({ capabilities: [], with: [] }), false);
  assert.equal(needsLook({ capabilities: ['network'], with: [] }), true);
  assert.equal(needsLook({ capabilities: [], with: [{ package: 'embed', version: '1.0.0' }] }), true);
  assert.equal(providesLine(memes.provides, { skills: '技能', content: '内容' }), '技能 memes；内容 stickers');
  assert.equal(providesLine({}, {}), '');
  assert.deepEqual(kindsOf(memes), ['skills', 'content']);
  assert.equal(faceOf(cat), 'user-round');
  assert.equal(faceOf(bad), 'package');
  assert.equal(percentOf({ done: 21, total: 50 }), 42);
  assert.equal(percentOf({ done: 0, total: 0 }), null);
  assert.equal(percentOf(null), null);
});

test('种类是动态的：清单的种类（kind，核心 G-11）加上带了的几样；认得的排前面，没见过的照编号排在后面', () => {
  const theme = { package: 'night', name: '夜', official: true, installed: null, blocked: null, kind: 'theme', provides: {} };
  const odd = { package: 'x', name: 'X', official: false, installed: null, blocked: null, kind: 'newkind', provides: { gadgets: ['g'] } };
  const got = shownOf([theme, odd, memes], { query: '', filter: 'all', kind: null }, new Set());
  assert.deepEqual(got.kinds, ['theme', 'skills', 'content', 'gadgets', 'newkind']);
  assert.deepEqual(shownOf([theme, odd, memes], { query: '', filter: 'all', kind: 'theme' }, new Set()).list.map((p) => p.package), ['night']);
  assert.equal(got.counts.newkind, 1);
  assert.deepEqual(kindsOf(odd), ['newkind', 'gadgets']);
});

test('核心 G-11 的种类原样：process、worker 都算插件、并成一种；bundle 不单列，照它带的筛；没有 kind 的不筛', () => {
  const ext = { package: 'qq', kind: 'process', provides: {} };
  const wk = { package: 'w', kind: 'worker', provides: {} };
  const pack = { package: 'memes', kind: 'bundle', provides: { skills: ['memes'] } };
  const old = { package: 'o', provides: {} };
  assert.deepEqual([kindsOf(ext), kindsOf(wk), kindsOf(pack), kindsOf(old)], [['extension'], ['extension'], ['skills'], []]);
  const got = shownOf([ext, wk, pack, old], { query: '', filter: 'all', kind: null }, new Set());
  assert.deepEqual(got.kinds, ['extension', 'skills']);
  assert.equal(got.counts.extension, 2);
});

test('带不带程序（核心 U23下上：自己那一层只收不带程序的；2026-10-28 项目主人：成员那张卡灰着「需要管理员安装」）：插件、界面、内置，带子命令、MCP 服务的算', () => {
  assert.equal(hasProgram({ kind: 'process' }), true);
  assert.equal(hasProgram({ kind: 'worker' }), true);
  assert.equal(hasProgram({ kind: 'ui' }), true);
  assert.equal(hasProgram({ kind: 'bundle', provides: { mcp: ['github'] } }), true);
  assert.equal(hasProgram({ kind: 'bundle', provides: { command: ['dice'] } }), true);
  assert.equal(hasProgram({ kind: 'bundle', provides: { scripts: ['dice'], skills: ['x'] } }), false);
  assert.equal(hasProgram({ kind: 'theme', provides: {} }), false);
  assert.equal(hasProgram({ kind: 'mascot' }), false);
  assert.equal(hasProgram({ provides: { mcp: [] } }), false, '空的不算');
  assert.equal(hasProgram(undefined), false);
});

test('所需权限：核心 IN-3 起写人话的名字、带说明；旧核心给编号的写编号，认不出的不写', () => {
  assert.deepEqual(capabilityRows([{ id: 'network', name: '联网', summary: '访问网络上的服务' }, { id: 'files', name: '', summary: '', held: true }]),
    [{ name: '联网', summary: '访问网络上的服务', held: false }, { name: 'files', summary: null, held: true }]);
  assert.deepEqual(capabilityRows(['network', { name: 'exec' }, null, 3, '']), [{ name: 'network', summary: null, held: false }, { name: 'exec', summary: null, held: false }]);
  assert.deepEqual(capabilityRows(undefined), []);
});

test('装、升的时候一起批的能力：照预览拼要装的、一起装的、升的；旧核心的预览不带（W-1109）', () => {
  const caps = (...ids) => ids.map((id) => ({ id, name: id, summary: '' }));
  const install = { source: 'community', feed: 'kit-feed', capabilities: caps('network', 'exec'), with: [{ package: 'dep', source: 'official', feed: 'official', capabilities: caps('fs.read') }, { package: 'plain', source: 'official', feed: 'official' }] };
  assert.deepEqual(approveOf(install, 'kit'), { kit: ['network', 'exec'], dep: ['fs.read'] });
  const upgrade = { upgrades: [{ package: 'a', from: '1', to: '2', source: 'official', feed: 'official', capabilities: caps('network') }, { package: 'b', from: '1', to: '2', source: 'official', feed: 'official' }], with: [] };
  assert.deepEqual(approveOf(upgrade), { a: ['network'] });
  // 什么能力都不要的、旧核心的（source 是源的名字、没有 feed）：不带
  assert.equal(approveOf({ source: 'official', feed: 'official', capabilities: [] }, 'x'), null);
  assert.equal(approveOf({ source: 'my-feed', capabilities: caps('network') }, 'x'), null);
  assert.equal(takesApprove({ source: 'file', capabilities: [] }), true);
  // 旧核心从官方源装的：source 是源的名字 official，没有 feed，不算
  assert.equal(takesApprove({ source: 'official', capabilities: caps('network') }), false);
  assert.equal(approveOf(null, 'x'), null);
});

test('快速筛选的几种（MCP、脚本、技能）一个都没有也有个数，选着的和第一排叠着用', () => {
  assert.deepEqual([...QUICK_KINDS], ['mcp', 'scripts', 'skills']);
  const got = shownOf(all, { query: '', filter: 'all', kind: null }, new Set());
  assert.equal(got.counts.mcp, 0);
  assert.equal(got.counts.scripts, 0);
  assert.equal(got.counts.skills, 1);
  const both = shownOf(all, { query: '', filter: 'installed', kind: 'skills' }, new Set());
  assert.deepEqual(both.list.map((p) => p.package), [], '表情包带技能但没装');
  const one = shownOf(all, { query: '', filter: 'community', kind: null }, new Set());
  assert.ok(one.list.every((p) => !p.official));
});

test('排序（核心设计 54）：默认照编号；最新、下载量、趋势从大到小，没有那一格的排最后再照编号；一个包都没有那一格的排不了', async () => {
  const { sortedBy, sortsAvailable } = await import('../../packages/settings/market-model.js');
  const list = [
    { package: 'c', downloads: 50, downloads_week: 1, published: '2026-10-01T00:00:00Z' },
    { package: 'a', downloads: 900, published: '2026-10-20T00:00:00Z' },
    { package: 'b' },
    { package: 'd', downloads: 50, downloads_week: 9, published: 'not a date' },
  ];
  const ids = (/** @type {any[]} */ l) => l.map((p) => p.package);
  assert.deepEqual(ids(sortedBy(list, 'default')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(sortedBy(list, 'downloads')), ['a', 'c', 'd', 'b'], '一样多的照编号，没有的最后');
  assert.deepEqual(ids(sortedBy(list, 'trending')), ['d', 'c', 'a', 'b']);
  assert.deepEqual(ids(sortedBy(list, 'latest')), ['a', 'c', 'b', 'd'], '读不成的时刻当没有');
  assert.deepEqual(ids(list), ['c', 'a', 'b', 'd'], '原来的没动');
  assert.deepEqual(sortsAvailable(list), { default: true, latest: true, downloads: true, trending: true });
  assert.deepEqual(sortsAvailable([{ package: 'x' }]), { default: true, latest: false, downloads: false, trending: false }, '旧索引');
});

test('「提供」：一个工具一项，显示名照界面语言挑，没写的只有工具名；不是数组、没有名字的不算（W-1084）', () => {
  const zh = (v) => v.zh ?? v.en ?? '';
  assert.deepEqual(toolRows([
    { name: 'crack_search', title: { zh: '游戏破解状态查询', en: 'Game crack status' }, from: 'script' },
    { name: 'plain', from: 'extension' },
    { name: 'blank', title: { zh: '  ' } },
    { title: { zh: '没名字' } },
  ], zh), [
    { title: '游戏破解状态查询', name: 'crack_search' },
    { title: null, name: 'plain' },
    { title: null, name: 'blank' },
  ]);
  assert.deepEqual(toolRows(undefined, zh), []);
  assert.deepEqual(toolRows({ name: 'x' }, zh), []);
});

test('接入方式的标签（2026-11-12 项目主人：包编号不再带接入方式）：软件源一行照 kind、provides，装着的一项照 kind、connection、mcp、command；照先后最多三个', async () => {
  const { accessTags, ACCESS_MAX } = await import('../../packages/settings/market-model.js');
  assert.deepEqual(accessTags({ kind: 'bundle', provides: { scripts: ['ocr'] } }), ['scripts']);
  assert.deepEqual(accessTags({ kind: 'bundle', provides: { skills: ['a'], mcp: ['notes'], scripts: [] } }), ['mcp', 'skills'], '空的种类不算');
  assert.deepEqual(accessTags({ kind: 'process', provides: { command: ['im'], skills: ['x'], scripts: ['y'], personas: ['p'] } }), ['program', 'skills', 'scripts'], '最多三个');
  assert.equal(ACCESS_MAX, 3);
  assert.deepEqual(accessTags({ kind: 'theme' }), ['theme']);
  // 装着的（package.list）没有 provides
  assert.deepEqual(accessTags({ kind: 'process', connection: { platform: 'qq' }, mcp: [{ name: 'x' }] }), ['connection', 'program', 'mcp']);
  assert.deepEqual(accessTags({ kind: 'worker', command: { name: 'ocr' } }), ['program']);
  assert.deepEqual(accessTags({ kind: 'builtin' }), [], '出厂的内置包认不出，照旧写种类');
  assert.deepEqual(accessTags({}), []);
});

test('带知识库的（核心 PV-3，W-1172）：种类 knowledge 排在 MCP 后面、命令前面，卡片图标是书架；「包含」照这个先后写', () => {
  const kb = { package: 'notes', provides: { knowledge: ['manual'], skills: ['read-manual'], command: ['notes'] } };
  assert.deepEqual(kindsOf(kb), ['knowledge', 'skills', 'command']);
  assert.equal(faceOf(kb), 'sparkles', '先照技能');
  assert.equal(faceOf({ provides: { knowledge: ['manual'] } }), 'library');
  assert.equal(providesLine(kb.provides, { knowledge: '知识库', skills: '技能', command: '命令' }), '技能 read-manual；知识库 manual；命令 notes');
});

test('不支持本机系统的（核心 PL-2，那一行带 `unsupported: true`）多一个「不支持当前系统」标签；照核心回的列，不自己滤（W-1227）', async () => {
  const { marksOf } = await import('../../packages/settings/market-model.js');
  const win = { ...cat, package: 'win', name: '只给 Windows', unsupported: true };
  assert.deepEqual(marksOf(win), ['community', 'unsupported']);
  assert.deepEqual(marksOf({ ...embed, unsupported: true }), ['official', 'unsupported']);
  assert.deepEqual(marksOf(cat), ['community'], '没带这一格的照旧');
  assert.deepEqual(marksOf({ ...bad, unsupported: true }), ['blocked', 'unsupported'], '被拉黑的照样标');
  const listed = shownOf([...all, win], { query: '', filter: 'all', kind: null }, new Set()).list.map((p) => p.package);
  assert.ok(listed.includes('win'), '核心列了的照列');
  const { readFileSync } = await import('node:fs');
  const manifest = JSON.parse(readFileSync(new URL('../../packages/settings/manifest.json', import.meta.url), 'utf8'));
  const said = ['zh', 'en', 'ja'].map((lang) => manifest.text[lang].market.unsupported);
  assert.deepEqual(said, ['不支持当前系统', 'Not supported on this system', 'このシステムには対応していません'], '三语和核心字表里引用的一致');
});

test('全部升级只列新版要、还没批过的能力（批过的不再问，2026-11-30 主人：「（已批）很让人难绷」）', () => {
  const caps = [{ id: 'network', name: '联网', held: true }, { id: 'mic', name: '使用麦克风', summary: '录音', held: false }, '播放声音'];
  assert.deepEqual(newCapabilities(caps).map((c) => c.name), ['使用麦克风', '播放声音']);
  assert.deepEqual(newCapabilities([{ name: '联网', held: true }]), []);
  assert.deepEqual(newCapabilities(null), []);
});

test('装包撞了名字（package_conflict）：data.conflicts 读成一条一条，谁占着照包、层、核心分开；读不懂的不要（2026-11-30 主人）', () => {
  assert.deepEqual(conflictsOf([
    { kind: 'command', name: 'tui', package: 'tui' },
    { kind: 'persona', name: 'miyu', layer: 'home' },
    { kind: 'slash', name: 'clear', core: true },
    { kind: 'tool' },
    'x',
  ]), [
    { kind: 'command', name: 'tui', package: 'tui' },
    { kind: 'persona', name: 'miyu', layer: 'home' },
    { kind: 'slash', name: 'clear', core: true },
  ]);
  assert.deepEqual(conflictsOf(undefined), []);
});

test('核心照搜索词搜出来的不再照当前语言的字筛一遍（2026-12-02 主人：搜 voice 搜不到「朗读」）', () => {
  const say = { package: 'say', name: '朗读', summary: '把 AI 的回答读出来', kind: 'process', official: true };
  const view = { query: 'voice', filter: 'all', kind: null };
  assert.equal(shownOf([say], view, new Set()).list.length, 0, '只照中文名、中文说明筛：搜不到');
  const got = shownOf([say], view, new Set(), true);
  assert.deepEqual(got.list.map((p) => p.package), ['say'], '核心搜出来的照收');
  assert.equal(got.counts.all, 1);
  assert.equal(shownOf([say], { ...view, filter: 'installed' }, new Set(), true).list.length, 0, '状态筛选照旧');
});

test('全部升级一个软件排一件（2026-12-04 主人：下载窗里原来只有一行「全部升级」）：照预览的先后，同一个只排一次，在队里的不排', async () => {
  const { upgradeIds } = await import('../../packages/settings/market-model.js');
  const preview = { upgrades: [{ package: 'weather' }, { package: 'memes' }, { package: 'weather' }, { package: 'voice' }], with: [{ package: 'dep' }] };
  assert.deepEqual(upgradeIds(preview, () => false), ['weather', 'memes', 'voice'], '依赖不另排，由带它的那一件顺带升');
  assert.deepEqual(upgradeIds(preview, (id) => id === 'memes'), ['weather', 'voice']);
  assert.deepEqual(upgradeIds(null, () => false), []);
});

test('依赖、被依赖（2026-12-04 主人：语音助手依赖朗读、语音输入，详情里看不出来）：拆开编号和版本下限，反查谁依赖它', async () => {
  const { dependsOf, requiredByOf } = await import('../../packages/settings/market-model.js');
  const voice = { package: 'voice', depends: ['read-aloud', 'voice-input>=0.2.0', 'read-aloud', ' 坏 的 '] };
  assert.deepEqual(dependsOf(voice), [{ id: 'read-aloud', min: null }, { id: 'voice-input', min: '0.2.0' }], '重复的、写错的不要');
  assert.deepEqual(dependsOf({}), []);
  const list = [voice, { package: 'read-aloud', depends: [] }, { package: 'other', depends: ['read-aloud>=1.0'] }];
  assert.deepEqual(requiredByOf(list, 'read-aloud'), ['voice', 'other']);
  assert.deepEqual(requiredByOf(list, 'voice'), []);
});

test('依赖在本机的情况（2026-12-04 主人选的）：没装、版本不够、够的，照这个软件装没装分开说', async () => {
  const { dependState, versionBelow } = await import('../../packages/settings/market-model.js');
  assert.equal(versionBelow('0.1.9', '0.1.10'), true, '照数字一段段比');
  assert.equal(versionBelow('0.2.0', '0.2.0'), false);
  assert.equal(versionBelow('1.0', '0.9.9'), false);
  const list = [{ package: 'say', installed: '0.1.4', version: '0.1.4' }, { package: 'input', installed: '0.1.0', version: '0.2.1' }, { package: 'gone', installed: null, version: '1.0.0' }];
  assert.deepEqual(dependState({ id: 'say', min: null }, list, false), { state: 'ok' });
  assert.deepEqual(dependState({ id: 'gone', min: null }, list, false), { state: 'install' });
  assert.deepEqual(dependState({ id: 'input', min: '0.2.0' }, list, false), { state: 'upgrade', have: '0.1.0', to: '0.2.1' });
  assert.deepEqual(dependState({ id: 'input', min: '0.1.0' }, list, false), { state: 'ok' }, '够下限的不升');
  assert.deepEqual(dependState({ id: 'gone', min: null }, list, true), { state: 'missing' }, '自己装着、依赖没装：缺');
  assert.deepEqual(dependState({ id: 'input', min: '0.2.0' }, list, true), { state: 'old', have: '0.1.0' });
  assert.deepEqual(dependState({ id: 'nowhere', min: null }, list, false), { state: 'install' }, '软件源里没有的当没装');
});
