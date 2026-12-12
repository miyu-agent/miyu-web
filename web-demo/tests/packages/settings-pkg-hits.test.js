// @ts-check
//! 软件包页的搜索也搜包里的设置项（2026-12-12 主人：搜「自定义」想找「网页界面」里的「自定义词」，只写「没有匹配的软件包」）：
//! 设置项的名字、说明、键对得上的，列出它所在的包，名字下面一行写对上的那几项；点了进信息页，对到头一项、亮一下。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SettingsDialog } from '../../packages/settings/dialog.js';
import { settingGroups } from '../../packages/settings/core-packages.js';
import { settingHits, matchPackages, webSettingItems, hitNames } from '../../packages/settings/pkg-hits.js';
import { pkgWords } from '../../packages/settings/model.js';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../../packages/settings/${path}`, import.meta.url), 'utf8');

/** 核心那一头：网页界面带「自定义词」那两项，联网搜索带一项 */
function fakeCore() {
  const item = (/** @type {string} */ key, /** @type {string} */ name, /** @type {string} */ description, /** @type {string} */ group) => ({
    key, type: 'string', control: 'text', name, description, page: 'packages', group, package: group, layers: ['system'], applies: 'now', default: '',
  });
  const schema = {
    pages: [{ id: 'packages', name: '软件包' }],
    groups: [{ id: 'webui', name: '网页界面', page: 'packages' }, { id: 'base-net', name: '联网搜索', page: 'packages' }],
    items: [
      item('web.port', '端口', '网页界面监听的端口。', 'webui'),
      item('web.status_words', '自定义词', '回答时输入框上面那一行轮换的词，接在内置的词后面。', 'webui'),
      item('web.status_words_only', '只用自定义词', '打开后只用自定义词。', 'webui'),
      item('net.search.engine', '搜索引擎', '', 'base-net'),
    ],
  };
  const packages = [
    { package: 'base-net', name: '联网搜索', summary: '查资料', status: 'ready' },
    { package: 'webui', name: '网页界面', summary: '在浏览器里和 AI 对话、改配置', status: 'ready' },
  ];
  return {
    /** @param {string} method */
    request: async (method) => {
      if (method === 'config.schema') return schema;
      if (method === 'config.get') return { items: {}, problems: [] };
      if (method === 'package.list') return { packages, groups: [] };
      throw new Error(`没料到 ${method}`);
    },
  };
}

/** 一个不画页面的设置框：读配置用真的 */
async function fakeDialog() {
  const d = /** @type {any} */ (Object.create(SettingsDialog.prototype));
  Object.assign(d, {
    ctx: { core: fakeCore(), config: { merge: [], move_groups: [], hide_prefixes: [] }, icons: { more: async () => {} }, text: (/** @type {string} */ k) => k },
    isOpen: true, editing: () => false, drawBody() {}, drawNav() {},
  });
  await d.readConfig();
  return d;
}

test('搜「自定义」：网页界面因为「自定义词」那两项列出来，带上对上的项；别的包不列', async () => {
  const d = await fakeDialog();
  const items = (/** @type {any} */ p) => settingGroups(d, p.package).flatMap((g) => g.items);
  const got = matchPackages(d.packages, '自定义', pkgWords, items);
  assert.deepEqual(got.map((x) => x.p.package), ['webui']);
  assert.deepEqual(got[0].hits.map((/** @type {any} */ i) => i.key), ['web.status_words', 'web.status_words_only']);
  assert.equal(hitNames(got[0].hits, '、'), '自定义词、只用自定义词');
});

test('包自己的字对得上的照旧列、不写设置项；没在搜的全列；都对不上的一个都没有', async () => {
  const d = await fakeDialog();
  const items = (/** @type {any} */ p) => settingGroups(d, p.package).flatMap((g) => g.items);
  const own = matchPackages(d.packages, '网页', pkgWords, items);
  assert.deepEqual(own.map((x) => [x.p.package, x.hits.length]), [['webui', 0]], '名字对得上：不另写设置项');
  assert.deepEqual(matchPackages(d.packages, '  ', pkgWords, items).map((x) => x.hits.length), [0, 0], '没在搜：全列，没有设置项那一行');
  assert.deepEqual(matchPackages(d.packages, '没有这个词', pkgWords, items), []);
});

test('设置项照名字、说明、键找（键里的 . _ 当空格），同左上角的搜索；没在搜的一项都没有', () => {
  const items = [{ key: 'web.status_words', name: '自定义词', description: '轮换的词' }, { key: 'web.port', name: '端口', description: '' }];
  assert.deepEqual(settingHits('轮换', items).map((i) => i.key), ['web.status_words'], '说明');
  assert.deepEqual(settingHits('status words', items).map((i) => i.key), ['web.status_words'], '键');
  assert.deepEqual(settingHits('PORT', items).map((i) => i.key), ['web.port'], '不分大小写');
  assert.deepEqual(settingHits('', items), []);
});

test('网页组件的设置项：只算设置页列得出来的那几种，名字、说明照界面语言', () => {
  const ctx = { local: (/** @type {any} */ v) => (typeof v === 'string' ? v : v?.zh) };
  const manifest = { settings: {
    interval: { type: 'number', name: { zh: '刷新间隔', en: 'Interval' }, description: { zh: '多久重画一次' } },
    words: { type: 'list', name: { zh: '词库' } },
    plain: { type: 'boolean' },
  } };
  assert.deepEqual(webSettingItems(ctx, manifest), [
    { key: 'interval', name: '刷新间隔', description: '多久重画一次' },
    { key: 'plain', name: 'plain', description: '' },
  ]);
  assert.deepEqual(webSettingItems(ctx, {}), []);
});

test('软件包页、网页组件的列表都照它筛，点了对到头一项；一项设置的行带上它的键', () => {
  const core = read('core-packages.js');
  assert.match(core, /matchPackages\(/, '核心的软件包');
  assert.match(core, /revealSetting\(/, '点了对到那一项');
  const web = read('packages.js');
  assert.match(web, /matchPackages\(/, '网页组件');
  assert.match(web, /revealSetting\(/);
  assert.match(read('rows.js'), /dataset\.setting = item\.key/, '核心的项');
  assert.match(read('look.js'), /dataset\.setting = key/, '网页组件的项');
  assert.match(read('dialog.js'), /revealSetting\(key\)/);
});
