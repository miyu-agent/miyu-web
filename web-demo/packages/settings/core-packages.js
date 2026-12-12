// @ts-check
//! 「软件包」页（蓝图 `web.md`「设置页」第 13 条；核心 F-6 上，`package-pages.md`）：顶上搜索和一排筛选（2026-10-20 项目主人），
//! 下面照 `package.list` 装了的一个一行（不再分段，一行右边一个小标签写它是哪一种），再下面网页自己的组件。一行是图标、名字、一句说明，右边状态、开关、箭头：
//! 状态只写要人留意的（运行中、已停止、程序未安装……；好好的「已启用」、关着的「已停用」开关已经说了，不写），开关照 `enabled`
//! （有这一格才有开关，发 `package.enable`、`package.disable`，核心照种类办），必需的写「必需」。点一行滑进它的信息页（`subpage.js`，
//! 左上角箭头返回；2026-10-10 项目主人）：版本和状态、启用、它加的功能、权限（扩展的「运行」「权限」两行，`extensions.js`）、
//! 设置项（`config.schema` 里 `package` 是它的）、卸载（管理员自己装的才有）。程序不在的只有状态（界面包核心照旧给设置项，照画）。
//! 带 MCP 服务的（扩展包、`bundle`，核心 X-4）多一组「MCP 服务」：一个服务一行写现在怎样（`mcp-servers.js`），组头「重启」（`package.restart`）；
//! 配置里自己写的服务（F-9 补）2026-10-20 起在「MCP」页（`tool-pages.js`）。

import { confirmIn } from './confirm.js';
import { tilde } from '../../src/lib/format.js';
import { h, icon, replace } from '../../src/lib/dom.js';
import { coreRow, groupBlock, toggle, textField, findBox, shell } from './rows.js';
import { cardsOf, sectionsOf, valueLookup } from './package-sections.js';
import { splitKey, itemFor, pkgSwitch, pkgGroupsOf, mcpStopped, mcpNeedsLogin, packageNames, PKG_FILTERS, pkgKinds, pkgTag, pkgWords, ownerOf, carriedBy, asksOwnerNumber, byInstalled, pkgListing } from './model.js';
import { openPage, probeSites } from './backstage.js';
import { serverRow } from './mcp-servers.js';
import { stateText, failed, runAction } from './extensions.js';
import { pkgFace } from './logos.js';
import { drawPackages } from './packages.js';
import { accessTags, ACCESS_MAX } from './market-model.js';
import { followEnabled, ownSettings } from './pkg-enabled.js';
import { matchPackages, hitLine } from './pkg-hits.js';

/** 列表上不写的状态：开关已经说了 */
const QUIET = new Set(['ready', 'off']);
/** 写成红字的状态：程序不在、依赖的包缺了（核心 F-11：装着、不拉起） */
const BAD = new Set(['program_missing', 'depends_missing']);


/** 包的图标：清单写了、网页认得的照它，不然画一个通用的。 @param {any} p */


/**
 * 整页：搜索、筛选、核心的软件包、对不上哪个包的组，最后网页自己的组件（`web`：`packages.js` 的 `drawPackages`）。
 * 搜什么、筛哪个记在 `dialog.pkgView`（设置框重画、关了再开还是它）；打字、点筛选只换列表，搜索框不重画（光标、输入法不断）。
 * @param {any} dialog @param {any} page `config.schema` 的 `packages` 页 @param {{node: HTMLElement, filter: (query: string) => Promise<number>, count: () => Promise<number>}} web
 */
export function drawCorePackages(dialog, page, web) {
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  // 照安装的时刻从新到旧（`byInstalled`，2026-12-07 主人：最新装的在最上面好找）；搜、筛出来的照同一个先后
  const packages = byInstalled((dialog.packages ?? []).filter((p) => p.status));
  probeSites(dialog, packages);
  const view = (dialog.pkgView ??= { query: '', filter: 'all' });
  const ids = new Set(packages.map((p) => p.package));
  const carried = carriedBy(dialog.skills, dialog.scripts);
  let webCount = 0;
  const list = h('div.set-rows');
  const coreGroup = h('section.set-group', list);
  const empty = h('p.set-empty', { hidden: true }, t('pkg.no_match'));
  // 网页自带的组件（2026-11-30 主人照推荐定：原来几十个摊在核心的包后面，列表很乱）：平常收成最底下一行「网页组件（N）」，点进去
  // 一层列它们；搜的时候照样搜得到，列在「网页组件」底下。核心软件包带的网页部分不在这里列（在那个包的信息页里开关）
  const webPart = h('section.set-part', h('h2.set-part-name', t('pkg.web_components')), web.node);
  const webCountEl = h('span.set-pkg-status');
  const webRow = h('section.set-group', h('div.set-rows', h('div.set-row.set-pkg.set-pkg-group.is-expandable', {
    onclick: () => dialog.openSub(t('pkg.web_components'), () => {
      const all = drawPackages(dialog, { exclude: () => new Set((dialog.packages ?? []).map((/** @type {any} */ x) => x.package)) });
      all.filter('');
      return [h('p.set-desc', t('pkg.web_components_desc')), all.node];
    }),
  },
  h('span.set-pkg-face', icon('puzzle')),
  h('div.set-text', h('div.set-name', h('span', t('pkg.web_components'))), h('p.set-desc', t('pkg.web_components_desc'))),
  webCountEl,
  h('span.set-pkg-arrow', icon('chevron-right')))));
  // 对不上哪个包的组（核心自己的模块）照旧一组一组摊开；联网搜索的 key 这类照 `ownerOf` 认回它的包，挪进信息页
  const rest = (page?.groups ?? []).filter((g) => g.items.every((item) => !ownerOf(item, ids)))
    .map((g) => groupBlock(g.name, g.items.map((item) => coreRow(dialog, item)))).filter(Boolean);
  const chips = h('div.set-pkg-chips', { role: 'tablist' });
  const count = (/** @type {string} */ f) => (f === 'all' ? packages.length + webCount : packages.filter((p) => pkgKinds(p, carried).includes(f)).length);
  const drawChips = () => {
    const shown = PKG_FILTERS.filter((f) => f === 'all' || count(f) > 0);
    // 筛的那一个没了（包卸了）回到全部
    if (!shown.includes(/** @type {any} */ (view.filter))) view.filter = 'all';
    chips.hidden = shown.length < 2;
    replace(chips, shown.map((f) => h(`button.set-pkg-chip${f === view.filter ? '.is-on' : ''}`, {
      type: 'button', role: 'tab', 'aria-selected': String(f === view.filter),
      onclick: () => {
        view.filter = f;
        drawChips();
        update();
      },
    }, t(`pkg.filter.${f}`), h('span', String(count(f))))));
  };
  let round = 0;
  const update = async () => {
    const mine = ++round;
    // 包自己的字对不上、信息页里的设置项对得上的也列（`pkg-hits.js`，2026-12-12 主人）；有自己网页的设置不在信息页里，不算
    const settingsOf = (/** @type {any} */ p) => (dialog.sites?.get(p.package) ? [] : settingGroups(dialog, p.package).flatMap((g) => g.items));
    const matched = matchPackages(packages.filter((p) => view.filter === 'all' || pkgKinds(p, carried).includes(view.filter)), view.query, pkgWords, settingsOf);
    const hitsOf = new Map(matched.map((x) => [x.p.package, x.hits]));
    const rows = matched.map((x) => x.p);
    // 组里的包（基础系统）没在搜的时候收成一行；自己装的整段排在分组上面（`pkgListing`，2026-12-07 主人选的，原来分组排最前）
    const split = pkgGroupsOf(rows, dialog.pkgGroups, view.query);
    replace(list, pkgListing(split).map((x) => ('group' in x ? groupRow(dialog, x.group.group, x.group.members.length) : packageRow(dialog, x.row, false, hitsOf.get(x.row.package)))));
    coreGroup.hidden = !rows.length;
    const plain = view.filter === 'all' && !view.query.trim();
    for (const g of rest) g.hidden = !plain;
    // 网页组件：搜的时候列出对得上的；不搜的时候收成一行
    const searching = !!view.query.trim();
    const webOn = view.filter === 'all';
    webPart.hidden = true;
    webRow.hidden = !webOn || searching || !webCount;
    const webRows = webOn && searching ? await web.filter(view.query) : 0;
    if (mine !== round) return;
    webPart.hidden = !webRows;
    empty.hidden = rows.length + webRows + (webRow.hidden ? 0 : 1) > 0;
  };
  const find = findBox(view.query, t('pkg.search'), (query) => {
    view.query = query;
    update();
  });
  drawChips();
  update();
  web.count().then((n) => {
    webCount = n;
    webCountEl.textContent = t('pkg.group_count', { n });
    drawChips();
    update();
  });
  // 搜索框滚的时候钉在上面（2026-10-24 项目主人），筛选那一排跟着滚
  return [h('div.set-pkg-pin', find), h('div.set-pkg-tools', chips), empty, coreGroup, ...rest, webRow, webPart].filter(Boolean);
}

/**
 * 扩展的状态变了（订阅 `extensions` 推来的 `extension.changed`）：列表里那一项的状态、开关跟着换（核心不另推软件包的变化）。
 * 状态照图纸：关着的 `off`，`waiting` 算 `starting`。交回换没换。
 * @param {any} dialog @param {any} entry `extension.status` 的一项
 */
export function followExtension(dialog, entry) {
  const p = (dialog.packages ?? []).find((x) => x.package === entry?.package);
  // 程序不在、依赖缺了的核心不拉起，扩展推来的状态不盖它（缺的装回来了，`package.changed` 整项换）
  if (!p || BAD.has(p.status)) return false;
  const status = !entry.on ? 'off' : entry.state === 'waiting' ? 'starting' : entry.state;
  // 读到的「启用」那一项跟着换（设置页搜出来的那一行）
  const followed = followEnabled(dialog.got, p.package, entry.on);
  if (p.status === status && p.enabled === entry.on) return followed;
  dialog.packages = dialog.packages.map((x) => (x === p ? { ...x, status, enabled: entry.on } : x));
  return true;
}

/**
 * 列表上的一行；`child` 的在组那一层里，点了叠一层进信息页。`hits` 是搜到的它的设置项：名字下面一行写是哪几项，点了对到头一项。
 * @param {any} dialog @param {any} p @param {boolean} [child] @param {any[]} [hits]
 */
function packageRow(dialog, p, child = false, hits = []) {
  const t = (/** @type {string} */ key) => dialog.ctx.text(key);
  const id = p.package;
  const missing = p.status === 'program_missing';
  // 程序不在、依赖缺了的先写这个（核心不拉起，服务自然停着，不另写「服务已停止」）
  const bad = BAD.has(p.status);
  // 包开着、带的 MCP 服务有停下的：写「服务已停止」（核心的状态是好好的也照这个写）
  // 服务全被自制的同名服务替代了（F-9 补的 `covered`，`status` 照旧 `off`）：写「被自制的服务替代」，不当关着
  const control = controlFor(dialog, p, null);
  const state = p.covered === true && !bad ? h('span.set-pkg-status', t('pkg.covered'))
    : mcpStopped(p) && !bad ? h('span.set-pkg-status.is-warn', t('pkg.mcp_stopped'))
    : mcpNeedsLogin(p) && !bad ? h('span.set-pkg-status.is-warn', t('pkg.mcp_login'))
    : QUIET.has(p.status) ? null : h(`span.set-pkg-status${bad ? '.is-bad' : p.status === 'running' ? '.is-on' : ''}`, t(`pkg.status.${p.status}`));
  // 列表那一行的总闸照旧走 `package.enable`（核心照种类办），自己的开关照 `enabled`（扩展的跟着 `followExtension`）（上面先取好了）。
  // 关着的整行淡一档（核心 UX-1补：每个包都有开关，关了它带来的都不在）
  return h(`div.set-row.set-pkg.is-expandable${p.enabled === false ? '.is-off' : ''}`, {
    onclick: (/** @type {MouseEvent} */ e) => {
      if (/** @type {Element} */ (e.target).closest('.set-switch')) return;
      openInfo(dialog, id, child);
      if (hits.length) dialog.revealSetting(hits[0].key);
    },
  },
  pkgFace(dialog.ctx.core, p),
  h('div.set-text', h('div.set-name', h('span', p.name ?? id)), p.summary ? h('p.set-desc', p.summary) : null, hitLine(hits, t('pkg.sep'))),
  state, ...pkgTags(dialog, p), control ? h('div.set-control', control) : null,
  h('span.set-pkg-arrow', icon('chevron-right')));
}

/**
 * 装着的一个包的许可证（核心 PV-3：`package.info` 装着的那一份带 `license`，清单没写的没有）：照编号问一次记着；问不到的是 `null`。
 * @param {any} dialog @param {string} id
 * @returns {Promise<string|null>}
 */
function licenseOf(dialog, id) {
  dialog.licenses ??= new Map();
  if (!dialog.licenses.has(id)) {
    dialog.licenses.set(id, dialog.ctx.core.request('package.info', { package: id, source: false })
      .then((/** @type {any} */ got) => (typeof got?.license === 'string' && got.license ? got.license : null), () => null));
  }
  return dialog.licenses.get(id);
}

/**
 * 一行后面的小标签：接入方式（2026-11-12 项目主人：编号不再带接入方式；`accessTags`，最多三个）；一个都认不出的照旧写种类。
 * 出厂的内置包（`kind: builtin`，`base-*`）打头一个「内置」，后面接它带的（核心 PV-2 起 `package.list` 每一项带 `provides`，带技能、
 * 脚本的认得出来；2026-11-12 项目主人：内置的两个头都写「内置」），一共最多三个。
 * @param {any} dialog @param {any} p
 */
function pkgTags(dialog, p) {
  const tags = accessTags(p);
  const builtin = p?.kind === 'builtin' ? [dialog.ctx.text('pkg.kind.builtin')] : [];
  const names = [...builtin, ...tags.map((k) => dialog.ctx.text(`market.access.${k}`))].slice(0, ACCESS_MAX);
  if (!names.length) return [h('span.set-pkg-tag', dialog.ctx.text(`pkg.kind.${pkgTag(p)}`))];
  return names.map((name) => h('span.set-pkg-tag', name));
}

/** 进一个包的信息页（设置页的搜索点了软件包也走它）；从组那一层点进来的叠在它上面（`child`）。 @param {any} dialog @param {string} id @param {boolean} [child] */
export function openInfo(dialog, id, child = false) {
  const p = (dialog.packages ?? []).find((x) => x.package === id);
  dialog.openSub(p?.name ?? id, () => infoPage(dialog, id), { bare: true, child });
}

/** 列表上组的一行：图标、组名、一句说明，右边暗字几个、箭头，没有开关；点了进组那一层。 @param {any} dialog @param {any} g `groups` 的一项 @param {number} count */
function groupRow(dialog, g, count) {
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  return h('div.set-row.set-pkg.set-pkg-group.is-expandable', { onclick: () => dialog.openSub(g.name ?? g.id, () => groupPage(dialog, g.id), { bare: true }) },
    h('span.set-pkg-face', icon('package')),
    h('div.set-text', h('div.set-name', h('span', g.name ?? g.id)), g.summary ? h('p.set-desc', g.summary) : null),
    h('span.set-pkg-status', t('pkg.group_count', { n: count })),
    h('span.set-pkg-arrow', icon('chevron-right')));
}

/**
 * 组那一层：顶上卡片写组名、说明、几个软件包，管理员模式里多「全部卸载」「全部装回」（核心 BS-1 下中：`package.remove`、`package.install` 写组名）；
 * 下面组里的包一个一行（同列表），点了叠一层进信息页。每次画都照现在的列表重取（卸了、装回了跟着变）。
 * @param {any} dialog @param {string} id 组的编号
 */
function groupPage(dialog, id) {
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const g = (dialog.pkgGroups ?? []).find((/** @type {any} */ x) => x.id === id) ?? { id };
  const all = (dialog.packages ?? []).filter((/** @type {any} */ p) => Array.isArray(p.groups) && p.groups.includes(id));
  // 列的同列表：卸掉的出厂包照旧一行（开关关着），个数也照它；卸、装回照装着的、卸掉的有没有
  const shown = byInstalled(all.filter((/** @type {any} */ p) => p.status));
  const installed = shown.filter((/** @type {any} */ p) => !p.removed);
  const removed = all.filter((/** @type {any} */ p) => p.removed);
  const name = g.name ?? id;
  const act = async (/** @type {'package.remove'|'package.install'} */ method, /** @type {HTMLElement} */ button) => {
    if (method === 'package.remove' && !await confirmIn(button, { text: t('pkg.group_remove_ask', { name, n: installed.length }), yes: t('ask_yes'), no: t('ask_no') })) return;
    try {
      await dialog.ctx.core.request(method, { package: id });
      await dialog.reload();
    } catch (err) {
      dialog.toast(refusal(dialog, err));
    }
  };
  const actions = [
    installed.length ? h('button.set-btn.is-danger', { type: 'button', onclick: (/** @type {MouseEvent} */ e) => act('package.remove', /** @type {HTMLElement} */ (e.currentTarget)) }, t('pkg.group_remove')) : null,
    removed.length ? h('button.set-btn', { type: 'button', onclick: (/** @type {MouseEvent} */ e) => act('package.install', /** @type {HTMLElement} */ (e.currentTarget)) }, t('pkg.group_install')) : null,
  ].filter(Boolean);
  const card = h('div.set-pkg-info', h('div.set-pkg-card',
    h('span.set-pkg-face', icon('package')),
    h('div.set-pkg-card-text',
      h('div.set-pkg-card-name', name),
      g.summary ? h('p.set-pkg-card-desc', g.summary) : null,
      h('p.set-pkg-card-meta', t('pkg.group_packages', { n: shown.length })),
      actions.length ? h('div.set-pkg-card-actions', actions) : null)));
  return [card, shown.length ? h('section.set-group', h('div.set-rows', shown.map((/** @type {any} */ p) => packageRow(dialog, p, true)))) : null].filter(Boolean);
}

/**
 * 一个包右边的开关（列表那一行、信息页卡片同一个）：总闸（`model.js` 的 `pkgSwitch`），扩展照 `e`，别的照 `enabled`。
 * @param {any} dialog @param {any} p @param {any} e 扩展的状态（不是扩展的是 `null`）
 */
function controlFor(dialog, p, e) {
  const id = p.package;
  if (pkgSwitch(p).kind === 'required') return h('span.set-pkg-status', dialog.ctx.text('pkg.required'));
  if (e) return toggle(e.on, (on) => (on ? dialog.extensions.turnOn(e) : dialog.extensions.act('extension.disable', { package: id })));
  return switchFor(dialog, p);
}

/**
 * 总闸：`package.enable`、`package.disable`，回应是那一项，换进列表重画。扩展还有没批的能力（`needs_approval`）的进它的信息页、
 * 展开要批准的那一块（批了照 `extensions.js` 开）。程序不在的灰着。
 * @param {any} dialog @param {any} p
 */
function switchFor(dialog, p) {
  const id = p.package;
  const el = toggle(!!p.enabled, async (on) => {
    try {
      const got = await dialog.ctx.core.request(on ? 'package.enable' : 'package.disable', { package: id });
      dialog.packages = dialog.packages.map((x) => (x.package === id ? got : x));
      followEnabled(dialog.got, id, got?.enabled);
      dialog.drawBody();
      return true;
    } catch (err) {
      if (err?.reason === 'needs_approval') {
        dialog.extensions.asking.add(id);
        if (!dialog.sub.page) openInfo(dialog, id);
        else dialog.drawBody();
      } else dialog.toast(refusal(dialog, err));
      return false;
    }
  });
  if (p.status === 'program_missing') el.setAttribute('disabled', '');
  return el;
}

/**
 * 一个包的信息页（点进去的那一层）：每次画都照现在的列表、配置清单重取，开关、别处改了配置重画时跟着变。
 * @param {any} dialog @param {string} id
 */
/**
 * 一个包的信息页（2026-10-19 项目主人选的「极简：只有信息和动作」）：顶上一块——图标、名字、一句说明，下面一行暗字「版本 · 来源 · 作者 · 状态」（核心 F-12：
 * 来源照 `from`：出厂、官方软件源、社区软件源、本地，不照 `source`（那是装时的本机路径）；作者照 `author`；状态只写要留意的，红字是程序不在、依赖缺了），
 * 再一行上游仓库的地址（`upstream`，https 的才画成链接，新标签页开；2026-10-19 项目主人：每个软件包的页面都要有上游仓库地址），右边开关（必需的写「必需」）；
 * 再一行动作：打开页面（有后台页的；有自己网页的点了在新标签页开它）、重启（在跑的扩展、带 MCP 服务的包）、停止 / 启动（开着的扩展：只停、只起进程，核心 EX-9）、查看输出（停下的扩展）、卸载（点两下）。功能、权限不再列。
 * 下面：要批准权限的那一块（开的那一下还有没批的）、停下的扩展的输出、带的 MCP 服务；没有自己网页的再接它的设置项（有自己网页的，设置在它自己的网页里）。
 * @param {any} dialog @param {string} id
 */
function infoPage(dialog, id) {
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const p = (dialog.packages ?? []).find((x) => x.package === id);
  if (!p) return [h('p.set-empty', t('pkg.gone'))];
  const missing = p.status === 'program_missing';
  const site = !!dialog.sites?.get(id);
  // 有自己网页的，设置在它自己的网页里，这里不接
  const row = (/** @type {any} */ item) => coreRow(dialog, item, { mark: true });
  const groups = (site ? [] : settingGroups(dialog, id))
    .map((x) => ({ name: x.name, rows: x.items.map(row).filter(Boolean) }))
    .filter((x) => x.rows.length);
  const ext = dialog.extensions;
  const head = dialog.extensions.entries.has(id)
    // 扩展的状态跟着推送换（`extensions.js` 照它重画这一块）
    ? ext.custom(id, (/** @type {any} */ e) => infoCard(dialog, p, e))
    : infoCard(dialog, p, null);
  return [
    head,
    missing ? null : mcpGroup(dialog, p),
    webPartBlock(dialog, p),
    ...groups.map((/** @type {any} */ x) => groupBlock(x.name, x.rows)),
    // 平台接入的（没有自己网页的）：终端管理员在这个平台上的号，接在它的设置项后面
    // 带 `owner_builtin` 的平台（核心 SG-2，现在只有 voice）主人不用填号：不画
    !site && !missing && asksOwnerNumber(p.connection) ? ownerAccounts(dialog, p.connection.platform) : null,
  ].filter(Boolean);
}

/**
 * 信息页里一个包的设置项：照每一项归哪个包（`ownerOf`），一组一块；组就是这个包的写「设置」，别的组（联网搜索的「API 密钥和地址」）照组名。
 * 名字后面写「默认 / 已改」（W-1141）；核心给了 `sections` 的照它一组一张卡（`package-sections.js`）。照 `dialog.pages`（`config.schema`
 * 合成的）取，所以装了包要重读清单才有（`dialog.rereadPackages`，2026-12-07 主人：装完进详情看不到配置项，刷新后才有）。
 * @param {any} dialog @param {string} id
 * @returns {{name: string|null, items: any[]}[]}
 */
export function settingGroups(dialog, id) {
  const t = (/** @type {string} */ key) => dialog.ctx.text(key);
  const ids = new Set((dialog.packages ?? []).map((/** @type {any} */ x) => x.package));
  const valueOf = valueLookup(dialog.pages);
  return ((dialog.pages ?? []).find((/** @type {any} */ x) => x.id === 'packages')?.groups ?? [])
    .flatMap((/** @type {any} */ g) => {
      // 它的「启用」不画（顶上那块已经有开关，核心 UX-1）
      const items = ownSettings(g.items, id, (/** @type {any} */ item) => ownerOf(item, ids));
      const cards = cardsOf(items, sectionsOf(g), valueOf);
      if (!cards) return [{ name: g.id === id ? t('pkg.settings') : g.name, items }];
      // 没分组的那一张：这个包自己的组不写组名（W-1141），别的组（「API 密钥和地址」）照旧写它的组名
      return cards.map((c) => ({ name: c.id === null ? (g.id === id ? null : g.name) : c.name, items: c.items }));
    })
    .filter((x) => x.items.length);
}

/**
 * 从别处直接到「软件包」页这个包的信息页：设置页的搜索点了软件包、下载软件页详情里的「打开设置」（2026-12-07 主人：「如果能直接跳转，
 * 能省去我去软件包页里搜索、寻找的功夫」）。先换到软件包页（收掉开着的那一层），再滑进信息页。
 * @param {any} dialog @param {string} id
 */
export function jumpToInfo(dialog, id) {
  dialog.show('packages');
  openInfo(dialog, id);
}

/**
 * 核心软件包带的网页部分（外观包的 `theme.web`、别的种类的 `web`）：一行开关，停用、启用网页里加载的那一份，不碰核心那边的包
 * （2026-11-30 主人照推荐定：原来它在「网页」那一组里又列一次，同一个包出现两次）。网页没加载它的（网页软件没给票据、编号撞了）写一句。
 * @param {any} dialog @param {any} p `package.list` 的一项
 */
function webPartBlock(dialog, p) {
  if (typeof p?.web?.dir !== 'string' && typeof p?.theme?.web?.dir !== 'string') return null;
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const box = h('div.set-control');
  const draw = async () => {
    const list = await dialog.ctx.packages.list().catch(() => []);
    const w = list.find((/** @type {any} */ x) => x.id === p.package);
    if (!w) {
      replace(box, h('span.set-desc', t('pkg.web_part_absent')));
      return;
    }
    const on = w.state !== 'disabled';
    replace(box, toggle(on, async () => {
      await dialog.ctx.packages.set(p.package, { disabled: on });
      await draw();
    }));
  };
  draw();
  return groupBlock(null, [h('div.set-row', h('div.set-text', h('div.set-name', h('span', t('pkg.web_part'))), h('p.set-desc', t('pkg.web_part_desc'))), box)]);
}

/**
 * 信息页顶上那一块。`e` 是扩展的状态（不是扩展的是 `null`）：开关、重启、查看输出、要批准的那一块照它。
 * @param {any} dialog @param {any} p @param {any} e
 */
function infoCard(dialog, p, e) {
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const id = p.package;
  const bad = BAD.has(p.status);
  // 状态：扩展照它跑得怎样（停下的写为什么）；别的只写要留意的（好好的「已启用」、关着的「已停用」开关已经说了）
  const status = e ? stateText(t, e)
    : p.status === 'depends_missing' && p.missing?.length ? t('pkg.depends_missing', { names: packageNames(dialog.packages, p.missing).join(t('pkg.sep')) })
    : p.covered === true && !bad ? t('pkg.covered')
    : QUIET.has(p.status) ? null : t(`pkg.status.${p.status}`);
  const alarm = bad || failed(e);
  const from = typeof p.from === 'string' ? t(`pkg.from.${p.from}`) : null;
  const author = typeof p.author === 'string' && p.author.trim() ? p.author.trim() : null;
  // 下面一层还有同编号的、被它盖住的（核心 SD-1，`foldCovered` 挂上的 `covers`）：写盖过了哪一层的哪一版，那一份更新的注明（W-1106）
  const covers = (Array.isArray(p.covers) ? p.covers : []).map((/** @type {any} */ c) => {
    const layer = typeof c.layer === 'string' ? t(`pkg.from.${c.layer}`) : '';
    return t(c.newer ? 'pkg.covers_newer' : 'pkg.covers', { layer: layer.startsWith('pkg.') ? c.layer : layer, version: c.version ?? '' });
  });
  const meta = [p.version ? t('pkg.version', { version: p.version }) : null, from && !from.startsWith('pkg.') ? from : null, author, ...covers].filter(Boolean).join(' · ');
  const upstream = typeof p.upstream === 'string' && /^https:\/\/[^\s]+$/.test(p.upstream) ? p.upstream : null;
  const metaEl = meta || status ? h('p.set-pkg-card-meta', meta, meta && status ? ' · ' : null, status ? h(`span${alarm ? '.is-bad' : ''}`, status) : null) : null;
  // 许可证（核心 PV-3，W-1172）：`package.list` 不带，问一次 `package.info`（只查装着的），有才接在那一行后面
  if (metaEl) licenseOf(dialog, id).then((license) => { if (license) metaEl.append(' · ', t('pkg.license', { license })); });
  const control = controlFor(dialog, p, e);
  const stderr = e ? (Array.isArray(e.stderr) ? e.stderr.join('\n') : e.stderr ?? '') : '';
  const showing = !!e && dialog.extensions.showing.has(id);
  const actions = [
    p.page && !bad && dialog.ctx.backstage ? openButton(dialog, id) : null,
    e && e.state === 'running' ? h('button.set-btn', { type: 'button', onclick: () => dialog.extensions.act('extension.restart', { package: id }) }, t('ext.restart')) : null,
    // 只停、只起进程，不动开关（核心 EX-9，同 systemctl stop/start）：开着在跑、在起、在等重试的能停，开着停下的能起
    ...extensionRun(dialog, id, e),
    e && e.on && e.state === 'stopped' && stderr
      ? h('button.set-btn', { type: 'button', onclick: () => { dialog.extensions.toggleSet(dialog.extensions.showing, id); dialog.extensions.redraw(id); } }, t(showing ? 'ext.hide_output' : 'ext.show_output')) : null,
    removeButton(dialog, p),
    purgeButton(dialog, p),
  ].filter(Boolean);
  const caps = e?.capabilities ?? [];
  const unapproved = new Set(e?.unapproved ?? []);
  const ask = e && (dialog.extensions.asking.has(id) || (e.on && e.reason === 'needs_approval')) ? dialog.extensions.approval(e, caps, unapproved) : null;
  return h('div.set-pkg-info',
    h('div.set-pkg-card',
      pkgFace(dialog.ctx.core, p),
      h('div.set-pkg-card-text',
        h('div.set-pkg-card-name', p.name ?? id),
        p.summary ? h('p.set-pkg-card-desc', p.summary) : null,
        metaEl,
        upstream ? h('p.set-pkg-card-meta.set-pkg-upstream', h('span', t('pkg.upstream')),
          h('a', { href: upstream, target: '_blank', rel: 'noopener noreferrer', title: upstream }, h('span', upstream.replace(/^https:\/\//, '').replace(/\/$/, '')), icon('external-link'))) : null,
        actions.length ? h('div.set-pkg-card-actions', actions) : null),
      control ? h('div.set-control', control) : null),
    showing && stderr ? h('pre.set-ext-output', stderr) : null,
    ask);
}

/**
 * 停止、启动扩展的进程（核心 EX-9 的 `extension.stop`、`extension.start`，不改开关）：关着的没有这两个。
 * @param {any} dialog @param {string} id @param {any} e `extension.status` 的一项（不是扩展的是 `null`）
 */
function extensionRun(dialog, id, e) {
  const run = runAction(e);
  if (!run) return [];
  const [method, key] = run;
  return [h('button.set-btn', { type: 'button', onclick: () => dialog.extensions.act(method, { package: id }) }, dialog.ctx.text(key))];
}

/**
 * 「打开页面」：有自己网页的（接入通讯平台的页面服务，`status` 问得到端口；`dialog.sites` 记着）点了在新标签页打开那个网页（2026-10-19 项目主人：只留一个
 * 「打开页面」，新标签页打开就够了）；别的照旧跳到后台页的独立整页。
 * @param {any} dialog @param {string} id
 */
function openButton(dialog, id) {
  const t = (/** @type {string} */ key) => dialog.ctx.text(key);
  const pages = dialog.ctx.backstage;
  const open = (/** @type {MouseEvent} */ e) => {
    if (!dialog.sites?.get(id)) return openPage(dialog, id, e);
    e.preventDefault();
    pages.site.open(id).then((/** @type {string|null} */ why) => { if (why) dialog.toast(why); });
  };
  return h('a.set-btn.is-anchor', { href: pages.href(id), onclick: open }, t('pkg.open_backstage'));
}

/**
 * 卸载：只有自己装的、系统装的（核心 SD-1：卸掉只在 `etc/removed/` 记一笔，文件不动，能装回）、不是必需的才有（出厂的卸掉和关掉是一回事，照列表的开关）。先弹窗问一句（2026-10-20 项目主人：不要点两下）。
 * @param {any} dialog @param {any} p
 */
function removeButton(dialog, p) {
  if (p.required || p.layer === 'shipped' || p.removed) return null;
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const button = h('button.set-btn.is-danger', { type: 'button', onclick: async () => {
    if (!await confirmIn(button, { text: t('pkg.uninstall_ask', { name: p.name ?? p.package }), yes: t('ask_yes'), no: t('ask_no') })) return;
    try {
      await dialog.ctx.core.request('package.remove', { package: p.package });
      dialog.back();
      await dialog.reload();
    } catch (err) {
      dialog.toast(refusal(dialog, err));
    }
  } }, t('pkg.uninstall'));
  return button;
}

/**
 * 「卸载并删除配置」（W-1105，2026-11-05 项目主人：单独一个按钮）：核心 PK-5 起卸的时候能连包的配置目录 `etc/<编号>/` 一起删（`purge`）。
 * 能卸的包先问一次预览（`package.remove` 带 `preview: true`），预览里有 `config`（目录在、不是空的）才出这个按钮；旧核心的预览没有这一格，
 * 不出，也就不会带它不认的 `purge`。点了照删的路径问一句，再照 `purge: true` 卸。预览照包的编号、版本记在这一次打开的设置里，不每画一次问一次。
 * @param {any} dialog @param {any} p
 */
function purgeButton(dialog, p) {
  if (p.required || p.layer === 'shipped' || p.removed) return null;
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  /** @type {Map<string, Promise<{path: string|null, settings: number}|null>>} */
  const asked = (dialog.purgeable ??= new Map());
  const key = `${p.package}@${p.version ?? ''}`;
  if (!asked.has(key)) {
    // 有 `config` 这一格就出（PK-5补：只有设置、没有目录的也有，`{kept, settings}`）
    asked.set(key, dialog.ctx.core.request('package.remove', { package: p.package, preview: true })
      .then((/** @type {any} */ r) => {
        const c = r?.config;
        if (!c || typeof c !== 'object') return null;
        const path = typeof c.path === 'string' && c.path ? c.path : null;
        const settings = Number.isInteger(c.settings) && c.settings > 0 ? c.settings : 0;
        return path || settings ? { path, settings } : null;
      }, () => null));
  }
  const button = h('button.set-btn.is-danger', { type: 'button', hidden: true }, t('pkg.purge'));
  asked.get(key)?.then((left) => {
    if (!left) return;
    const home = dialog.ctx.host?.home ?? null;
    button.hidden = false;
    button.onclick = async () => {
      const name = p.name ?? p.package;
      const path = left.path && home ? tilde(left.path, home) : left.path;
      const ask = path && left.settings ? t('pkg.purge_ask_both', { name, path, n: left.settings })
        : path ? t('pkg.purge_ask', { name, path }) : t('pkg.purge_ask_settings', { name, n: left.settings });
      if (!await confirmIn(button, { text: ask, yes: t('pkg.purge'), no: t('ask_no') })) return;
      try {
        await dialog.ctx.core.request('package.remove', { package: p.package, purge: true });
        asked.delete(key);
        dialog.back();
        await dialog.reload();
      } catch (err) {
        dialog.toast(refusal(dialog, err));
      }
    };
  });
  return button;
}

/**
 * 拒绝时提示的话：别的包依赖它、卸不掉的（`package_depended`，卸载、关出厂的内置包时）写是哪几个依赖它（照名字）；别的照核心的话。
 * @param {any} dialog @param {any} err
 */
function refusal(dialog, err) {
  const by = err?.reason === 'package_depended' ? err.data?.by : null;
  if (Array.isArray(by) && by.length) return dialog.ctx.text('pkg.depended', { names: packageNames(dialog.packages, by).join(dialog.ctx.text('pkg.sep')) });
  return err?.message ?? String(err);
}

/** 平台接入那个软件的信息页上，终端管理员在这个平台上的号用的配置项（带占位，核心 O-3）。 */
const BINDING = 'external.bindings.<external>';
/**
 * 终端管理员是哪个本机账号（核心 `package-pages.md`「平台接入的软件」第 2 条）：核心 Y-12 中上起是机主，账号编号是注册时起的，不再固定叫
 * `admin`；改系统配置的只有机主，就是这个页面登录的账号。旧核心没有账号的照旧写 `admin`。
 * @param {any} ctx
 */
const machineOwner = (ctx) => ctx.host?.account ?? 'admin';

/**
 * 「终端管理员的 QQ 号」（2026-10-10 项目主人选 B：放在平台接入那个软件的信息页上，只填号码）：一个号一块，✕ 删掉，＋ 加一个。头替人写成
 * `external.bindings.<平台>:<号>`，值是本机账号：标的是终端管理员（机主，`machineOwner`）；账号那一列不画，多用户以后再加。平台照 `package.list` 的
 * `connection.platform`，不写死 QQ。写在系统配置，当场生效。
 * @param {any} dialog @param {string} platform
 */
function ownerAccounts(dialog, platform) {
  const ctx = dialog.ctx;
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => ctx.text(key, fields);
  const prefix = `${platform}:`;
  const numbers = Object.keys(dialog.got?.items ?? {})
    .map((key) => splitKey(key))
    .filter((parts) => parts.length === 3 && parts[0] === 'external' && parts[1] === 'bindings' && parts[2].startsWith(prefix))
    .map((parts) => parts[2].slice(prefix.length));
  const item = (/** @type {string} */ number) => itemFor(dialog.schema, dialog.got, BINDING, { external: `${prefix}${number}` });
  const save = async (/** @type {string} */ number, /** @type {any} */ change) => {
    const it = item(number);
    if (!it) return;
    const why = await dialog.save(it, change);
    if (why) dialog.toast(why);
  };
  const name = ctx.text(`platforms.${platform}`);
  const label = t('pkg.owner_accounts', { platform: name.startsWith('platforms.') ? platform : name });
  const chips = numbers.map((n) => h('span.set-chip', h('span', n), h('button', { type: 'button', 'aria-label': '×', onclick: () => save(n, { unset: true }) }, icon('x'))));
  const add = h('button.set-chip.is-add', { type: 'button', title: ctx.text('add'), 'aria-label': ctx.text('add') }, icon('plus'));
  add.addEventListener('click', () => {
    const field = textField('', 'text', '', (text) => {
      const n = text.trim();
      if (!n) return;
      if (!/^[^\s]{1,64}$/u.test(n)) {
        dialog.toast(t('pkg.owner_bad'));
        return;
      }
      if (!numbers.includes(n)) save(n, { value: machineOwner(ctx) });
    });
    field.placeholder = t('pkg.owner_hint');
    add.replaceWith(field);
    field.focus();
  });
  return h('section.set-group', h('div.set-rows', h('div.set-row',
    h('div.set-text', h('div.set-name', h('span', label)), h('p.set-desc', t('pkg.owner_desc'))),
    h('div.set-control', h('div.set-chips', chips, add)))));
}

/**
 * 「MCP 服务」一组（核心 X-4）：一个服务一行，名字，下面写现在怎样（同扩展的「运行」），停了有标准错误的能点开看；组头「重启」
 * （`package.restart`：扩展连进程带服务，`bundle` 重启它的服务；包关着的不出）。状态照推送来的列表当场换（`packages-feed.js`）。
 * @param {any} dialog @param {any} p
 */
function mcpGroup(dialog, p) {
  const list = p.mcp ?? [];
  if (!list.length) return null;
  const t = (/** @type {string} */ key, /** @type {any} */ fields) => dialog.ctx.text(key, fields);
  const on = p.enabled !== false;
  // 都被自制的同名服务替代了的不给「重启」：重启的是这个包的服务，它们不起
  const restart = on && !list.every((s) => s.covered) ? h('button.set-btn.is-small', { type: 'button', onclick: async () => {
    try {
      const got = await dialog.ctx.core.request('package.restart', { package: p.package });
      if (got?.package) dialog.packages = dialog.packages.map((x) => (x.package === got.package ? got : x));
    } catch (err) {
      dialog.toast(err?.message ?? String(err));
    }
    dialog.drawBody();
  } }, t('pkg.mcp_restart')) : null;
  const rows = list.map((s) => serverRow(dialog, `${p.package}/${s.name}`, s, { on }));
  return h('section.set-group', h('div.set-group-head', h('h3.set-group-name', t('pkg.mcp')), restart), h('div.set-rows', rows));
}
