// @ts-check
//! 对话区跟着最新的时停在哪（蓝图 `web.md`「对话区」的滚动那一行，规矩照 `tui.md`「正文」第 1 条）。纯函数。
//!
//! 跟着最新的时视口只往下走、不往回退：内容变短（时间线的一段收起、准备的那一行换掉）时停在到过的最深处，
//! 差的高度垫在内容底下，等她接下来的字填上。收得多、最新的内容要整个退到视口上面去的，视口跟着往上走，最新的底边最多退到
//! 视口从上往下 `keep` 那么深的地方（2026-10-01 项目主人指出：长的时间线收起到上面去了，视口没跟过去，只剩空白）。

/**
 * 视口停在哪、底下垫多高（px）。
 * @param {number} floor 跟着最新的时视口到过的最深处（`scrollTop`）
 * @param {number} view 视口多高
 * @param {number} natural 内容本来多高（不算垫的）
 * @param {number} [keep] 最新的内容的底边最多退到视口从上往下多深（px，`layout.json` 的 `follow_keep` 乘视口高）；不给的不管
 * @param {number} [base] 新的一屏从哪起（清空过的「上下文已清空」那一行）：跟着往上走也不越过它
 */
export function anchorAt(floor, view, natural, keep = -Infinity, base = 0) {
  const held = Math.min(floor, natural - keep);
  const top = Math.max(held, natural - view, base, 0);
  return { top, pad: padFor(top, view, natural) };
}

/**
 * 跟着最新的时这一次从哪算起（`follow.js` 的 `anchor`，交给 `anchorAt` 的 `floor`）：视口真到的地方比到过的最深处浅的，照真到的
 * （缓着的时候内容变矮，停在真到的地方，不接着滑进垫的空白，2026-10-23）；浅不到 2px 的照旧算到过的最深处：浏览器算滚动范围用的是
 * 内容、视口带小数的真高，`offsetHeight`、`clientHeight` 取了整，照它们垫的有时差不到 1px 滚不到，滚动位置被夹浅一点。原来把夹浅了的
 * 当成真到的，每对一次往回退一点、垫的跟着少一点，下一次又夹浅一点：Firefox 里思考的预览在滚、准备中的那一步参数在流时
 * （一秒对三十来次），垫的空白一点点没了、整段内容慢慢往下沉（W-1300，2026-12-01 量出来一次退 0.5～0.95px）。
 * @param {number} floor 到过的最深处 @param {number} at 视口真到了哪（`scrollTop`、自己最后放到的地方取大的）
 */
export const heldFloor = (floor, at) => (at < floor - 2 ? at : floor);

/**
 * 视口停在 `top`，内容底下要垫多高才滚得到那里。停在顶上的用不着垫：内容不到一屏高时不该多出一截能滚的空白。
 * @param {number} top
 * @param {number} view 视口多高
 * @param {number} natural 内容本来多高
 */
export const padFor = (top, view, natural) => (top > 0 ? Math.max(0, top + view - natural) : 0);

/**
 * 她的一段正文长过视口时停在哪（`tui.md`「正文」第 1 条后半）：跟着最新的要去的地方超过了正文的开头（留一点边），
 * 就停在开头上面一点，后面的字在下面接着长。
 * @param {number} target 跟着最新的要去哪（`scrollTop`）
 * @param {number|null} start 在写的那段正文从哪开始（在内容里的位置）；没有在写的是 `null`
 * @param {number} margin 开头上面留多少（`layout.json` 的 `pin_margin`）
 */
export function pinAt(target, start, margin) {
  if (start == null) return { top: target, pinned: false };
  const stop = Math.max(0, start - margin);
  return target > stop ? { top: stop, pinned: true } : { top: target, pinned: false };
}

/**
 * 离底边够不够近，算在底下（跟着最新的）。
 * @param {{scrollHeight: number, scrollTop: number, clientHeight: number}} box
 * @param {number} near 多近算在底下（`layout.json` 的 `follow_within`）
 */
export const atBottom = (box, near) => box.scrollHeight - box.scrollTop - box.clientHeight < near;

/**
 * 人滚了一下以后跟不跟着最新的：往上滚的不跟；在跟着的不往上、还在底下就接着跟；没在跟着的要真往下滚、到了底才接着跟
 * （W-1076，2026-11-05 项目主人：Firefox 里滚轮慢慢往上滚，被拉回来、上下抖。人滚开时垫的空白收到视口底边，停在哪都算在底下，
 * Firefox 平滑滚动多报的那一下没往上，原来就当成回到了底）。
 * @param {boolean} following 这一下以前跟不跟 @param {number} delta 视口这一下挪了多少（往下为正）
 * @param {boolean} bottom 这时在不在底下（`atBottom`）
 */
export const followAfter = (following, delta, bottom) => delta >= -1 && bottom && (following || delta > 1);

/**
 * 这一下是不是浏览器自己夹回来的：内容变矮，滚动位置往上挪、挪完正好在滚动范围的底上。人往上滚的不会正好停在底上；不算人滚，
 * 跟着最新的照旧跟（2026-11-30 检查：点了、拖了以后 1 秒里内容变矮，被当成人往上滚，不再跟着最新的）。夹回来落的位置带小数，
 * 实测离底 1.18px，差 2px 以内都算在底上；不放得更宽：人慢慢往上滚的第一下只挪几像素，再宽就当成夹回来、又被拉回底（W-1076 那种上下抖）。
 * @param {number} delta 视口这一下挪了多少（往下为正） @param {{scrollHeight: number, scrollTop: number, clientHeight: number}} box
 */
export const clampedScroll = (delta, box) => delta < -1 && box.scrollHeight - box.scrollTop - box.clientHeight < 2;
