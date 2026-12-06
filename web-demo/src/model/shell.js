// @ts-check
//! 人用 `!` 跑的命令（蓝图 `web.md`「对话区」的「你跑的命令」；终端界面 `tui.md`「人自己跑命令 `!`」，核心设计 57、SH-1）：
//! 输入框里认不认、视图条目那一格怎么规整、跑完那一行写什么、长输出怎么折。纯函数，画法在 `ui/shell.js`。
//!
//! 2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」——跑着时读输出见 `ui/shell-live.js`。

import { res, t } from '../util/res.js';
import { seconds } from './format.js';

/** 跑完的输出折行前多于头尾各这么多行的，中间写省了几行（照终端 `ui/shell_rows.rs` 的 `KEEP`） */
export const KEEP = 10;

/**
 * 跑着时露几行：`layout.json` 的 `shell_rows`，同终端后台命令面板的 `output.panel_rows`（12）——比跑完折起来的头尾各 10 行少，跑着的
 * 那一块不至于把正文顶出一屏；`shell.output` 头一次要的 `tail` 也照它。读不到的照 12。
 */
export const shellRows = () => (Number.isInteger(res.layout?.shell_rows) && res.layout.shell_rows > 0 ? res.layout.shell_rows : 12);

/**
 * @typedef {{running: boolean, exit: number|null, signal: number|string|null, text: string, omitted: number|null,
 *   duration_ms: number|null, reason: 'timed_out'|'interrupted'|'aborted'|null}} Shell
 *   视图 `user` 条目的 `shell`（核心 `view.md`）：还没跑完是 `running`；跑完的有 `exit` 或 `signal`、输出（标准输出错误合在一起，
 *   太长的核心已截了头尾、中间一行写省了多少）、`omitted`、用时；异常结束另有 `reason`
 */

const REASONS = new Set(['timed_out', 'interrupted', 'aborted']);

/**
 * 视图条目的 `shell` 规整成 [`Shell`]；不是跑命令的那一句（没有这一格）是 `null`。
 * @param {unknown} raw @returns {Shell|null}
 */
export function shellOf(raw) {
  if (raw === true) return { running: true, exit: null, signal: null, text: '', omitted: null, duration_ms: null, reason: null };
  if (!raw || typeof raw !== 'object') return null;
  const s = /** @type {any} */ (raw);
  const num = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    running: s.running === true,
    exit: num(s.exit),
    signal: typeof s.signal === 'number' || (typeof s.signal === 'string' && s.signal) ? s.signal : null,
    text: typeof s.text === 'string' ? s.text : '',
    omitted: num(s.omitted),
    duration_ms: num(s.duration_ms),
    reason: REASONS.has(s.reason) ? s.reason : null,
  };
}

/**
 * 输入框里的这一句是不是跑命令：头一个字是 `!` 的是（照终端：打的、粘的、翻出来的一个认法），交回去掉 `!` 和紧跟的空白的命令；
 * 不是的交 `null`。只有一个 `!` 的交空串（调用的一方提示「输入要跑的命令」，不发）。
 * @param {string} text @returns {string|null}
 */
export function shellCommand(text) {
  if (typeof text !== 'string' || !text.startsWith('!')) return null;
  return text.slice(1).replace(/^\s+/, '');
}

/**
 * 跑完的输出照行折（照终端：多于头尾各 [`KEEP`] 行的中间写「已省略 N 行」；核心先截过一次的，那一行照原样在字里）。
 * 末尾的换行去掉；没有输出的交 `null`。
 * @param {string} text @param {number} [keep]
 * @returns {{head: string, omitted: number, tail: string}|null} `omitted` 是 0 的整段在 `head` 里
 */
export function foldOutput(text, keep = KEEP) {
  const body = text.replace(/\n+$/, '');
  if (!body) return null;
  const lines = body.split('\n');
  if (lines.length <= 2 * keep) return { head: body, omitted: 0, tail: '' };
  return { head: lines.slice(0, keep).join('\n'), omitted: lines.length - 2 * keep, tail: lines.slice(-keep).join('\n') };
}

/**
 * 跑完那一行写什么、什么语气（照终端 `ui/shell_rows.rs` 的 `status`）：「退出码 0 · 1.2s」暗字；非 0 的、被信号杀的、超时的红字；
 * 被打断、核心重启没跑完的暗字。没跑完的交 `null`。
 * @param {Shell} s @returns {{text: string, tone: 'dim'|'error'}|null}
 */
export function shellStatus(s) {
  if (s.running) return null;
  const elapsed = seconds(s.duration_ms ?? 0);
  if (s.reason === 'timed_out') return { text: t('shell.timed_out'), tone: 'error' };
  if (s.reason === 'interrupted') return { text: t('shell.interrupted'), tone: 'dim' };
  if (s.reason === 'aborted') return { text: t('shell.aborted'), tone: 'dim' };
  if (s.exit != null) return { text: t('shell.exited', { code: s.exit, elapsed }), tone: s.exit === 0 ? 'dim' : 'error' };
  if (s.signal != null) return { text: t('shell.signal', { signal: s.signal, elapsed }), tone: 'error' };
  // 没有退出码、没有信号、也没写原因的：照核心重启没跑完写
  return { text: t('shell.aborted'), tone: 'dim' };
}
