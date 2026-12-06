// @ts-check
//! 命令的输出给人看之前洗一遍（照终端界面 `src/jobs/clean.rs`；2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」，
//! 跑着时读到的是原样的字节，颜色、光标移动、进度条的回车都在里面）：
//!
//! - 终端转义序列去掉：CSI（`ESC [` 到结尾那个字）；OSC（`ESC ]`，标题、链接）、DCS（`ESC P`，sixel、tmux 透传）、APC（`ESC _`，
//!   kitty 的图）、PM（`ESC ^`）、SOS（`ESC X`）整段到字串结尾；8 位的写法（U+009B 这些）同 7 位的；别的 `ESC x` 只跳一个字。
//! - 字串里碰到的 `ESC` 后面不是 `\` 的，是字串没收尾就开始了下一段（终端照这样认），从它起认下一段（终端审计 #064）。
//! - 一行里回车覆盖的只留最后一段（进度条）；`\r\n` 照换行；末尾的回车后面还没来字的，那一段先留着。
//! - 别的控制字符去掉，换行、制表符留着（页面的 `pre` 自己排制表符，不像终端要换成空格）。
//!
//! 纯函数，一个字一个字地扫，不递归：一长串没收尾的字串也不会把栈用完。

const ESC = '\x1b';
/** 8 位写法里开一段字串的：OSC、DCS、SOS、PM、APC */
const STRING_8BIT = new Set(['\u009d', '\u0090', '\u0098', '\u009e', '\u009f']);
/** `ESC` 后面跟这几个字的是一段字串 */
const STRING_7BIT = new Set([']', 'P', '_', '^', 'X']);

/** 留下的控制字符：换行、制表符 */
const KEEP = new Set(['\n', '\t']);

/** C0、DEL、C1 控制字符 @param {number} c */
const isControl = (c) => c < 0x20 || (c >= 0x7f && c <= 0x9f);

/**
 * 洗过的输出。
 * @param {string} text
 * @returns {string}
 */
export function clean(text) {
  let out = '';
  let line = '';
  let i = 0;
  const n = text.length;
  /** 跳过 CSI 的参数到结尾那个字（0x40–0x7E）：交回下一个字的位置 @param {number} at */
  const skipCsi = (at) => {
    while (at < n) {
      const c = text.charCodeAt(at++);
      if (c >= 0x40 && c <= 0x7e) break;
    }
    return at;
  };
  /**
   * 跳过一段字串到结尾（`BEL`、`ESC \`、8 位的 ST）：交回下一个字的位置、是不是停在了下一段的 `ESC` 上（那个 `ESC` 已经读过了）。
   * @param {number} at @returns {[number, boolean]}
   */
  const skipString = (at) => {
    while (at < n) {
      const c = text[at++];
      if (c === '\x07' || c === '\u009c') return [at, false];
      if (c === ESC) {
        if (text[at] === '\\') return [at + 1, false];
        return [at, true];
      }
    }
    return [at, false];
  };
  /** 刚读过一个 `ESC`：跳过它起头的那一段，没收尾的字串又碰上 `ESC` 的接着跳下一段 @param {number} at */
  const skipEscapes = (at) => {
    let pending = true;
    while (pending && at < n) {
      const c = text[at++];
      if (c === '[') {
        at = skipCsi(at);
        pending = false;
      } else if (STRING_7BIT.has(c)) [at, pending] = skipString(at);
      else pending = false;
    }
    return at;
  };
  while (i < n) {
    const c = text[i++];
    if (c === ESC) i = skipEscapes(i);
    else if (c === '\u009b') i = skipCsi(i);
    else if (STRING_8BIT.has(c)) {
      const [at, next] = skipString(i);
      i = next ? skipEscapes(at) : at;
    } else if (c === '\n') {
      out += `${line}\n`;
      line = '';
    } else if (c === '\r') {
      // `\r\n` 照换行；单独的回车是这一行从头重写（进度条）。回车在末尾的（跑着时读到的半截，后面的字还没来）先留着：
      // 终端上这时看到的也还是这一行
      if (i < n && text[i] !== '\n') line = '';
    } else if (KEEP.has(c) || !isControl(c.charCodeAt(0))) line += c;
  }
  return out + line;
}
