// @ts-check
//! 刚按了发送、核心还没把这一句交回来的（蓝图 `web.md`「输入框」发送那一条；2026-12-02 主人：回车发送以后先空等一会儿、自己那句才出现、
//! AI 才开始处理）：按下的那一刻先把这一句画在正文末尾，核心交回来了（你说的这句话多了一条）换成真的那一条。纯的，好测。
//!
//! - 只在这个会话没在回答时先画：在回答时发的话照「排队的消息」画在输入框上面，不进正文，先画进正文反倒多出一条。
//! - 只画有字的：只带附件的照旧等核心。
//! - 新会话（`session` 是 `null`）：开会话那一下就先画，开出来以后照新会话算。
//! - 没发成的由调用的一方拿掉（字照旧放回框里）。

/**
 * @typedef {{session: string|null, text: string, base: number, shell?: boolean}} Echo
 *   `base` 是按发送那一刻正文里你说的、和这一句一字不差的有几条（多出一条就是核心交回来了）；`shell` 是用 `!` 跑的命令（`text` 是命令），
 *   先画成跑着的那种（`ui/shell.js`）
 */

/**
 * 这一句是不是你说的：人（`person`），或者平台上认出是主人的那个人（`external` 带 `owner`）——能操作的场所会话里主人在界面上说的话
 * 核心记成后一种（核心 VL-4；2026-12-17 直播会话：原来只认前一种，先画的那句一直挂着）。
 * @param {any} it
 */
const fromYou = (it) => !it.speaker || it.speaker.kind === 'person' || (it.speaker.kind === 'external' && it.speaker.owner === true);

/** 正文里你说的、和 `text` 一字不差的几条 @param {any[]} items @param {string} text */
const countSaid = (items, text) => items.filter((it) => it.type === 'user' && fromYou(it) && it.text === text).length;

/**
 * 按发送时要不要先画：交回要记下的，不画的交 `null`。
 * @param {string} text @param {string|null} session 正在看的会话（新会话是 `null`） @param {boolean} running 这个会话在回答
 * @param {any[]} items 这个会话这时的正文条目 @param {boolean} [shell] 是用 `!` 跑的命令
 * @returns {Echo|null}
 */
export function echoFor(text, session, running, items) {
  if (typeof text !== 'string' || !text.trim() || running) return null;
  return { session, text, base: countSaid(items, text) };
}

/**
 * 画正文时接上先画的那一句：交回要画的条目和核心交回来了没有（交回来了的调用方把记下的拿掉）。看着别的会话的不接、也不算交回来了。
 * @param {any[]} items @param {Echo|null} echo @param {string|null} current
 * @returns {{items: any[], done: boolean}}
 */
export function withEcho(items, echo, current) {
  if (!echo || (echo.session !== null && echo.session !== current)) return { items, done: false };
  if (echo.session !== null && countSaid(items, echo.text) > echo.base) return { items, done: true };
  const item = { type: 'user', key: 'echo', seq: Number.MAX_SAFE_INTEGER, turn: null, text: echo.text, attachments: [], media: [], speaker: { kind: 'person', name: '' }, opens: false };
  return { items: [...items, item], done: false };
}
