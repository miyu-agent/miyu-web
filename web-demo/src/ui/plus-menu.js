// @ts-check
//! 框里左下角的 `+`（蓝图 `web.md`「输入框」的「`+` 菜单」，2026-12-07 主人：「左下角的加号可以代表额外功能、选项」）：点开一个小菜单，
//! 样子、进出照换模型的菜单（同一套类名 `model-menu`、`model-menu-row`），贴着 `+` 往上开（`pop-place.js`）。列什么由 `model/plus.js` 定，
//! 一项都没有的不露 `+`。开着时焦点不动：`↑` `↓` `Enter` `Esc` 在整页最先接走（同换模型的菜单）；点外面、`Esc` 关；点了一项先关再做。

import { h, icon, replace } from './dom.js';
import { show, hide } from '../lib/motion.js';
import { t } from '../util/res.js';
import { placeAbove } from './pop-place.js';

/** @typedef {import('../model/plus.js').Item} Item */

export class PlusMenu {
  /** @param {() => Item[]} items 现在有的几项（每次露 `+`、打开时照它） */
  constructor(items) {
    this.items = items;
    this.button = h('button.icon-button.composer-plus', {
      type: 'button', hidden: true, title: t('plus.tip'), 'aria-label': t('plus.tip'), 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onclick: () => this.toggle(),
    }, icon('plus'));
    this.el = h('div.model-menu.plus-menu', { hidden: true, role: 'menu' });
    this.isOpen = false;
    /** 画着的几行、选中第几行 @type {{el: HTMLElement, item: Item}[]} */
    this.rows = [];
    this.at = 0;
    this.onKey = (/** @type {KeyboardEvent} */ e) => this.key(e);
    this.onDown = (/** @type {PointerEvent} */ e) => {
      const target = /** @type {Node} */ (e.target);
      if (!this.el.contains(target) && !this.button.contains(target)) this.close();
    };
  }

  /** 项变了（软件包挂上、拿掉，框锁上、解开）：没有项的收起 `+`；开着的照新的重画，没项了关上。 */
  sync() {
    const list = this.items();
    this.button.hidden = !list.length;
    if (!this.isOpen) return;
    if (list.length) this.draw(list);
    else this.close();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    const list = this.items();
    if (!list.length || this.isOpen) return;
    this.isOpen = true;
    this.button.classList.add('is-open');
    this.button.setAttribute('aria-expanded', 'true');
    show(this.el);
    this.draw(list);
    placeAbove(this.el, this.button);
    document.addEventListener('keydown', this.onKey, true);
    document.addEventListener('pointerdown', this.onDown, true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.button.classList.remove('is-open');
    this.button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerdown', this.onDown, true);
    hide(this.el);
  }

  /** 一项一行：图标、名字（同换模型的菜单那种一行字的行）；鼠标在上面选中它。 @param {Item[]} list */
  draw(list) {
    this.rows = list.map((item) => {
      const el = h('div.model-menu-row.is-item.plus-row', {
        role: 'menuitem',
        // 点的时候焦点不离开原来的地方（框里在打字的接着打）
        onmousedown: (/** @type {MouseEvent} */ e) => e.preventDefault(),
        onmousemove: () => this.mark(this.rows.findIndex((r) => r.el === el)),
        onclick: () => this.run(item),
      }, icon(item.icon || 'puzzle'), h('span.model-menu-title', item.label));
      return { el, item };
    });
    replace(this.el, this.rows.map((r) => r.el));
    this.mark(Math.min(this.at, this.rows.length - 1));
  }

  /** @param {number} i */
  mark(i) {
    this.at = Math.max(0, i);
    this.rows.forEach((r, j) => r.el.classList.toggle('is-selected', j === this.at));
  }

  /** 做一项：先关菜单（选文件的系统窗口、斜杠命令列表都要在它收起以后出来），抛错的只记一笔，不连累框。 @param {Item} item */
  run(item) {
    this.close();
    this.at = 0;
    try {
      item.run();
    } catch (err) {
      console.error(`${/** @type {any} */ (item).owner ?? '?'} 挂的「+」${item.id ?? ''} 出错了`, err);
    }
  }

  /** @param {KeyboardEvent} e */
  key(e) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const n = this.rows.length;
      if (n) this.mark((this.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      const row = this.rows[this.at];
      if (row) this.run(row.item);
    } else if (e.key === 'Escape') {
      this.close();
      this.at = 0;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
}
