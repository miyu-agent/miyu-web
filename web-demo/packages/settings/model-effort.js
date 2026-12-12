// @ts-check
//! 模型详情里的「思考程度」一行（蓝图 `web.md`「设置页」第 14 条，2026-12-12 主人定）：每档一个小标签，点哪个用哪个（写进 `effort`），
//! 再点选中的那档回到默认（删掉 `effort`）；悬停露 × 删掉一档，行尾「＋」原地出一个小框加一档（写进 `reasoning`，整条照显示的写，从此
//! 手写的盖过目录的）。任何模型都有这一行，档位表空着只有「＋」。不配说明文字；核心拒了在这一行下面写一句短话，不出配置键名和原值。
//! 原来是「思考档位」一行加一个思考程度的下拉，两行说的是同一件事。

import { h, icon } from '../../src/lib/dom.js';
import { shell, textField } from './rows.js';
import { LAYER, expectFor, writtenIn } from './model.js';

/** 一档最多几个字（核心 `providers.<id>.models.<model>.reasoning` 的每一项） */
export const LEVEL_MAX = 32;

/** 档位名照核心规整（`miyu_models::effort::normalize`）：`none`、`disabled` 读成 `off`。 @param {string} name */
const norm = (name) => (name === 'none' || name === 'disabled' ? 'off' : name);

/**
 * 显示哪几档：这一层写了 `reasoning` 的照写的（规整、重复的只留第一个，同核心），写的是空表就是一档都没有；没写的照 `model.list` 的
 * `facts.reasoning`（目录的，能关思考的连 `off`）。照配置的那一份先画：存完重读配置就是新的，不用等模型列表回来。
 * @param {any} entry `reasoning` 那一项的 `entry` @param {any} facts 这个模型的 `facts` @returns {string[]}
 */
export function shownLevels(entry, facts) {
  const raw = writtenIn(entry, LAYER) && Array.isArray(entry.value) ? entry.value : (facts?.reasoning?.value ?? []);
  /** @type {string[]} */
  const out = [];
  for (const v of raw) if (typeof v === 'string' && !out.includes(norm(v))) out.push(norm(v));
  return out;
}

/**
 * 选中的那档：这一层写了 `effort`、又在档位里的（照规整的名字比）；没写的、写的不在档位里的（核心照没写办）都不选。
 * @param {any} entry `effort` 那一项的 `entry` @param {string[]} levels @returns {string|null}
 */
export function chosenLevel(entry, levels) {
  if (!writtenIn(entry, LAYER) || typeof entry.value !== 'string') return null;
  const v = norm(entry.value);
  return levels.includes(v) ? v : null;
}

/**
 * @typedef {{levels: string, effort: string}} Keys 两项的完整键名
 * @typedef {{key: string, value?: any, unset?: true, expect: any}} Change
 */

/**
 * 点一档：没选着的写进 `effort`；点选中的那档删掉 `effort`（回到默认）。
 * @param {Keys} keys @param {any} effort `effort` 的 `entry` @param {string|null} chosen @param {string} level @returns {Change[]}
 */
export function pickChanges(keys, effort, chosen, level) {
  const expect = expectFor(effort, LAYER);
  return [level === chosen ? { key: keys.effort, unset: true, expect } : { key: keys.effort, value: level, expect }];
}

/**
 * 删一档：整条照显示的写；删的正是选中的那档，`effort` 一起删掉（不留一个不在档位里的值，一条 `config.set` 一起成）。
 * @param {Keys} keys @param {{levels: any, effort: any}} entries @param {string[]} levels @param {string|null} chosen @param {string} level
 * @returns {Change[]}
 */
export function dropChanges(keys, entries, levels, chosen, level) {
  /** @type {Change[]} */
  const out = [{ key: keys.levels, value: levels.filter((v) => v !== level), expect: expectFor(entries.levels, LAYER) }];
  if (level === chosen) out.push({ key: keys.effort, unset: true, expect: expectFor(entries.effort, LAYER) });
  return out;
}

/**
 * 加一档：去掉前后空白接在最后；空的、已经有的（照规整的名字比）交 `null`，什么都不存（同别的列表：同一项不写两遍）。
 * @param {Keys} keys @param {any} entry `reasoning` 的 `entry` @param {string[]} levels @param {string} text @returns {Change[]|null}
 */
export function addChanges(keys, entry, levels, text) {
  const v = text.trim();
  if (!v || levels.includes(norm(v))) return null;
  return [{ key: keys.levels, value: [...levels, v], expect: expectFor(entry, LAYER) }];
}

/**
 * 详情里这一行。`item(field)` 照模型详情的写法取配置清单里这个模型的那一项（`model-detail.js`）；老核心清单里没有这两项的不画。
 * @param {any} dialog @param {(field: string) => any} item @param {any} facts 这个模型的 `facts`
 */
export function effortRow(dialog, item, facts) {
  const ctx = dialog.ctx;
  const levelsItem = item('reasoning');
  const effortItem = item('effort');
  if (!levelsItem || !effortItem) return null;
  const keys = { levels: levelsItem.key, effort: effortItem.key };
  const entries = { levels: levelsItem.entry, effort: effortItem.entry };
  const levels = shownLevels(entries.levels, facts);
  const chosen = chosenLevel(entries.effort, levels);
  // 拒了的原因：写在整行下面（不在名字下面、不压在小标签上面），校验没过的照一句短话，别的（别处改过了）照原话
  const note = h('p.set-error', { hidden: true });
  /** @type {ReturnType<typeof shell>} */
  let row;
  /** @param {Change[]|null} changes @returns {Promise<boolean>} */
  const run = async (changes) => {
    if (!changes) return true;
    note.hidden = true;
    row.busy();
    const why = await dialog.saveMany(LAYER, changes);
    if (!why) {
      row.done();
      return true;
    }
    row.idle();
    note.textContent = dialog.lastProblems?.length ? ctx.text('models.level_rejected') : why;
    note.hidden = false;
    return false;
  };
  const chip = (/** @type {string} */ level) => {
    const on = level === chosen;
    const el = h(`span.set-chip.is-level${on ? '.is-on' : ''}`, {
      role: 'button', tabindex: '0', 'aria-pressed': String(on),
      onclick: () => run(pickChanges(keys, entries.effort, chosen, level)),
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        el.click();
      },
    }, h('span', level), h('button', { type: 'button', 'aria-label': '×', onclick: (/** @type {Event} */ e) => {
      e.stopPropagation();
      run(dropChanges(keys, entries, levels, chosen, level));
    } }, icon('x')));
    return el;
  };
  const add = h('button.set-chip.is-add', { type: 'button', title: ctx.text('add'), 'aria-label': ctx.text('add') }, icon('plus'));
  add.addEventListener('click', () => {
    const field = /** @type {HTMLInputElement} */ (textField('', 'text', '', (text) => {
      const changes = addChanges(keys, entries.levels, levels, text);
      // 空的、已经有的：框收回成「＋」，什么都不存
      if (!changes) field.replaceWith(add);
      else run(changes);
    }));
    field.maxLength = LEVEL_MAX;
    // `Esc` 收回成「＋」（设置框在捕获阶段先拿到：改了的发 `set-revert`，没改的照最上面那一层发 `set-dismiss`，这个框排在小窗后面）
    const back = () => { if (field.isConnected) field.replaceWith(add); };
    field.dataset.setDismiss = '1';
    field.addEventListener('set-revert', back);
    field.addEventListener('set-dismiss', back);
    // 没写字就走开的也收回
    field.addEventListener('blur', () => { if (!field.value.trim()) back(); });
    add.replaceWith(field);
    field.focus();
  });
  row = shell({ name: ctx.text('models.effort'), control: h('div.set-chips', levels.map(chip), add) });
  row.el.append(note);
  // 刚存成的：存完整页重读重画了，对勾画在新的这一行上
  if (dialog.justSaved?.(keys.levels) || dialog.justSaved?.(keys.effort)) row.done();
  return row.el;
}
