// @ts-check
//! 下载软件页装完以后（2026-12-07 主人：「我刚刚安装了AI生图，然后我立刻去`软件包`页，进入ai生图的详情，没有看到配置项，刷新后才能看到。」
//! 「我无法跳转软件包设置页……如果能直接跳转，能省去我去软件包页里搜索、寻找的功夫。」）：装、升、卸完重读配置清单，新包的配置项在信息页
//! 画得出来；软件包推送里装了、卸了、升了的也重读；详情里装着的多一个「打开设置」，点了到软件包页它的信息页。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SettingsDialog } from '../../packages/settings/dialog.js';
import { settingGroups, jumpToInfo } from '../../packages/settings/core-packages.js';
import { PackageFeed, installChanged } from '../../packages/settings/packages-feed.js';
import { hasInfoPage } from '../../packages/settings/market-model.js';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../../packages/settings/${path}`, import.meta.url), 'utf8');

/** 核心那一头：装 AI 生图以前、以后的配置清单和软件包列表 */
function fakeCore() {
  const state = { installed: false, asked: /** @type {string[]} */ ([]) };
  const schema = () => ({
    pages: [{ id: 'packages', name: '软件包' }],
    groups: [{ id: 'web-search', name: '联网搜索', page: 'packages' }, ...(state.installed ? [{ id: 'image-gen', name: 'AI 生图', page: 'packages' }] : [])],
    items: [
      { key: 'web-search.engine', type: 'string', control: 'text', name: '搜索引擎', description: '', page: 'packages', group: 'web-search', package: 'web-search', layers: ['system'], applies: 'now', default: 'auto' },
      ...(state.installed ? [{ key: 'image-gen.model', type: 'string', control: 'text', name: '生图的模型', description: '', page: 'packages', group: 'image-gen', package: 'image-gen', layers: ['system'], applies: 'now', default: 'flux' }] : []),
    ],
  });
  const packages = () => [
    { package: 'web-search', name: '联网搜索', status: 'ready', version: '0.1.0' },
    ...(state.installed ? [{ package: 'image-gen', name: 'AI 生图', status: 'ready', version: '0.2.0', installed_at: '2026-12-07T10:00:00Z' }] : []),
  ];
  const core = {
    /** @param {string} method */
    request: async (method) => {
      state.asked.push(method);
      if (method === 'config.schema') return schema();
      if (method === 'config.get') return { items: {}, problems: [] };
      if (method === 'package.list') return { packages: packages(), groups: [] };
      throw new Error(`没料到 ${method}`);
    },
  };
  return { core, state };
}

/** 一个不画页面的设置框：`rereadPackages`、`readConfig` 用真的，画的那几样记次数 */
function fakeDialog(/** @type {any} */ core, editing = false) {
  const d = /** @type {any} */ (Object.create(SettingsDialog.prototype));
  Object.assign(d, {
    ctx: { core, config: { merge: [], move_groups: [], hide_prefixes: [] }, icons: { more: async () => {} }, text: (/** @type {string} */ k) => k },
    isOpen: true, pending: false, drawn: 0, navs: 0,
    editing: () => editing,
    drawBody() { this.drawn += 1; },
    drawNav() { this.navs += 1; },
  });
  return d;
}

test('装完重读配置清单：新包的配置项在信息页那几组里，读完照常重画', async () => {
  const { core, state } = fakeCore();
  const d = fakeDialog(core);
  await d.readConfig();
  assert.deepEqual(settingGroups(d, 'image-gen'), [], '装以前没有');
  state.installed = true;
  await d.rereadPackages();
  assert.ok(state.asked.filter((m) => m === 'config.schema').length >= 2, '装完又问了一次 config.schema');
  const groups = settingGroups(d, 'image-gen');
  assert.deepEqual(groups.map((g) => g.items.map((i) => i.key)), [['image-gen.model']], '新包的配置项画得出来');
  assert.equal(groups[0].name, 'pkg.settings', '这个包自己的组写「设置」');
  assert.ok(d.packages.some((/** @type {any} */ p) => p.package === 'image-gen'), '软件包列表也是新的');
  assert.equal(d.drawn, 1);
  assert.equal(d.navs, 1);
});

test('正在改字的不打断：读完记着，等焦点走了再画；只读不画的（下载软件页由下载队列画）不画；设置框关着的不读', async () => {
  const { core, state } = fakeCore();
  const typing = fakeDialog(core, true);
  state.installed = true;
  await typing.rereadPackages();
  assert.equal(typing.drawn, 0);
  assert.equal(typing.pending, true);
  assert.equal(settingGroups(typing, 'image-gen').length, 1, '数据照样换成新的');

  const quiet = fakeDialog(core);
  await quiet.rereadPackages(false);
  assert.equal(quiet.drawn, 0);
  assert.equal(settingGroups(quiet, 'image-gen').length, 1);

  const closed = fakeDialog(core);
  closed.isOpen = false;
  const before = state.asked.length;
  await closed.rereadPackages();
  assert.equal(state.asked.length, before, '关着的不问核心');
});

test('软件包推送：装了、卸了、升了、出厂的卸掉装回才重读；起停、开关换了不读', async () => {
  assert.equal(installChanged(null, { package: 'a', version: '1' }), true, '装了');
  assert.equal(installChanged({ package: 'a', version: '1' }, null), true, '卸了');
  assert.equal(installChanged({ package: 'a', version: '1' }, { package: 'a', version: '2' }), true, '升了');
  assert.equal(installChanged({ package: 'a', version: '1' }, { package: 'a', version: '1', removed: true }), true, '出厂的卸掉');
  assert.equal(installChanged({ package: 'a', version: '1', status: 'off' }, { package: 'a', version: '1', status: 'running' }), false);
  assert.equal(installChanged({ package: 'a', version: '1', enabled: true }, { package: 'a', version: '1', enabled: false }), false);
  assert.equal(installChanged(null, null), false);

  let rereads = 0;
  const d = /** @type {any} */ ({
    packages: [{ package: 'web-search', version: '0.1.0', status: 'ready' }], got: null, isOpen: true, current: 'market',
    editing: () => false, drawBody() {}, rereadPackages: async () => { rereads += 1; },
  });
  const feed = new PackageFeed(d);
  feed.live = true;
  feed.rereadTools = () => {};
  feed.push('package.changed', { package: 'web-search', entry: { package: 'web-search', version: '0.1.0', status: 'running' } });
  feed.push('package.changed', { package: 'image-gen', entry: { package: 'image-gen', version: '0.2.0', status: 'ready' } });
  feed.push('package.changed', { package: 'image-gen', entry: { package: 'image-gen', version: '0.2.0', status: 'running' } });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(rereads, 1, '一阵推来的并成一回，起停的不算');
  feed.stop();
});

test('详情里的「打开设置」：软件包页能点开的才有；点了到软件包页、滑进它的信息页（同设置页搜索点软件包）', () => {
  const list = [{ package: 'image-gen', status: 'ready' }, { package: 'gone' }];
  assert.equal(hasInfoPage(list, 'image-gen'), true);
  assert.equal(hasInfoPage(list, 'gone'), false, '没有状态的软件包页不列');
  assert.equal(hasInfoPage(list, 'other'), false);
  assert.equal(hasInfoPage(null, 'image-gen'), false);

  /** @type {string[]} */
  const steps = [];
  const d = /** @type {any} */ ({
    packages: [{ package: 'image-gen', name: 'AI 生图', status: 'ready' }],
    show: (/** @type {string} */ id) => steps.push(`show ${id}`),
    openSub: (/** @type {string} */ title, /** @type {any} */ _render, /** @type {any} */ opts) => steps.push(`open ${title} ${opts.bare}`),
  });
  jumpToInfo(d, 'image-gen');
  assert.deepEqual(steps, ['show packages', 'open AI 生图 true']);

  const market = read('market.js');
  assert.match(market, /hasInfoPage\(dialog\.packages, id\)/);
  assert.match(market, /onclick: \(\) => jumpToInfo\(dialog, id\) \}, icon\('settings'\), t\('market\.open_settings'\)\)/, '前面一个齿轮，和「已安装」分得开');
  assert.match(market, /t\('market\.open_settings'\)/);
  assert.match(market, /settle: \(\) => Promise\.all\(\[loadMarket\(dialog, false, false\)[^\n]*reread\(dialog\)/, '装、升、卸办完以前重读配置清单');
  const texts = JSON.parse(read('manifest.json')).text;
  for (const lang of ['zh', 'en', 'ja']) assert.equal(typeof texts[lang].market.open_settings, 'string', lang);
});
