// @ts-check
//! 框里左下角 `+` 的菜单列什么（蓝图 `web.md`「输入框」的「`+` 菜单」，2026-12-07 主人：「左下角的加号可以代表额外功能、选项」）。
//! 不碰 DOM：软件包挂进 `composer.plus` 的（附件的「添加文件」这类，`{id, label, icon?, run}`）排前面，后面是框自己的两项
//! 「运行命令」「命令」。框锁着（没选人格、只读存档这类，打不了字）时自己那两项不列：填进去的字也打不进框里。一项都没有的不露 `+`。

import { t } from '../util/res.js';

/** @typedef {{id: string, label: string, icon?: string, run: () => void}} Item 菜单里的一项 */

/**
 * 框里打头填 `mark`（`!` 跑命令、`/` 斜杠命令）以后是什么：空的就是它；已经是它打头的不动；有字的加在最前面（框里写好的字不丢，
 * 写了一条命令再点「运行命令」正好变成跑它）。
 * @param {string} text @param {string} mark
 */
export function prefixed(text, mark) {
  return text.startsWith(mark) ? text : `${mark}${text}`;
}

/**
 * 框自己的两项。`box` 是输入框（`Composer`；测试里拿一个假的）：`set` 换字（会照字开斜杠命令列表、露 `!` 的小标签），`focus` 放回焦点。
 * @param {{input: {value: string}, set: (text: string) => void, focus: () => void}} box
 * @returns {Item[]}
 */
export function ownItems(box) {
  const fill = (/** @type {string} */ mark) => () => {
    box.set(prefixed(box.input.value, mark));
    box.focus();
  };
  return [
    { id: 'shell', label: t('plus.shell'), icon: 'square-terminal', run: fill('!') },
    { id: 'commands', label: t('plus.commands'), icon: 'square-slash', run: fill('/') },
  ];
}

/**
 * 菜单里的几项：挂进来的（写法不对的——没有名字、没有 `run`——不要）在前，照挂载位的先后；没锁着的接上框自己的。
 * @param {any[]} mounted 挂载位 `composer.plus` 的
 * @param {Item[]} own 框自己的（`ownItems`）
 * @param {boolean} locked 框锁着吗
 * @returns {Item[]}
 */
export function plusItems(mounted, own, locked) {
  const theirs = mounted.filter((x) => typeof x?.label === 'string' && x.label && typeof x?.run === 'function');
  return locked ? theirs : [...theirs, ...own];
}
