// @ts-check
//! 下载队列的样子（蓝图 `web.md`「设置页」第 12a 条「下载队列」；2026-12-01 主人：右上角一个按钮，点了正中浮起一个窗）：对话区右上角那一排
//! （挂载位 `stage.tools`，排在右侧边栏开关前面）一个下载图标，有在办、排着的，或者办完了还没人看过的才露；右上角一个小数字是在办加排着的
//! 几件。点了页面正中浮起一张卡（后面淡遮罩，`Esc`、点遮罩、「关闭」收起）：在办的一行一条进度（同「下载软件」页按钮上那一条），排着的
//! 写「排队中」和「取消」，办完的写成了没有（没成的写原因）；底下「清除已完成」「关闭」。

import { h, icon, replace } from '../../src/lib/dom.js';
import { percentOf } from './market-model.js';

/** @typedef {import('./downloads.js').Downloads} Downloads */

/**
 * 进度条上写什么（「下载软件」页的按钮、这个窗里同一句）：卸的「正在卸载…」；还没进度的「准备中…」；先下依赖的写依赖的名字；
 * 下完了（100%）核心还在解包、装的「正在安装…」。
 * @param {(k: string, f?: any) => string} t @param {{id: string, kind: string, progress: import('./downloads.js').Progress|null}} job
 * @param {(id: string) => string} nameOf 依赖的编号换成名字
 */
export function barLabel(t, job, nameOf) {
  if (job.kind === 'remove') return t('market.removing');
  const pct = percentOf(job.progress);
  const dep = job.progress?.package && job.progress.package !== job.id ? nameOf(job.progress.package) : null;
  if (pct == null) return t('market.preparing');
  if (dep) return t('market.downloading_dep', { name: dep, pct });
  return pct >= 100 ? t('market.installing') : t('market.downloading', { pct });
}

/**
 * 右上角的按钮：跟着队列露、藏、换数字。
 * @param {any} ctx @param {Downloads} dl
 */
export function downloadsButton(ctx, dl) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => ctx.text(k, f);
  const badge = h('span.dl-badge');
  const button = /** @type {HTMLButtonElement} */ (h('button.icon-button.dl-toggle', { type: 'button', onclick: () => openDownloads(ctx, dl) }, icon('download'), badge));
  const sync = () => {
    button.hidden = !dl.active && !dl.unseen;
    badge.hidden = !dl.count;
    badge.textContent = String(dl.count);
    const label = dl.count ? t('downloads.button_n', { n: dl.count }) : t('downloads.title');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.toggle('is-busy', dl.active);
  };
  dl.listen((what) => { if (what === 'change') sync(); });
  sync();
  return button;
}

/**
 * 「下载软件」页工具栏最右边的下载按钮（2026-12-02 主人：在「下载软件」里点了安装、卡片上写着「排队中」，却找不到下载的按钮——
 * 右上角那一个被设置框后面的遮罩盖着）：一直在，有在办、排着的写几件，点了开同一个窗（盖在设置框上面）。
 * @param {any} ctx @param {Downloads} dl
 */
export function downloadsEntry(ctx, dl) {
  const t = (/** @type {string} */ k, /** @type {any} */ f) => ctx.text(k, f);
  const badge = h('span.dl-badge');
  const button = /** @type {HTMLButtonElement} */ (h('button.icon-button.dl-entry', { type: 'button', onclick: () => openDownloads(ctx, dl) }, icon('download'), badge));
  const sync = () => {
    badge.hidden = !dl.count;
    badge.textContent = String(dl.count);
    const label = dl.count ? t('downloads.button_n', { n: dl.count }) : t('downloads.title');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.toggle('is-busy', dl.active);
  };
  const stop = dl.listen((what) => {
    if (!button.isConnected && what === 'change') return stop();
    if (what === 'change') sync();
  });
  sync();
  return button;
}

/** 开着的那一张：同时只开一张 @type {{close: () => void}|null} */
let opened = null;

/**
 * 打开下载的窗。
 * @param {any} ctx @param {Downloads} dl
 */
export function openDownloads(ctx, dl) {
  opened?.close();
  const t = (/** @type {string} */ k, /** @type {any} */ f) => ctx.text(k, f);
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const list = h('ul.dl-list');
  const clear = /** @type {HTMLButtonElement} */ (h('button.set-btn', { type: 'button', onclick: () => dl.clear() }, t('downloads.clear')));
  const closeBtn = h('button.set-btn', { type: 'button', onclick: () => close() }, t('downloads.close'));
  const nameOf = (/** @type {string} */ id) => id;
  /** 在办的那一条：进度只换数，不整个重画（核心一秒推好几次） */
  let bar = /** @type {HTMLElement|null} */ (null);
  const fill = () => {
    const job = dl.running;
    if (!bar || !job) return;
    const pct = job.kind === 'remove' ? null : percentOf(job.progress);
    bar.style.setProperty('--mk-pct', `${pct ?? 0}%`);
    const label = /** @type {HTMLElement|null} */ (bar.querySelector('.mk-bar-label'));
    if (label) label.textContent = barLabel(t, job, nameOf);
  };
  const draw = () => {
    bar = null;
    const rows = [];
    if (dl.running) {
      bar = h('div.mk-bar.dl-bar', h('span.mk-bar-label'));
      rows.push(h('li.dl-row', h('span.dl-name', dl.running.name), bar));
    }
    for (const job of dl.queue) {
      rows.push(h('li.dl-row', h('span.dl-name', job.name), h('span.dl-state', t('downloads.queued')),
        h('button.set-btn.is-small', { type: 'button', onclick: () => dl.cancel(job.id) }, t('downloads.cancel'))));
    }
    for (const end of dl.finished) {
      rows.push(h(`li.dl-row${end.ok ? '' : '.is-bad'}`, h('span.dl-name', end.name),
        end.ok ? h('span.dl-state.is-ok', icon('check'), t(`downloads.done_${end.kind}`))
          : h('span.dl-state.is-bad', { title: end.why ?? '' }, t('downloads.failed', { why: end.why ?? '' }))));
    }
    replace(list, rows.length ? rows : [h('li.dl-empty', t('downloads.empty'))]);
    clear.hidden = !dl.finished.length;
    fill();
  };
  const stop = dl.listen((what) => (what === 'progress' ? fill() : draw()));
  const close = () => {
    if (!opened) return;
    opened = null;
    stop();
    window.removeEventListener('keydown', onKey, true);
    layer.remove();
    // 看过了：办完的不再让右上角的按钮留着
    dl.seen();
    if (back?.isConnected) back.focus({ preventScroll: true });
  };
  const onKey = (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const card = h('div.dl-card', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dl-title' },
    h('h3.dl-title', { id: 'dl-title' }, t('downloads.title')),
    list,
    h('div.dl-foot', clear, h('span.dl-grow'), closeBtn));
  const layer = h('div.dl-layer', { onclick: (/** @type {Event} */ e) => { if (e.target === e.currentTarget) close(); } }, card);
  // `Esc` 在 window 的捕获阶段先接：从设置框里开的，只关这个窗，不连设置框一起关（设置框在 document 上接）
  window.addEventListener('keydown', onKey, true);
  document.body.append(layer);
  opened = { close };
  draw();
  /** @type {HTMLElement} */ (closeBtn).focus({ preventScroll: true });
}
