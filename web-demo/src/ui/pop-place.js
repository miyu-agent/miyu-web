// @ts-check
//! 框里那一排按钮弹的菜单（`+` 的菜单、换模型的菜单）放在哪：贴着按钮往上开，左边和按钮对齐，右边放不下的往左挪（手机上模型按钮靠右时
//! 菜单不出框）。菜单挂在输入框（`.composer`，`position: relative`）里，照它的里沿算；量到的是屏幕上的像素，整页放大（`--ui-scale`）以后
//! 换回这一层自己的 CSS 像素（`scaleOf`）。

import { scaleOf } from './dom.js';

/** 菜单下沿离按钮上沿多远（同原来菜单离框下面那一行 6px） */
const GAP = 6;

/**
 * 照按钮摆菜单：写 `left`、`bottom`，缩放的原点（`--origin`）在按钮的中点上方。菜单要先露出来（藏着的量不出宽）。
 * @param {HTMLElement} el 菜单
 * @param {HTMLElement} anchor 按钮
 */
export function placeAbove(el, anchor) {
  const parent = el.parentElement;
  if (!parent) return;
  const scale = scaleOf(parent);
  const outer = parent.getBoundingClientRect();
  const box = anchor.getBoundingClientRect();
  const style = getComputedStyle(parent);
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  const borderBottom = parseFloat(style.borderBottomWidth) || 0;
  const want = (box.left - outer.left) / scale - borderLeft;
  const room = parent.clientWidth - el.offsetWidth;
  const left = Math.max(0, Math.min(want, room));
  el.style.left = `${left}px`;
  el.style.bottom = `${(outer.bottom - box.top) / scale - borderBottom + GAP}px`;
  el.style.setProperty('--origin', `${want - left + box.width / scale / 2}px`);
}
