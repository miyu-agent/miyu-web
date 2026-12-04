// @ts-check
//! 引导盖着（底色 `.wl-cover`、引导那一层 `.wl-layer` 在页面里）时根节点带 `data-welcome`，样式照它藏左栏开关（`style.css`）。
//! 原来写成 `:root:has(.wl-layer, .wl-cover)`：页面里每插进一个节点浏览器都要为它给根节点安排一次样式失效，长会话一轮出字要重算
//! 几千次（内存审计 W-2）。盖上、揭掉的几处各叫一次。

/** 照页面里有没有底色、引导那一层，挂上或摘掉根节点的 `data-welcome`。 */
export function markWelcome() {
  document.documentElement.toggleAttribute('data-welcome', !!document.querySelector('.wl-layer, .wl-cover'));
}
