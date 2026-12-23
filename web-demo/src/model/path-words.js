// @ts-check
//! 正文、行内代码里像路径的字（蓝图 `web.md`「她的回答：Markdown」第 4 条，认法照终端的 `markdown/paths.rs`）：像不像只看写法，真不真在问
//! 宿主（`ui/path-links.js`）。纯函数。

import { lineless } from '../lib/open-file.js';
import { localPath } from './paths.js';

/** 一截连着的字：空白、括号、引号、中文标点断开（中文句子里不空格，「改好了（src/a.rs），另见」照这些断）；路径里的汉字照留 */
const WORD = /[^\s()[\]<>"'`「」『』（）《》“”‘’，。；：！？、]+/g;
/** 末尾的西文句读不算路径（`见 a.rs.`）；`:12` 这样带行号的留着 */
const TRAIL = /[,.;:!?]+$/;

/**
 * 写法像路径：带 `/` 或 `\`（不是地址），或者 `名字.后缀`（`Cargo.toml`）。一个词、版本号（`1.2`）不算。
 * @param {string} word
 */
export function looksLikePath(word) {
  if (!word || word.includes('://')) return false;
  if (/[\\/]/.test(word)) return /[\p{L}\p{N}]/u.test(word);
  const dot = word.lastIndexOf('.');
  return dot > 0 && /\p{L}/u.test(word.slice(0, dot)) && /^[a-z0-9]*[a-z][a-z0-9]*$/i.test(word.slice(dot + 1));
}

/**
 * 一段字里像路径的几截：起止（行号算在里面），照先后要问的绝对路径。`:12` 去掉再问；`#12` 可能是文件名里真有的，先照原样。
 * @param {string} text @param {Parameters<typeof localPath>[1]} where
 * @returns {Array<{start: number, end: number, paths: string[]}>}
 */
export function pathWords(text, where) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const word = m[0].replace(TRAIL, '');
    const bare = lineless(word);
    if (!looksLikePath(bare)) continue;
    const paths = [...new Set((word.slice(bare.length).startsWith('#') ? [word, bare] : [bare]).map((p) => localPath(p, where)))].filter((p) => p != null);
    if (paths.length) out.push({ start: m.index, end: m.index + word.length, paths });
  }
  return out;
}
