// @ts-check
//! 「下载软件」页（软件市场；蓝图 `web.md`「设置页」第 12a 条，核心设计 37「软件源」）：顶上搜索、「N 个可升级」、刷新，两排筛选，
//! 下面卡片墙；点卡片进详情（`package.install {source, preview: true}` 只照索引说，不下载），安装、升级带进度（`package.progress`）。
//! 拿到的那一份记在 `dialog.market`，搜什么、筛哪个记在 `dialog.marketView`（重画、关了再开还是它）。

import { h, icon, hasIcon, replace } from '../../src/lib/dom.js';
import { leave } from '../../src/lib/motion.js';
import { bytes, short } from '../../src/lib/format.js';
import { pkgFace } from './logos.js';
import { hostedByDriver, infoHosted } from '../../src/lib/packages.js';
import { STATUS_FILTERS, QUICK_KINDS, SORTS, shownOf, sortedBy, sortsAvailable, actionOf, faceOf, needsLook, hasProgram, providesLine, percentOf, capabilityRows, newCapabilities, conflictsOf, toolRows, approveOf, accessTags, marksOf, upgradeIds, dependsOf, requiredByOf, dependState, hasInfoPage } from './market-model.js';
import { confirmIn } from './confirm.js';
import { Downloads } from './downloads.js';
import { barLabel, downloadsEntry } from './downloads-view.js';
import { packageNames } from './model.js';
import { jumpToInfo } from './core-packages.js';

/** 搜索框停多久再筛（边打边筛；输入法选字时不筛） */
const TYPE_MS = 120;

/**
 * @typedef {{list: any[], generated: string|null, stale: string|null, up: any|null, error: string|null, loading: boolean,
 *   previews: Map<string, Promise<any>>, refreshing: boolean, seen: Set<string>, searched?: {query: string, list: any[]}|null}} Market
 *   `searched`：核心照搜索词搜出来的（`package.search {query}`，搜索框有字时）
 */

/** @param {any} dialog @returns {Market} */
const stateOf = (dialog) => (dialog.market ??= { list: [], generated: null, stale: null, up: null, error: null, loading: false, previews: new Map(), refreshing: false, seen: new Set() });

/**
 * 下载队列（`downloads.js`，设置包给的那一份；没给的自己开一份）：装、升、卸都排进去，在装哪一个、排着哪几个、没成的原因都照它。
 * 这个设置框开着的时候听它：进度换数只换进度条，别的重画。
 * @param {any} dialog @returns {Downloads}
 */
function dlOf(dialog) {
  const dl = (dialog.downloads ??= new Downloads());
  if (!dialog.marketHears) {
    const stop = dl.listen((what) => {
      if (!dialog.isOpen) return stop();
      if (what === 'progress') drawProgress(dialog);
      else redraw(dialog);
    });
    dialog.marketHears = true;
  }
  return dl;
}

/** 能升级的编号 @param {Market} m */
const upgradableOf = (m) => new Set((m.up?.upgrades ?? []).map((/** @type {any} */ u) => u.package));

/**
 * 读一遍：`package.search {}`（不写词列出全部）和 `package.upgrades`；`force` 先 `package.sync {force: true}`（刷新）。读完重画（还在这一页、没点进一层的）。
 * @param {any} dialog @param {boolean} [force]
 */
export async function loadMarket(dialog, force = false, draw = true) {
  const m = stateOf(dialog);
  m.loading = true;
  try {
    if (force) await dialog.ctx.core.request('package.sync', { force: true });
    const got = await dialog.ctx.core.request('package.search', {});
    m.list = Array.isArray(got?.packages) ? got.packages : [];
    m.generated = got?.generated ?? null;
    m.stale = got?.stale ?? null;
    m.error = null;
    m.up = await dialog.ctx.core.request('package.upgrades', {}).catch(() => null);
    m.previews.clear();
    // 列表重读了（装了、卸了、刷新）：搜出来的那一份也作废，画的时候照搜索词重搜
    m.searched = null;
  } catch (err) {
    m.error = /** @type {any} */ (err)?.data?.why ?? /** @type {any} */ (err)?.message ?? String(err);
    if (!m.list.length) m.list = [];
  } finally {
    m.loading = false;
    if (draw) redraw(dialog);
  }
}

/** 进度条至少留多久（毫秒） */
const BAR_MIN_MS = 600;

/** 还在这一页的重画：列表那一层（点进详情的重画详情） @param {any} dialog */
function redraw(dialog) {
  if (!dialog.isOpen || dialog.current !== 'market' || dialog.query || dialog.editing?.()) return;
  dialog.drawBody();
}

/**
 * 推来的（设置框的 `onPush` 先给这里看）：下载进度换按钮上那一条；装了、卸了（`package.change` 推的）重问一遍。
 * @param {any} dialog @param {string} method @param {any} params
 */
export function marketPush(dialog, method, params) {
  const m = dialog.market;
  if (!m) return;
  // 下载进度归下载队列记（设置包听着核心推来的），这里只管装了、卸了重问
  if (method === 'package.changed' && !dlOf(dialog).active) {
    clearTimeout(m.changedTimer);
    m.changedTimer = setTimeout(() => loadMarket(dialog).catch(() => {}), 200);
  }
}

/** 正在装的那一个：页面上所有画着它的进度条换数（卡片、详情各一个） @param {any} dialog */
function drawProgress(dialog) {
  const id = dlOf(dialog).running?.id;
  if (!id || !dialog.panel) return;
  for (const el of dialog.panel.querySelectorAll(`[data-market-busy="${CSS.escape(id)}"]`)) fillBar(dialog, /** @type {HTMLElement} */ (el));
}

/** 一条进度：底色铺满、主色从左长过去，写「下载中 42%」（先下依赖的写依赖的名字；字同下载的窗，`barLabel`） @param {any} dialog @param {HTMLElement} el */
function fillBar(dialog, el) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  const job = dlOf(dialog).running;
  if (!job) return;
  const pct = job.kind === 'remove' ? null : percentOf(job.progress);
  el.style.setProperty('--mk-pct', `${pct ?? 0}%`);
  const label = /** @type {HTMLElement} */ (el.querySelector('.mk-bar-label'));
  if (label) label.textContent = barLabel(t, job, (id) => nameOf(m, id));
}

/** @param {Market} m @param {string} id */
const nameOf = (m, id) => m.list.find((p) => p.package === id)?.name ?? id;

/**
 * 整页。第一次进来先读；读着的写「正在读软件源…」。
 * @param {any} dialog
 */
export function drawMarket(dialog) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  if (!m.generated && !m.error && !m.loading) loadMarket(dialog).catch(() => {});
  if (!m.generated && !m.error) return [h('p.set-empty', t('market.loading'))];
  if (m.error && !m.list.length) {
    // 连不上软件源、本机也没有
    return [h('div.mk-offline', h('strong', t('market.unreachable')), h('code.mk-why', m.error),
      h('button.set-btn', { type: 'button', onclick: () => { m.error = null; m.generated = null; loadMarket(dialog, true).catch(() => {}); redraw(dialog); } }, t('market.retry')))];
  }
  const view = (dialog.marketView ??= { query: '', filter: 'all', kind: null, sort: 'default' });
  view.sort ??= 'default';
  const upgradable = upgradableOf(m);
  const grid = h('div.mk-grid');
  const empty = h('p.set-empty', { hidden: true }, t('market.no_match'));
  const statusChips = h('div.set-pkg-chips.mk-chips', { role: 'tablist' });
  const extra = h('div.mk-extra');
  const chip = (/** @type {string} */ f, /** @type {boolean} */ on, /** @type {number} */ n, /** @type {() => void} */ go) => h(`button.set-pkg-chip${on ? '.is-on' : ''}${n ? '' : '.is-off'}`, {
    type: 'button', role: 'tab', 'aria-selected': String(on), onclick: go,
  }, t(`market.filter.${f}`), h('span', String(n)));
  const update = () => {
    // 有搜索词的照核心搜出来的那一份（核心各种语言的名字、说明、来源仓库都认，照它给的先后排），回来以前先照当前语言的字筛着
    // （2026-12-02 主人：搜 voice 搜不到「朗读」——中文名、中文说明里都没有 voice）
    const q = view.query.trim();
    const fromCore = q && m.searched?.query === q ? m.searched.list : null;
    const got = shownOf(fromCore ?? m.list, view, upgradable, !!fromCore);
    const quick = /** @type {readonly string[]} */ (QUICK_KINDS);
    // 快速筛选的那几种一个都没有时照样留着（灰着），别的种类没了的回到不筛
    if (view.kind && !quick.includes(view.kind) && !got.kinds.includes(/** @type {any} */ (view.kind))) view.kind = null;
    replace(statusChips, [
      ...STATUS_FILTERS.map((f) => chip(f, view.filter === f, got.counts[f], () => { view.filter = f; update(); })),
      // 一道细竖线隔开，后面是常用的几种：点了筛、再点去掉
      h('i.mk-chips-sep', { 'aria-hidden': 'true' }),
      ...quick.map((k) => chip(k, view.kind === k, got.counts[k] ?? 0, () => { view.kind = view.kind === k ? null : k; update(); })),
      // 菜单里选的别的种类接在后面，点了去掉
      view.kind && !quick.includes(view.kind) ? h('button.set-pkg-chip.is-on.mk-kind-on', { type: 'button', title: t('market.kind_clear'), onclick: () => { view.kind = null; update(); } },
        kindName(dialog, view.kind), icon('x')) : null,
    ]);
    filterBtn.classList.toggle('is-on', !!view.kind || view.sort !== 'default');
    kindsNow = got;
    // 照默认排的、是核心搜出来的：照核心给的先后（名字对得上的在前）；另选了排法的照旧本地排
    const ordered = fromCore && view.sort === 'default' ? got.list : sortedBy(got.list, view.sort);
    replace(grid, ordered.map((p) => card(dialog, p, upgradable)));
    empty.hidden = got.list.length > 0;
    replace(extra, view.filter === 'upgradable' ? upgradeExtras(dialog) : []);
    dialog.body.scrollTop = 0;
  };
  const input = /** @type {HTMLInputElement} */ (h('input.set-pkg-find-input', { type: 'search', value: view.query, placeholder: t('market.search'), 'aria-label': t('market.search'), spellcheck: 'false', autocomplete: 'off' }));
  let composing = false;
  /** @type {any} */
  let timer = 0;
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; input.dispatchEvent(new Event('input')); });
  input.addEventListener('input', () => {
    if (composing) return;
    clearTimeout(timer);
    timer = setTimeout(() => { view.query = input.value; update(); search(); }, TYPE_MS);
  });
  /** 请核心照搜索词搜（停打一会儿再问）；回来时搜索词变了的不要 */
  const search = () => {
    const asked = view.query.trim();
    if (!asked || m.searched?.query === asked) return;
    dialog.ctx.core.request('package.search', { query: asked }).then((got) => {
      if (view.query.trim() !== asked || !Array.isArray(got?.packages)) return;
      m.searched = { query: asked, list: got.packages };
      if (input.isConnected) update();
    }, () => {});
  };
  /** 现在的个数（筛选菜单照它写） @type {any} */
  let kindsNow = null;
  // 排序（核心设计 54）和按种类筛（2026-10-21 项目主人：给一个筛选的图标，照包的种类筛；种类照核心给的动态出，以后加了种类不用改网页）
  // 合成一个筛选的图标（2026-12-01 主人：两个按钮合成一个，还是用筛选的图标）：点开一个菜单，上面一组排序、下面一组种类；不是默认的
  // 排法、筛了种类的，图标染上强调色。一个包都没有那一格的排法灰着
  const can = sortsAvailable(m.list);
  if (!can[view.sort]) view.sort = 'default';
  const filterBtn = /** @type {HTMLButtonElement} */ (h('button.icon-button.mk-filter', {
    type: 'button', title: t('market.sort_and_kinds'), 'aria-label': t('market.sort_and_kinds'),
    onclick: () => openKinds(dialog, filterBtn, kindsNow, view, can, update),
  }, icon(hasIcon('list-filter') ? 'list-filter' : 'sliders-horizontal')));
  const ups = upgradable.size
    ? h('button.mk-ups', { type: 'button', onclick: () => { view.filter = 'upgradable'; update(); } }, t('market.upgrades', { n: upgradable.size }))
    : null;
  const refresh = /** @type {HTMLButtonElement} */ (h(`button.icon-button.mk-refresh${m.refreshing ? '.is-spin' : ''}`, {
    type: 'button', title: t('market.refresh'), 'aria-label': t('market.refresh'), disabled: m.refreshing,
    onclick: async () => {
      m.refreshing = true;
      refresh.disabled = true;
      refresh.classList.add('is-spin');
      await loadMarket(dialog, true);
      m.refreshing = false;
      if (!m.error) dialog.toast(t('market.refreshed', { n: m.list.length }));
      redraw(dialog);
    },
  }, icon('rotate-cw')));
  // 索引的时刻只在有能升级的时候写（2026-10-22 项目主人：平常不用看到）；连不上、用的旧索引的那一句照旧一直写
  const meta = m.stale ? h('p.mk-meta', t('market.stale', { at: whenOf(m.generated) }))
    : upgradable.size ? h('p.mk-meta', t('market.meta', { at: whenOf(m.generated), n: m.list.length })) : null;
  update();
  search();
  // 搜索框、排序、筛选那一排和下面一排筛选钉在上面，往下滚只滚卡片（发版前 check 55，2026-11-12 项目主人：「向下滚动不应该把搜索框、
  // 筛选之类的东西也滚上去」）；照已安装页的 `.set-pkg-pin`
  return [h('div.set-pkg-pin.mk-pin', h('div.set-pkg-tools.mk-tools', h('label.set-pkg-find', icon('search'), input), filterBtn, ups, refresh, downloadsEntry(dialog.ctx, dlOf(dialog))), meta, statusChips),
    extra, empty, grid];
}

/** 索引的时刻：本地的「10月21日 09:30」 @param {string|null} at */
function whenOf(at) {
  if (!at) return '';
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * 一张卡片：图标、名字、版本、一句说明，最下面「官方」「社区」（被拉黑的「被拉黑」，不支持本机系统的再接「不支持当前系统」）和按钮；点别处进详情。
 * @param {any} dialog @param {any} p @param {Set<string>} upgradable
 */
function card(dialog, p, upgradable) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  const face = faceOf(p);
  // 不支持本机系统的（核心 PL-2）在「官方」「社区」后面接「不支持当前系统」，同一种小标签
  const tags = marksOf(p).map((k) => (k === 'blocked'
    ? h('span.mk-tag.is-blocked', { title: String(p.blocked) }, t('market.blocked'))
    : h(`span.mk-tag${k === 'official' ? '.is-official' : ''}`, t(`market.${k}`))));
  const fresh = !m.seen.has(p.package);
  m.seen.add(p.package);
  return h(`div.mk-card${fresh ? '.is-new' : ''}`, { role: 'button', tabindex: '0', 'data-mk-card': p.package, onclick: (/** @type {Event} */ e) => { if (!(/** @type {HTMLElement} */ (e.target)).closest('button')) openDetail(dialog, p.package); },
    onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(dialog, p.package); } },
    h('div.mk-card-head', pkgFace(dialog.ctx.core, p, hasIcon(face) ? face : 'package', '.mk-face', typeof p.source === 'string' ? p.source : null),
      h('div.mk-card-title', h('strong', p.name ?? p.package), h('span.mk-version', p.version ?? ''),
        // 下载次数（核心设计 54；软件源给了才写）
        typeof p.downloads === 'number' ? h('span.mk-downloads', { title: t('market.downloads_n', { n: p.downloads.toLocaleString() }) }, icon('download'), short(p.downloads)) : null)),
    h('p.mk-summary', p.summary ?? ''),
    // 接入方式的标签（2026-11-12 项目主人：编号不再带接入方式）：脚本、技能、MCP、带程序……，和官方、社区那一个排在一起
    h('div.mk-card-foot', h('div.mk-tags', ...tags, ...accessTags(p).map((k) => h('span.mk-tag.mk-access', t(`market.access.${k}`)))), actionButton(dialog, p, upgradable, false)),
    dlOf(dialog).problems[p.package] ? h('p.mk-problem', dlOf(dialog).problems[p.package]) : null);
}

/**
 * 按钮：没装的「安装」、装着的「已安装」（悬停变「卸载」）、能升级的「升级」、在装的一条进度、排着队的「排队中」（悬停变「取消」）；
 * 被拉黑的不画。装着一个的时候别的照样能点，点了排进下载队列（2026-12-01 主人：原来别的全灰着）。`big` 是详情里那个大的。
 * @param {any} dialog @param {any} p @param {Set<string>} upgradable @param {boolean} big
 */
function actionButton(dialog, p, upgradable, big) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  const dl = dlOf(dialog);
  const kind = actionOf(p, upgradable, dl.running?.id ?? null, new Set(dl.queue.map((j) => j.id)));
  const cls = big ? '.mk-action.is-big' : '.mk-action';
  if (kind === 'blocked') return null;
  if (kind === 'busy') {
    const bar = h(`div${cls}.mk-bar`, { 'data-market-busy': p.package }, h('span.mk-bar-label'));
    fillBar(dialog, bar);
    return bar;
  }
  if (kind === 'queued') {
    return h(`button.set-btn${cls}.mk-queued`, { type: 'button', title: t('downloads.cancel'), onclick: () => dl.cancel(p.package) },
      h('span.mk-when-idle', t('downloads.queued')), h('span.mk-when-hover', t('downloads.cancel')));
  }
  if (kind === 'installed') {
    // 悬停变「卸载」（2026-10-21 项目主人），点了先弹窗问
    // 刚装好的：鼠标还停在上面，移开过一次才悬停变「卸载」
    const just = dl.just === p.package;
    return h(`button.set-btn${cls}.mk-installed${just ? '.is-just' : ''}`, {
      type: 'button', title: just ? undefined : t('market.uninstall'), onclick: () => uninstall(dialog, p),
      onpointerleave: (/** @type {Event} */ e) => {
        if (dl.just === p.package) dl.just = null;
        const el = /** @type {HTMLElement} */ (e.currentTarget);
        el.classList.remove('is-just');
        el.title = t('market.uninstall');
      },
    },
      h('span.mk-when-idle', t('market.installed')), h('span.mk-when-hover', t('market.uninstall')));
  }
  const up = (m.up?.upgrades ?? []).find((/** @type {any} */ u) => u.package === p.package);
  return h(`button.set-btn.is-primary${cls}`, {
    type: 'button', title: kind === 'upgrade' && up ? `${up.from} → ${up.to}` : undefined,
    onclick: () => (kind === 'upgrade' ? (big ? upgradeSeen(dialog, p.package) : upgrade(dialog, [p.package])) : install(dialog, p, big)),
  }, t(kind === 'upgrade' ? 'market.upgrade' : 'market.install'));
}

/** 看一眼（只照索引说，不下载）：同一个编号只问一次，刷新了重问 @param {any} dialog @param {string} id */
/**
 * 一个包的信息（`package.info`，没装的照软件源答）：「提供」那一行要它的 `tools`（核心 PV-1，看一眼的回应、搜索的那一行里都没有；W-1084）。
 * 问一次记着，问不到的是 `null`。
 * @param {any} dialog @param {string} id @returns {Promise<any>}
 */
function infoOf(dialog, id) {
  const m = stateOf(dialog);
  if (!m.infos) m.infos = new Map();
  if (!m.infos.has(id)) m.infos.set(id, dialog.ctx.core.request('package.info', { package: id }).catch(() => null));
  return m.infos.get(id);
}

function previewOf(dialog, id) {
  const m = stateOf(dialog);
  if (!m.previews.has(id)) m.previews.set(id, dialog.ctx.core.request('package.install', { source: id, preview: true }));
  return /** @type {Promise<any>} */ (m.previews.get(id));
}

/**
 * 装：卡片上点的先看一眼，要权限、要一起装依赖的先开详情给人看（再点一次才装）；详情里点的直接装。
 * @param {any} dialog @param {any} p @param {boolean} fromDetail
 */
async function install(dialog, p, fromDetail) {
  const dl = dlOf(dialog);
  if (dl.status(p.package)) return;
  delete dl.problems[p.package];
  if (!fromDetail) {
    try {
      if (needsLook(await previewOf(dialog, p.package))) { openDetail(dialog, p.package); return; }
    } catch (err) {
      dl.problems[p.package] = problemText(dialog, err);
      redraw(dialog);
      return;
    }
  }
  // 详情里点的：人看过要的能力了，照预览一起批（核心 PK-3 上的 `approve`；卡片上直接点的都是不要能力、不带依赖的，W-1109）
  const approve = fromDetail ? approveOf(await previewOf(dialog, p.package).catch(() => null), p.package) : null;
  run(dialog, p.package, 'install', p.name ?? p.package, () => dialog.ctx.core.request('package.install', approve ? { source: p.package, approve } : { source: p.package }), (got) => {
    const name = p.name ?? p.package;
    // 带程序的装好了照旧默认不开（核心照设计 37 第四节第 4 条）：提示到软件包页打开它
    dialog.toast(dialog.ctx.text(got?.enabled === false ? 'market.done_off' : 'market.done', { name }));
  });
}

/**
 * 升级一个软件（全部升级也是一个个排，`upgradeEach`）；`approve` 是一起批的能力（人看过了的才有，W-1109）。
 * @param {any} dialog @param {string[]} ids @param {Record<string, string[]>|null} [approve]
 */
async function upgrade(dialog, ids, approve = null) {
  const name = nameOf(stateOf(dialog), ids[0]);
  const params = { packages: ids, ...(approve ? { approve } : {}) };
  run(dialog, ids[0], 'upgrade', name, () => dialog.ctx.core.request('package.upgrade', params), (got) => {
    const n = (got?.upgraded ?? []).length;
    dialog.toast(dialog.ctx.text('market.upgraded', { n }));
  });
}

/**
 * 装、升、卸的共用：排进下载队列（`downloads.js`），轮到了才发请求；拒了的话写在那张卡片下面（队列记着），成了重问一遍再提示。
 * @param {any} dialog @param {string} id @param {import('./downloads.js').Kind} kind @param {string} name 下载的窗里写的名字
 * @param {() => Promise<any>} call @param {(got: any) => void} done
 */
function run(dialog, id, kind, name, call, done) {
  let started = 0;
  dlOf(dialog).add({
    id, kind, name,
    call: () => {
      started = performance.now();
      return call();
    },
    // 进度条至少留一会儿、列表重读完了再换成「已安装」：太快的一闪而过、中间闪回「安装」都像在闪（2026-10-21 项目主人）
    // 配置清单（`config.schema`）也跟着重读：新包的配置项在里面，核心装包时不推 `config.changed`（2026-12-07 主人：装完去软件包页看不到
    // 配置项，刷新后才有）。在下载软件页的由下载队列办完时重画，在别的页的（关了详情去了软件包页）读完当场画
    settle: () => Promise.all([loadMarket(dialog, false, false).catch(() => {}), reread(dialog), new Promise((r) => setTimeout(r, Math.max(0, BAR_MIN_MS - (performance.now() - started))))]).then(() => {}),
    done,
    problem: (err) => problemText(dialog, err),
  });
}

/**
 * 装、升、卸完重读配置清单和软件包列表（`dialog.rereadPackages`）：软件包页当场有它、它的配置项也有（订没订着软件包推送都读：推送只换
 * 列表那一项，不带配置项）。读不到的不拦着这一件办完。 @param {any} dialog
 */
function reread(dialog) {
  return Promise.resolve(dialog.rereadPackages?.(dialog.current !== 'market')).catch(() => {});
}

/** 核心拒的话（蓝图第 12a 条第 8 条） @param {any} dialog @param {any} err */
function problemText(dialog, err) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  switch (err?.reason) {
    case 'unknown_package': return t('market.bad.unknown');
    // 缺的写名字和要的版本（「语音输入 >=0.2.0」），不写清单原样的编号（2026-12-04 主人选的）
    case 'depends_missing': return t('market.bad.depends', { names: packageNames(stateOf(dialog).list, err.data?.missing ?? []).join('、') });
    case 'wrong_target': return t('market.bad.target');
    case 'download_failed': return `${t('market.bad.download')}：${err.data?.why ?? ''}`;
    case 'package_conflict': return conflictText(dialog, err);
    default: return err?.message ?? String(err);
  }
}

/**
 * 名字和已有的撞了（核心的 `package_conflict`）：照 `data.conflicts` 一处一句，「命令 tui 已由已安装的「终端界面」提供」，几处就写几句；
 * 包名照装着的、软件源里的找，找不到的写编号。核心没列是哪几处的照核心的原话（2026-11-30 主人）。
 * @param {any} dialog @param {any} err
 */
function conflictText(dialog, err) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const list = conflictsOf(err?.data?.conflicts);
  if (!list.length) return err?.message ?? String(err);
  const kindOf = (/** @type {string} */ k) => { const got = t(`market.conflict.kind.${k}`); return got === `market.conflict.kind.${k}` ? k : got; };
  const installed = (/** @type {string} */ id) => (dialog.packages ?? []).find((/** @type {any} */ p) => p.package === id)?.name;
  return list.map((c) => {
    const kind = kindOf(c.kind);
    if (c.core) return t('market.conflict.core', { kind, name: c.name });
    if (c.layer) {
      const layer = t(`market.conflict.layer.${c.layer}`);
      return t('market.conflict.layer_line', { kind, name: c.name, layer: layer === `market.conflict.layer.${c.layer}` ? c.layer : layer });
    }
    const id = c.package ?? '';
    return t('market.conflict.package', { kind, name: c.name, owner: installed(id) ?? nameOf(stateOf(dialog), id) });
  }).join(t('market.conflict.sep'));
}

/**
 * 「可升级」那一页顶上多「全部升级」，下面一组暗字写不升的为什么（来源仓库变了、软件源里没了、被拉黑、不升的）。
 * @param {any} dialog
 */
function upgradeExtras(dialog) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  const up = m.up ?? {};
  const all = (up.upgrades ?? []).length
    ? h('div.mk-upall', h('button.set-btn.is-primary', { type: 'button', disabled: (up.upgrades ?? []).every((/** @type {any} */ u) => !!dlOf(dialog).status(u.package)), onclick: () => confirmAll(dialog) }, t('market.upgrade_all')))
    : null;
  const why = [
    ...(up.moved ?? []).map((/** @type {any} */ x) => t('market.skip.moved', { name: nameOf(m, x.package) })),
    ...(up.gone ?? []).map((/** @type {any} */ x) => t('market.skip.gone', { name: nameOf(m, typeof x === 'string' ? x : x.package) })),
    ...(up.blocked ?? []).map((/** @type {any} */ x) => t('market.skip.blocked', { name: nameOf(m, x.package), reason: x.reason ?? '' })),
    ...(up.held ?? []).map((/** @type {any} */ x) => t('market.skip.held', { name: nameOf(m, typeof x === 'string' ? x : x.package) })),
  ];
  return [all, why.length ? h('div.mk-skips', why.map((w) => h('p', w))) : null].filter(Boolean);
}

/**
 * 详情里点的升级：人在详情里看过新版要的能力了，先问一次升级的预览，照它一起批（W-1109）；问不到的照旧升、不批。
 * @param {any} dialog @param {string} id
 */
async function upgradeSeen(dialog, id) {
  const got = await dialog.ctx.core.request('package.upgrade', { packages: [id], preview: true }).catch(() => null);
  await upgrade(dialog, [id], approveOf(got));
}

/**
 * 全部升级：先看一眼（`preview`），弹窗一个软件两行：名字、右边「旧版本 → 新版本」（不折行），下面只在新版要了没批过的能力时写一行
 * 「新增权限：…」（批过的不列，2026-11-30 主人：「（已批）很让人难绷」）；再是注意、下载多大，确认了才升，确认就照预览一起批能力
 * （核心 PK-3 上，W-1109）。 @param {any} dialog
 */
async function confirmAll(dialog) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  let got;
  try {
    got = await dialog.ctx.core.request('package.upgrade', { preview: true });
  } catch (err) {
    dialog.toast(problemText(dialog, err));
    return;
  }
  const rows = (got?.upgrades ?? []).map((/** @type {any} */ u) => {
    const fresh = newCapabilities(u.capabilities);
    const name = nameOf(m, u.package);
    return h('li.mk-up-row',
      h('div.mk-up-head', h('span.mk-up-name', { title: name }, name), h('code.mk-up-ver', `${u.from} → ${u.to}`)),
      fresh.length ? h('p.mk-up-caps', t('market.caps_new_of'), fresh.map((c) => h('span', c.summary ? { title: c.summary } : {}, c.name)).flatMap((el, i) => (i ? [t('market.sep'), el] : [el]))) : null);
  });
  const notices = (Array.isArray(got?.notice) ? got.notice : []).map((/** @type {string} */ s) => h('p.mk-warn', t('market.notice', { text: s })));
  const close = () => leave(layer, () => layer.remove());
  const layer = h('div.mk-ask', { 'data-set-dismiss': '1', onclick: (/** @type {Event} */ e) => { if (e.target === e.currentTarget) close(); } },
    h('div.mk-ask-card', { role: 'dialog', 'aria-modal': 'true' },
      h('strong', t('market.upgrade_all_title', { n: rows.length })),
      h('ul.mk-ask-list', rows),
      ...notices,
      h('p.mk-ask-size', t('market.download', { size: bytes(got?.download ?? 0) })),
      h('div.mk-ask-foot',
        h('button.set-btn', { type: 'button', onclick: close }, t('market.cancel')),
        h('button.set-btn.is-primary', { type: 'button', onclick: () => { close(); upgradeEach(dialog, got); } }, t('market.upgrade_all')))));
  layer.addEventListener('set-dismiss', close);
  dialog.panel.append(layer);
}

/**
 * 确认了全部升级：一个软件排一件进下载队列，下载窗里一行一个（名字、进度、成没成；2026-12-04 主人：原来只有一行「全部升级」，看不出升了哪些）。
 * 每件都带整份预览拼的批准：不是这一件的编号核心不管（`package.upgrade` 的 `approve`）；一起升的依赖由带它的那一件顺带升。
 * 已经在队里的不再排。 @param {any} dialog @param {any} preview `package.upgrade {preview: true}` 的回应
 */
function upgradeEach(dialog, preview) {
  const approve = approveOf(preview);
  for (const id of upgradeIds(preview, (/** @type {string} */ x) => !!dlOf(dialog).status(x))) upgrade(dialog, [id], approve);
}

/**
 * 「依赖」「被依赖」那一行右边：一个软件一个名字，带版本下限的接「≥ 版本」；软件源里有的能点、点进它的详情，没有的只写编号。
 * 依赖那一行（`of` 是这个软件）名字后面接本机的情况（`dependState`）：够的「已安装」，会一起装、一起升的照实写，装着却缺的警示色。
 * @param {any} dialog @param {{id: string, min: string|null}[]} list @param {any} [of]
 */
function dependsValue(dialog, list, of = null) {
  const m = stateOf(dialog);
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const one = (/** @type {{id: string, min: string|null}} */ d) => {
    const text = d.min ? t('market.depends_min', { name: nameOf(m, d.id), version: d.min }) : nameOf(m, d.id);
    const name = m.list.some((p) => p.package === d.id)
      ? h('button.mk-link.mk-dep', { type: 'button', onclick: () => openDetail(dialog, d.id) }, text)
      : h('code', text);
    if (!of) return name;
    const st = dependState(d, m.list, typeof of.installed === 'string');
    const warn = st.state === 'missing' || st.state === 'old';
    return h('span.mk-dep-row', name, h(`span.mk-dep-state${warn ? '.is-warn' : ''}`, t(`market.dep.${st.state}`, { have: st.have ?? '', to: st.to ?? '', min: d.min ?? '' })));
  };
  return h('div.mk-with', list.map(one));
}

/** 点进详情（同软件包的信息页，滑进来） @param {any} dialog @param {string} id */
function openDetail(dialog, id) {
  const m = stateOf(dialog);
  dialog.openSub(nameOf(m, id), () => detailPage(dialog, id), { bare: true });
}

/**
 * 详情：图标、名字、说明、版本、官方还是社区（社区的接一句可能有风险），下面照看一眼的回应一行一项，底下右边一个大按钮。
 * @param {any} dialog @param {string} id
 */
function detailPage(dialog, id) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  const m = stateOf(dialog);
  const p = m.list.find((x) => x.package === id);
  if (!p) return [h('p.set-empty', t('market.bad.unknown'))];
  const face = faceOf(p);
  // 社区的先写网页自己那一句；核心给了「注意」（PK-3 上）的换成核心的，不写两遍（W-1109）
  const warn = p.official ? null : h('p.mk-warn', t('market.community_warn'));
  const head = h('div.mk-detail-head', pkgFace(dialog.ctx.core, p, hasIcon(face) ? face : 'package', '.mk-face.is-big', typeof p.source === 'string' ? p.source : null),
    h('div.mk-detail-text', h('strong', p.name ?? p.package), h('p', p.summary ?? ''),
      h('p.mk-version', [t('market.version', { version: p.version ?? '' }), t(p.official ? 'market.official' : 'market.community')].join(' · ')),
      warn,
      p.blocked ? h('p.mk-warn.is-blocked', t('market.blocked_why', { reason: String(p.blocked) })) : null));
  const rows = h('div.set-rows', h('p.set-empty', t('market.loading')));
  const line = (/** @type {string} */ label, /** @type {any} */ value) => h('div.set-row', h('div.set-text', h('div.set-name', h('span', label))), h('div.set-control.mk-value', value));
  previewOf(dialog, id).then((got) => {
    // 「提供」（核心 PV-1，W-1084）：装上以后模型多的工具，一个一行「显示名（工具名）」；没有这一格的不出。`package.info` 回来了再插进去
    const toolsLine = () => {
      const at = h('div.mk-provides-slot');
      infoOf(dialog, id).then((info) => {
        const list = toolRows(info?.tools ?? got?.tools ?? p.tools, (v) => dialog.ctx.local(v));
        if (list.length) at.replaceWith(line(t('market.provides'), h('div.mk-provides', list.map((x) => h('span', x.title ? t('market.tool', { title: x.title, name: x.name }) : x.name)))));
        else at.remove();
      });
      return at;
    };
    // 驱动会让供应商自己跑的工具（核心 HT-4，照命令行确认屏）：接在「包含」下面，一个驱动一行、名目空着；看一眼的回应没有的，照
    // `package.info` 再看一次：装着的在 `contains` 里，没装的在顶上（核心 RB-1，`infoHosted`）
    const hostedLines = (/** @type {{driver: string, tools: string[]}[]} */ list) => list.map((x) => line('', t('market.hosted_by', { driver: x.driver, names: x.tools.join(t('pkg.sep')) })));
    const hostedSlot = () => {
      const now = hostedLines(hostedByDriver(got));
      if (now.length) return now;
      const at = h('div.mk-hosted-slot');
      infoOf(dialog, id).then((info) => { const later = hostedLines(infoHosted(info)); if (later.length) at.replaceWith(...later); else at.remove(); });
      return [at];
    };
    const names = Object.fromEntries(Object.keys(got?.provides ?? p.provides ?? {}).map((k) => [k, kindName(dialog, k)]));
    const items = [
      got?.origin ? line(t('market.origin'), h('a.mk-link', { href: /^https?:\/\//.test(got.origin) ? got.origin : `https://${got.origin}`, target: '_blank', rel: 'noopener noreferrer' }, h('code', got.origin), icon('external-link'))) : null,
      line(t('market.includes'), providesLine(got?.provides ?? p.provides, names) || t('market.nothing')),
      // 依赖、被依赖（2026-12-04 主人：语音助手依赖朗读、语音输入，详情里看不出来）：名字能点，点进那个软件的详情
      ...[[t('market.depends'), dependsOf(p), true], [t('market.required_by'), requiredByOf(m.list, id).map((x) => ({ id: x, min: null })), false]]
        .map(([label, list, states]) => (/** @type {any[]} */ (list).length ? line(/** @type {string} */ (label), dependsValue(dialog, /** @type {any} */ (list), states ? p : null)) : null)),
      ...hostedSlot(),
      // 许可证（核心 PV-3，W-1172：清单可选的 SPDX 短串，没写的不出这一行）
      typeof (got?.license ?? p.license) === 'string' && (got?.license ?? p.license) ? line(t('market.license'), h('code', got?.license ?? p.license)) : null,
      toolsLine(),
      line(t('market.capabilities'), capsLine(dialog, got?.capabilities) ?? t('market.none')),
      (got?.with ?? []).length ? line(t('market.with'), h('div.mk-with', got.with.map((/** @type {any} */ w) => h('code', `${w.package} ${w.version ?? ''}`)))) : null,
      // 推荐的（核心 PK-3 上：要装的包推荐的、还没装的），只列出来，不跟着装
      (got?.recommends ?? []).length ? line(t('market.recommends'), h('div.mk-with', got.recommends.map((/** @type {any} */ w) => h('code', `${w.package} ${w.version ?? ''}`)))) : null,
      typeof got?.download === 'number' ? line(t('market.size'), bytes(got.download)) : null,
      // 装着别的版本的才写「替换」（同一个版本重装不写）
      got?.replaces && got.replaces.version !== p.version ? line(t('market.replaces'), t('market.replaces_version', { version: got.replaces.version ?? '' })) : null,
    ].filter(Boolean);
    // 核心给的注意（核心 PK-3 上：社区的、本机文件的才有，照连接的语言一句一个），一句一行，前缀「注意：」是网页的字；推荐的那几句接在后面
    const notices = [...(Array.isArray(got?.notice) ? got.notice : []), ...(Array.isArray(got?.recommends_notice) ? got.recommends_notice : [])]
      .filter((s) => typeof s === 'string' && s).map((s) => h('p.mk-warn', t('market.notice', { text: s })));
    if (notices.length) warn?.remove();
    replace(rows, [...notices, ...items]);
  }, (err) => replace(rows, h('p.set-empty.is-bad', problemText(dialog, err))));
  const action = actionButton(dialog, p, upgradableOf(m), true);
  // 装着的（「软件包」页能点开的）左边多一个「打开设置」，点了到软件包页它的信息页（2026-12-07 主人：「我无法跳转软件包设置页……如果能
  // 直接跳转，能省去我去软件包页里搜索、寻找的功夫」）。刚装完那一刻也有：办完以前列表、配置清单都重读过了（`reread`）。前面一个齿轮，
  // 和旁边同样灰底的「已安装」分得开（2026-12-07 主人照推荐定）
  const settings = hasInfoPage(dialog.packages, id)
    ? h('button.set-btn.mk-action.is-big.mk-open-set', { type: 'button', onclick: () => jumpToInfo(dialog, id) }, icon('settings'), t('market.open_settings'))
    : null;
  return [head, h('section.set-group', h('h3.set-group-name', t('market.about')), rows),
    h('div.mk-detail-foot', dlOf(dialog).problems[id] ? h('p.mk-problem', dlOf(dialog).problems[id]) : null, h('div.mk-detail-actions', settings, action))];
}

/**
 * 「所需权限」：名字顿号连成一行，有一句说明的悬停看；这一刻已经批过的（核心 PK-3 上的 `held`）字淡一档；一项都没有的交 `null`。
 * @param {any} dialog @param {any} capabilities
 */
function capsLine(dialog, capabilities) {
  const rows = capabilityRows(capabilities);
  if (!rows.length) return null;
  // 批过的照常列、字淡一档，悬停写「已经批过」；不在字后面挂「（已批）」（2026-11-30 主人：「很让人难绷」）
  const held = dialog.ctx.text('market.held');
  const sep = dialog.ctx.text('market.sep');
  return h('span', rows.flatMap((c, i) => [i ? sep : null, c.held
    ? h('span.mk-cap-held', { title: c.summary ? `${c.summary}（${held}）` : held }, c.name)
    : h('span', c.summary ? { title: c.summary } : {}, c.name)]).filter((x) => x !== null));
}

/**
 * 卸载：先弹窗问，`package.remove`，卸了重问一遍（拒了的写在那张卡片下面：必需的、别的包依赖它的）。
 * @param {any} dialog @param {any} p
 */
async function uninstall(dialog, p) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  if (dlOf(dialog).status(p.package)) return;
  const name = p.name ?? p.package;
  if (!(await confirmIn(dialog.panel.querySelector('.set-body') ?? dialog.panel, { text: t('market.uninstall_ask', { name }), yes: t('market.uninstall'), no: t('market.cancel') }))) return;
  run(dialog, p.package, 'remove', name, () => dialog.ctx.core.request('package.remove', { package: p.package }), () => dialog.toast(t('market.uninstalled', { name })));
}

/** 种类的名字：认得的照字表（`market.filter.*`），核心以后加的种类照编号写 @param {any} dialog @param {string} k */
function kindName(dialog, k) {
  const key = `market.filter.${k}`;
  const got = dialog.ctx.text(key);
  return got && got !== key ? got : k;
}

/**
 * 筛选菜单：开在图标下面，上面一组「排序」（一种一行，现在这种打勾；没有那一格的灰着、悬停说为什么），下面一组「种类」（一种一行，名字、
 * 个数，「全部种类」在最上面）；点了换、收起；`Esc`、点外面收起。
 * @param {any} dialog @param {HTMLElement} at @param {any} got @param {{kind: string|null, sort: string}} view
 * @param {Record<string, boolean>} can 哪几种排法有得排 @param {() => void} update
 */
function openKinds(dialog, at, got, view, can, update) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => dialog.ctx.text(k, f);
  dialog.panel.querySelector('.mk-kinds-menu')?.remove();
  if (!got) return;
  const close = () => leave(menu, () => menu.remove());
  const pick = (/** @type {string|null} */ k) => () => { view.kind = k; close(); update(); };
  const row = (/** @type {string|null} */ k, /** @type {string} */ name, /** @type {number} */ n) => h(`button.set-menu-item${view.kind === k ? '.is-on' : ''}`, { type: 'button', onclick: pick(k) },
    h('span', name), h('span.mk-kinds-n', String(n)), view.kind === k ? icon('check') : null);
  const sortRow = (/** @type {string} */ k) => h(`button.set-menu-item${view.sort === k ? '.is-on' : ''}${can[k] ? '' : '.is-off'}`, {
    type: 'button', disabled: !can[k], title: can[k] ? undefined : t('market.sort_missing'),
    onclick: () => { view.sort = k; close(); update(); },
  }, h('span', t(`market.sort.${k}`)), view.sort === k ? icon('check') : null);
  const menu = h('div.set-menu.mk-kinds-menu', { role: 'menu', 'data-set-dismiss': '1' },
    h('p.mk-menu-group', t('market.sort_label')),
    ...SORTS.map(sortRow),
    h('p.mk-menu-group', t('market.kinds_group')),
    row(null, t('market.kinds_all'), got.counts.all ?? 0),
    ...got.kinds.map((/** @type {string} */ k) => row(k, kindName(dialog, k), got.counts[k] ?? 0)),
    // 一个都分不出种类的（软件源里的包还没写种类、什么都没带）：照样开，写一句
    got.kinds.length ? null : h('p.mk-kinds-none', t('market.kinds_none')));
  menu.addEventListener('set-dismiss', close);
  const box = at.getBoundingClientRect();
  const panel = dialog.panel.getBoundingClientRect();
  const zoom = panel.width / dialog.panel.offsetWidth || 1;
  menu.style.top = `${(box.bottom - panel.top) / zoom + 6}px`;
  menu.style.right = `${(panel.right - box.right) / zoom}px`;
  dialog.panel.append(menu);
  const away = (/** @type {MouseEvent} */ e) => {
    if (!menu.isConnected) { document.removeEventListener('pointerdown', away, true); return; }
    if (!menu.contains(/** @type {Node} */ (e.target)) && e.target !== at && !at.contains(/** @type {Node} */ (e.target))) { document.removeEventListener('pointerdown', away, true); close(); }
  };
  document.addEventListener('pointerdown', away, true);
}
