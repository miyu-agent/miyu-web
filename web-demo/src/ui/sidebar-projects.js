// @ts-check
//! 左栏「项目」那一栏里的一个个项目（蓝图 `web.md`「会话整理和项目」第 3、4 条；栏头在 `sidebar.js`，悬停露 +）。一个项目一行：
//! 记号那一格是项目颜色的文件夹，名字（收着、里面有在跑的前面写 `(N)`），悬停露 ⋯（打开项目、在项目里新建会话、项目设置…、删除项目…），最右
//! 一个展开箭头（没悬停、没展开时不画）。点这一行就地展开、收起（高度缓过去）；展开着的露前几个会话（多的下面一行「显示更多」，
//! 点了原地露全部，换成「收起」），照普通会话的样子、和项目名左边对齐，子代理照旧缩进挂树线。删除项目：菜单收起，再弹出一个问一句的小菜单，确认了连里面的会话一起删。
//! 多选（菜单里的「多选」，2026-12-18 主人）：这个项目里的会话全部露出、换成勾选框，项目那一行的名字换成「已选 N 个」、右边全选、删除、退出（同「会话」那一栏的栏头）。

import { h, icon } from './dom.js';
import { t } from '../util/res.js';
import { colorOf } from '../model/project.js';
import { moreLine } from './sidebar-more.js';

/**
 * 左栏交给这一栏的。
 * @typedef {{project: import('../core/projects.js').Project, rows: any[], open: boolean, count: number, more: boolean, less: boolean, picking: boolean}} Block
 * @typedef {{menuFor: string|null, armed: string|null, dark: boolean, toggleMenu: (key: string|null) => void, flip: (id: string, open: boolean) => void,
 *   more: (id: string, all: boolean) => void, draw: (row: any) => HTMLElement, arm: (id: string) => void,
 *   select: (id: string) => void, picked: number, selectAll: () => void, removePicked: () => void, exitSelect: () => void,
 *   on: {viewProjects: () => void, editProject: (id: string|null) => void, openProject: (id: string) => void, newIn: (id: string) => void,
 *     deleteProject: (id: string) => void}}} Bar
 */

/** 菜单开在一个项目上时 `menuFor` 写的：和会话的编号分开 @param {string} id */
const menuKey = (id) => `project:${id}`;

/**
 * 一个项目：一行，下面一块收着、展开的会话。整块是一个放得下会话的地方（拖进去移进项目，`sidebar-drag.js` 照 `data-zone`）。
 * @param {Bar} bar @param {Block} block
 */
export function projectBlock(bar, block) {
  const p = block.project;
  const id = p.project;
  const key = menuKey(id);
  const menuOpen = bar.menuFor === key;
  const color = colorOf(p.color, bar.dark);
  const kids = h('div.project-kids-inner',
    block.rows.length ? block.rows.map((row) => bar.draw(row)) : h('span.project-empty', t('sidebar.project_empty')),
    moreLine(block.more ? () => bar.more(id, true) : null, block.less ? () => bar.more(id, false) : null));
  const armed = bar.armed === id;
  return h(`div.project${block.open ? '.is-open' : ''}${block.picking ? '.is-picking' : ''}`, { dataset: { key, zone: key, project: id }, style: color ? `--project-color: ${color}` : null },
    h(`div.session-item.project-row${menuOpen ? '.is-menu-open' : ''}`, { dataset: { projectRow: id } },
      h('button.session-item-main', {
        type: 'button', title: p.name, 'aria-expanded': String(block.open),
        // 照现在是开是关（展开、收起原地换样子，不重画）
        onclick: (/** @type {MouseEvent} */ e) => bar.flip(id, !(/** @type {HTMLElement} */ (e.currentTarget)).closest('.project')?.classList.contains('is-open')),
      },
        // 合着的文件夹、开着的文件夹各画一个，照展开没展开露哪一个（样式里换，展开、收起不重画；2026-11-11 项目主人）
        h('span.session-lead.project-folder', icon('folder'), icon('folder-open')),
        // 收着的、里面有在跑的写 `(N)`（展开着的照样式藏起来：展开、收起不重画）
        h('span.session-copy', block.count ? h('span.session-count', t('sidebar.kids', { count: block.count })) : null,
          h('strong', block.picking ? t('sidebar.selected', { count: bar.picked }) : p.name))),
      block.picking
        // 在这个项目里多选：全选、删除、退出（同「会话」那一栏的栏头，一直露着）
        ? h('span.session-trailing.project-select-tools',
          tool('check-check', t('sidebar.select_all'), bar.selectAll),
          tool('trash-2', t('sidebar.delete'), bar.removePicked, '.is-danger', bar.picked === 0),
          tool('x', t('sidebar.select_exit'), bar.exitSelect))
        : h('span.session-trailing',
          h('button.session-menu-button', {
            type: 'button', title: t('sidebar.project_menu'), 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen),
            onclick: () => bar.toggleMenu(menuOpen ? null : key),
          }, icon('ellipsis'))),
      h('span.project-chevron', { 'aria-hidden': 'true' }, icon('chevron-right')),
      menuOpen && armed
        // 第二个菜单：问一句「确认删除项目「名字」？」，「取消」「确认删除」（连里面的会话一起删）
        ? h('div.session-menu.is-confirm', { role: 'dialog' },
          h('p.session-confirm-text', t('sidebar.project_delete_ask', { name: p.name })),
          h('div.session-confirm-actions',
            h('button', { type: 'button', onclick: () => bar.toggleMenu(null) }, t('sidebar.cancel')),
            h('button.is-danger', { type: 'button', onclick: () => { bar.toggleMenu(null); bar.on.deleteProject(id); } }, t('sidebar.project_delete_yes'))))
        : menuOpen ? h('div.session-menu', { role: 'menu' },
          item(t('sidebar.project_open'), null, () => { bar.toggleMenu(null); bar.on.openProject(id); }),
          item(t('sidebar.project_new_session'), null, () => { bar.toggleMenu(null); bar.on.newIn(id); }),
          // 里面没有会话的不列
          block.rows.length ? item(t('sidebar.select'), null, () => bar.select(id)) : null,
          item(t('sidebar.project_settings'), null, () => { bar.toggleMenu(null); bar.on.editProject(id); }),
          item(t('sidebar.project_delete'), 'trash-2', (/** @type {MouseEvent} */ e) => { e.stopPropagation(); bar.arm(id); }, true)) : null),
    h('div.project-kids', kids));
}

/** 多选时项目那一行右边的一个按钮（样子同「会话」那一栏栏头的）。 @param {string} name 图标 @param {string} label @param {() => void} run @param {string} [cls] @param {boolean} [disabled] */
function tool(name, label, run, cls = '', disabled = false) {
  return h(`button.icon-button.session-group-button${cls}`, {
    type: 'button', title: label, 'aria-label': label, disabled,
    onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); run(); },
  }, icon(name));
}

/** 菜单的一项。 @param {string} label @param {string|null} name 图标 @param {(e: MouseEvent) => void} run @param {boolean} [danger] */
function item(label, name, run, danger = false) {
  return h(`button${danger ? '.is-danger' : ''}`, { type: 'button', role: 'menuitem', onclick: run }, name ? icon(name) : null, h('span', label));
}
