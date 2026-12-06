// @ts-check
//! 输入框里以 `!` 打头的是跑命令（蓝图 `web.md`「输入框」的「跑命令」；照终端 `app/shell_send.rs`、`tui.md`「人自己跑命令 `!`」第 1、2 条）：
//! 回车交 `session.send {shell: true}`，`text` 是去掉 `!` 和紧跟的空白的命令，不当话发；其余同说话（开会话、在回答时排着）。
//! 不能带附件（核心回 `bad_params`）：说一句「跑命令不能带附件」，字和附件都留在框里。框里的文件块照说话一样换回路径（带引号，
//! 正好是命令行的写法）。记进输入历史的是框里原样（带 `!`），翻出来回车照旧是跑命令。
//!
//! 框里头一个字是 `!` 时，框下面那一排左边露一个小标签：没写命令时写「输入要跑的命令」，写了写「回车运行命令」（终端是框线换色、
//! 提示符换 `!`；网页不画描边，照框里别的小标签的样子）。从 `composer.js` 拆出来，那个文件已经很长了。

import { t } from '../util/res.js';
import { shellCommand } from '../model/shell.js';
import { expand } from '../model/blocks.js';
import { sendTooLong } from '../core/connection.js';

/**
 * @typedef {{input: {value: string}, blocks: Map<string, string>, payload: () => Array<{has: () => boolean}>, say: (text: string) => void,
 *   set: (text: string) => void, remember: (text: string) => void, newTip?: () => void,
 *   on: {send: (text: string, extra: Record<string, any>) => Promise<boolean>}}} Box
 *   输入框里这几样（`Composer`；测试里拿一个假的）
 */

/**
 * 回车时框里的字是跑命令的：发出去交回 `true`；不是跑命令的交 `false`（照说话往下走）。
 * @param {Box} box @param {string} text 框里原样的字
 * @returns {Promise<boolean>}
 */
export async function submitShell(box, text) {
  const command = shellCommand(text);
  if (command === null) return false;
  // 带附件的不发（同终端）：字和附件留在框里
  if (box.payload().some((p) => p.has())) {
    box.say(t('shell.no_attachments'));
    return true;
  }
  if (!command.trim()) {
    box.say(t('shell.placeholder'));
    return true;
  }
  const sent = expand(command, box.blocks);
  if (sendTooLong(sent, { shell: true })) {
    box.say(t('too_long'));
    return true;
  }
  box.set('');
  const ok = await box.on.send(sent, { shell: true });
  box.remember(text);
  if (ok) {
    box.blocks = new Map();
    if (box.input.value === '') box.newTip?.();
    return true;
  }
  // 拒了：字放回去（框里又写了的不覆盖）
  if (box.input.value === '') box.set(text);
  return true;
}

/**
 * 框里的字变了：头一个字是 `!` 的给整个框打 `is-shell`、露小标签，写的字照有没有命令换；不是的收起。
 * @param {{box: HTMLElement, shellTag: HTMLElement, input: {value: string}}} c
 */
export function syncShellTag(c) {
  const command = shellCommand(c.input.value);
  const on = command !== null;
  c.box.classList.toggle('is-shell', on);
  c.shellTag.hidden = !on;
  const text = on ? t(command.trim() ? 'shell.enter' : 'shell.placeholder') : '';
  if (c.shellTag.textContent !== text) c.shellTag.textContent = text;
}
