// @ts-check
//! 你用 `!` 跑的命令（蓝图 `web.md`「对话区」的「你跑的命令」；照终端 `ui/shell_rows.rs`）：位置、气泡照你说的话（`said.js`），
//! 气泡里三段——
//!
//! - `! 命令`：等宽、强调色；
//! - 输出：等宽、暗色。跑完的照视图里的 `shell.text`，长的留头尾各 10 行、中间写「已省略 N 行」（核心先截过的那一行照原样）；跑着时露着
//!   到这时为止的最后几行，持续刷新（2026-12-06 主人：「`!` 运行命令要有一块持续刷新的输出预览」，`shell-live.js` 照 `shell.output` 读）；
//! - 最后一行：跑着时转圈加「运行中」；跑完「退出码 0 · 1.2s」暗字，非 0、被信号杀、超时红字，被打断、核心重启没跑完暗字。
//!
//! 悬停露复制（复制命令），没有编辑（重做只认说的话）。读输出的回调由整页给（`Actions.shellOutput`），节点不摸全局；节点换掉、拿掉、
//! 换会话时对话区调 `stopShell` 停读。
//!
//! 同一条命令（会话加序号）同一时刻只有一路在读：重开页面时对话区会把这一条重画好几遍，原来每画一遍起一路、换掉的那一路要等挂着的
//! 那次读回来才停，开头同时发出好几份读最后几行、几条重叠的接着读（2026-12-07 实测）。现在新画的节点接过已有的那一路，读到的字画到
//! 新节点上；停的只有最后接手的那个节点。

import { h, icon } from './dom.js';
import { t } from '../util/res.js';
import { foldOutput, shellStatus, shellRows } from '../model/shell.js';
import { ShellLive } from './shell-live.js';
import { button } from './said.js';

/** 在读的：会话加序号 → 那一路和现在接着它的节点 @type {Map<string, {live: ShellLive, node: Element}>} */
const readers = new Map();
/** 画着的节点 → 它读的那一路的键（`stopShell` 照它找） @type {WeakMap<Element, string>} */
const keyOf = new WeakMap();

/**
 * 跑命令的那一条。
 * @param {{key: string, seq: number, text: string, shell: import('../model/shell.js').Shell}} it
 * @param {import('./said.js').Actions} on
 * @param {import('./said.js').Media} media
 */
export function shellNode(it, on, media) {
  const s = it.shell;
  const command = h('div.user-shell-command', h('span.user-shell-mark', '!'), ' ', it.text.replace(/^\n+|\n+$/g, ''));
  const output = h('pre.user-shell-output');
  let foot;
  if (s.running) {
    const spin = icon('loader-circle');
    spin.classList.add('is-spin');
    foot = h('div.user-shell-status.is-running', spin, h('span', t('shell.running')));
  } else {
    const st = shellStatus(s);
    foot = st ? h(`div.user-shell-status.tone-${st.tone}`, st.text) : null;
  }
  const bubble = h('div.user-bubble.user-shell', command, output, foot);
  const actions = h('div.msg-actions.user-actions', it.text ? button('copy', t('said.copy'), () => on.copy(it.text)) : null);
  const node = h('div.user-message.is-shell', bubble, actions);
  if (s.running) {
    output.hidden = true;
    // 刚按了发送、核心还没交回来的那一句（`model/echo.js` 先画的）没有序号，不读
    const session = media.session;
    if (it.key !== 'echo' && session && on.shellOutput && it.seq > 0) {
      const read = on.shellOutput;
      const key = `${session}\n${it.seq}`;
      const draw = (/** @type {string} */ text) => {
        output.textContent = text;
        output.hidden = !text;
      };
      const alive = () => node.isConnected;
      const had = readers.get(key);
      // 这一条已经有一路在读（被重画了）：接过来，不另起
      if (had && !had.live.done) {
        had.node = node;
        had.live.handTo(draw, alive);
      } else {
        const live = new ShellLive((after, wait) => read(session, it.seq, after, wait), draw, shellRows(), alive);
        readers.set(key, { live, node });
        live.start();
      }
      keyOf.set(node, key);
    }
  } else fillOutput(output, s.text);
  return node;
}

/** 跑完的输出：照行折，中间那一行「已省略 N 行」淡一档；没有输出的不占地方。 @param {HTMLElement} pre @param {string} text */
function fillOutput(pre, text) {
  const fold = foldOutput(text);
  if (!fold) {
    pre.hidden = true;
    return;
  }
  if (!fold.omitted) {
    pre.textContent = fold.head;
    return;
  }
  pre.append(`${fold.head}\n`, h('span.user-shell-omitted', t('shell.omitted', { count: fold.omitted })), `\n${fold.tail}`);
}

/**
 * 节点换掉、拿掉了（这一条跑完了、换了会话）：不再读它的输出，挂着的那次读回来丢掉。那一路已经交给新画的节点的（同一条被重画了）
 * 不停；不是跑命令的、没在读的什么都不做。
 * @param {Element} node
 */
export function stopShell(node) {
  const key = keyOf.get(node);
  if (key === undefined) return;
  keyOf.delete(node);
  const rec = readers.get(key);
  if (rec?.node !== node) return;
  rec.live.stop();
  readers.delete(key);
}
