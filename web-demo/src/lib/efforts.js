// @ts-check
//! 模型的思考强度有哪几档（核心 `model.list` 的 `facts.reasoning`）：换模型菜单的思考强度控件和设置页「选思考强度」的项（核心 PC-5）共用。纯的。

/**
 * 这个模型的思考强度有哪几档（`model.list` 里它的 `facts.reasoning`，核心施工 8-7；能关的带 `off`，8-18）。池、列表里没有的、
 * 没写的是空的：菜单里就不画思考强度那一行（池不设思考强度，蓝图「换模型的菜单」第 2 条）。
 * @param {any} list
 * @param {string|null} ref
 * @returns {string[]}
 */
export function effortLevels(list, ref) {
  if (!list || !ref || ref.startsWith('@')) return [];
  for (const p of list.providers ?? []) {
    const m = (p.models ?? []).find((x) => x.ref === ref);
    if (m) return Array.isArray(m.facts?.reasoning?.value) ? m.facts.reasoning.value : [];
  }
  return [];
}
