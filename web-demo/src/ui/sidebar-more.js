// @ts-check
//! 左栏露满了的一栏、一组、一个项目末尾那一行（蓝图 `web.md`「会话整理和项目」第 2、3 条，issue #111）：左边「显示更多」（还有没露的才有），
//! 右边「收起」（多露过才有，点了回到起先露的那几个）；两样都没有的不画这一行（2026-12-18 主人：同一行、照情况变）。

import { h } from './dom.js';
import { t } from '../util/res.js';

/**
 * @param {(() => void)|null} more 点「显示更多」；没有没露的给 `null`
 * @param {(() => void)|null} less 点「收起」；没多露过的给 `null`
 */
export function moreLine(more, less) {
  if (!more && !less) return null;
  return h('div.session-more-line',
    more ? h('button.session-all', { type: 'button', onclick: more }, t('sidebar.show_more')) : null,
    less ? h('button.session-all.session-less', { type: 'button', onclick: less }, t('sidebar.show_less')) : null);
}
