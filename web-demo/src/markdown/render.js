// @ts-check
//! 她的回答的 Markdown：入口（蓝图 `web.md`「她的回答：Markdown」，照旧版 `app.js:4949-5083`、`8092-8099`）。
//! 原文 → 块（`parse.js`，在收的先补齐：`stream.js`）→ DOM（`build.js`），换进容器：开头没变的块留着原来的节点（`patch.js`，W-1075）。
//!
//! 每来一段字整段重画：页面一帧最多画一次（`ui/app.js` 的 `schedule`），回答的节点字变了就换（`ui/chat.js`）。
//! 以后加的东西从扩展点接进来（[`Hooks`]），这里和解析不用改。

import { parse } from './parse.js';
import { liveBlocks } from './stream.js';
import { build } from './build.js';
import { patch } from './patch.js';

/**
 * 扩展点：以后加的东西接在这里，都可以不给。
 * @typedef {object} Hooks
 * @property {(lang: string, text: string, closed: boolean) => (Node|null)} [code] 围起来的代码：给一个节点就用它
 *   顶替平常的代码块，给 `null` 照平常的画（以后的 mermaid 图）。`closed` 是这块定了没有：围栏没收齐的、在收的回答里
 *   最后那一块都是 `false`，这时画出来的东西下一次重画就扔掉，贵的活（画图、取数）留到 `true` 再做
 * @property {(line: string) => (Node|null)} [line] 独占一行的字（原样，带着两头的空白）：给一个节点，这一行就单独画成
 *   它，段落在这里断开；给 `null` 照平常的写法认（以后的音视频、图片卡片）。每画一次每一行最多问一次，围栏里的不问
 * @property {(path: string) => (string|null)} [local] 链接里写的本机路径（`[说明](docs/a.md)`）换成绝对路径，换不成的是 `null`；没给的，本机路径的链接照原文写
 * @property {(src: string, alt: string, title: string|null) => (Node|null)} [image] `![说明](地址 "标题")`：给一张图的节点（蓝图「图片」）；给 `null`
 *   照原文写
 * @property {(fresh: DocumentFragment, state: {streaming: boolean}) => void} [dress] 新造好的一份放进容器、和原来的比以前调一次：每次重画都照样改的在这里改（能点的路径），没变的块才认得出来、
 *   留得住原来的节点
 * @property {(container: HTMLElement, state: {streaming: boolean}) => void} [after] 每画完一次调一次，拿到画好的容器和这一条还在不在收
 *   （链接卡片：找出独占一段的链接换成卡片；段尾的链接换成小标签，在收的最后一块不换）。这时容器可能还没放进页面（`ui/chat.js` 画好了才换上去）；在收的回答每来一段都会调，
 *   贵的活自己防抖，到点时先看容器还在不在页面上
 */

/**
 * 把一条回答画进容器（换掉里面原来的；开头没变的块留着原来的节点，拖着选字时选区不被打断）。
 * @param {HTMLElement} container 回答的节点（`.markdown-body`）
 * @param {string} source 原文
 * @param {{streaming?: boolean, hooks?: Hooks, say?: (text: string, good?: boolean) => void}} [options]
 *   `streaming` 是还在收：先补齐半截的写法，最后一块代码算没定（第 7 条）；`say` 是提示（复制了几个字、复制不了）
 */
export function renderMarkdown(container, source, { streaming = false, hooks = {}, say } = {}) {
  const options = { line: hooks.line, local: hooks.local };
  const blocks = streaming ? liveBlocks(source, options) : parse(source, options);
  const fresh = build(blocks, { hooks, say });
  hooks.dress?.(fresh, { streaming });
  patch(container, fresh);
  hooks.after?.(container, { streaming });
}
