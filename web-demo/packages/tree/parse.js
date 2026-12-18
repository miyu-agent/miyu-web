// @ts-check
//! 目录树卡片的认法（蓝图 `web.md`「目录树卡片」第 1、2、5 条）：代码块的原文 → 一行一项的树，认不出是目录树的交回 `null`。纯的。

/**
 * @typedef {{depth: number, name: string, comment: string, dir: boolean, kids: boolean, path: string}} Node
 *   一行：第几层（根是 0）、名字（照原文，文件夹末尾的 `/` 留着）、注释（没有的是空字）、是不是文件夹、下面有没有东西、从根拼到这一行的路径
 */

// 前面的竖线、空格（懒着取，好让 `|--` 的 `|` 归分叉记号），接分叉记号，再接名字
const BRANCH = /^([ \t │┃|]*?)(?:├|└|┣|┗|`|\+|\\|\|)(?:─|━|-){1,3} ?(.*)$/;
// 只有竖线、空格的行：接着上一层画的，不算一项
const RAIL = /^[ \t │┃|]*$/;
// 名字后面空一格以上接 `#`、`//`、`←`、`<-` 的那一截是注释
const COMMENT = /^(.*?\S)\s+(?:#|\/\/|←|<-+)\s*(.*)$/;

/** 前面那一截有几列：Tab 算 4 列，别的一个字一列。 @param {string} prefix */
const columns = (prefix) => [...prefix].reduce((n, ch) => n + (ch === '\t' ? 4 : 1), 0);

/** @param {string} rest @returns {{name: string, comment: string}} */
function split(rest) {
  const text = rest.trim();
  const m = text.match(COMMENT);
  return m ? { name: m[1].trim(), comment: m[2].trim() } : { name: text, comment: '' };
}

/**
 * 原文 → 树。分叉的行至少 `least` 行、占不空的行（第一行是根的不算）的六成以上才算目录树。
 * @param {string} text
 * @param {number} [least] 至少几行分叉（语言写了 `tree` 的一行就够）
 * @returns {Node[]|null}
 */
export function parseTree(text, least = 2) {
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => !RAIL.test(l));
  /** @type {{depth: number, name: string, comment: string}[]} */
  const rows = [];
  /** 还开着的分叉记号在第几列 */
  let open = /** @type {number[]} */ ([]);
  let branches = 0;
  for (const line of lines) {
    const m = line.match(BRANCH);
    if (!m) {
      // 没有分叉记号的当根：重新数层
      open = [];
      rows.push({ depth: 0, ...split(line) });
      continue;
    }
    branches += 1;
    const col = columns(m[1]);
    while (open.length && open[open.length - 1] >= col) open.pop();
    open.push(col);
    rows.push({ depth: open.length, ...split(m[2]) });
  }
  // 第一行是根的（没有分叉记号）不算进六成里
  const counted = rows.length - (lines.length && !BRANCH.test(lines[0]) ? 1 : 0);
  if (!rows.length || branches < least || branches < counted * 0.6) return null;
  if (rows.some((r) => !r.name)) return null;
  // 一上来就分叉的（没有根）：最浅的那层当第 0 层
  const top = Math.min(...rows.map((r) => r.depth));
  /** @type {string[]} */
  const trail = [];
  return rows.map((r, k) => {
    const depth = r.depth - top;
    const next = rows[k + 1];
    const kids = !!next && next.depth > r.depth;
    const dir = kids || r.name.endsWith('/');
    trail.length = depth;
    trail[depth] = r.name.replace(/\/+$/, '');
    // 根是 `.`、`./` 的不拼进去；只剩根自己的照它写
    const path = trail.filter((seg, i) => !(i === 0 && (seg === '.' || seg === ''))).join('/') || r.name;
    return { depth, name: r.name, comment: r.comment, dir, kids, path };
  });
}

/**
 * 收着哪些文件夹 → 每一行露不露：上面有收着的文件夹（比它浅、还没出它的范围）的不露。
 * @param {Node[]} nodes
 * @param {Set<number>} folded 收着的文件夹是第几行
 * @returns {boolean[]}
 */
export function visible(nodes, folded) {
  /** 收着的那一层；没有是无穷大 */
  let under = Infinity;
  return nodes.map((n, k) => {
    if (n.depth <= under) under = Infinity;
    const shown = under === Infinity;
    if (shown && folded.has(k)) under = n.depth;
    return shown;
  });
}
