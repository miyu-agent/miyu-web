// @ts-check
//! 人格的背景图浅色、深色各铺哪一张（蓝图 `web.md`「跟着人格的外观」第 6 条，核心 P-18）：各用自己的那张，没有的用另一张；焦点跟着图走，
//! 用了哪张就用哪张的焦点。两张都没有的是 `null`（不铺）。纯函数：`index.js` 照它交 `look.changed`，编辑卡片（`appearance.js`）照它画
//! 「同浅色」「同深色」。

/** @typedef {'background'|'background_dark'} Kind 哪一张：浅色、深色 */
/** @typedef {{kind: Kind, version: string, focus: [number, number]|null}} Slot 铺的那一张：哪一张、版本、焦点 */

/**
 * 浅色、深色各铺哪一张。
 * @param {{background?: string|null, background_dark?: string|null, background_focus?: any, background_dark_focus?: any}|null|undefined} p
 *   `persona.get`、`persona.list` 的一格
 * @returns {{light: Slot|null, dark: Slot|null}}
 */
export function backdropsOf(p) {
  /** @type {Slot|null} */
  const light = p?.background ? { kind: 'background', version: p.background, focus: p.background_focus ?? null } : null;
  /** @type {Slot|null} */
  const dark = p?.background_dark ? { kind: 'background_dark', version: p.background_dark, focus: p.background_dark_focus ?? null } : null;
  return { light: light ?? dark, dark: dark ?? light };
}
