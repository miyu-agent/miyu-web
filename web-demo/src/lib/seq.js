// @ts-check
//! 条目编号里的序号：编号照生出它的那条事件的序号写，字母打头（`m12`、`e30` → 12、30；`b6.1` → 6）；认不出的是 0。正文排序、往前翻页的游标都照它。

/** @param {unknown} id */
export const seqOf = (id) => Number.parseInt(String(id).replace(/^[a-z]+/, ''), 10) || 0;
