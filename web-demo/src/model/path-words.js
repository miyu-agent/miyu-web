// @ts-check
//! 正文、行内代码里像路径的字，Markdown 链接的地址里写的本机路径（蓝图 `web.md`「她的回答：Markdown」第 3、4 条，认法照终端的
//! `markdown/paths.rs`、`open.rs`）：像不像只看写法，正文里的真不真在问宿主（`ui/path-links.js`）。纯函数。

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

/** 不当本机路径的开头：网络位置（`//host`、`\\server`，去打开它就会连到别的机器）、页内锚点、`?`、没写协议的网址 */
const FOREIGN = /^(?:[\\/]{2}|[#?]|www\.)/i;
/** 「协议:」开头；盘符（`C:\`、`C:/`）不算，在不在 Windows 上由 `localPath` 看 */
const SCHEME = /^(?![a-z]:[\\/])[a-z][a-z0-9+.-]*:/i;

/** 只有 `.`、`..` 的：这个目录、上一层 */
const DOTS = /^\.{1,2}(?:[\\/]\.{1,2})*[\\/]?$/;

/**
 * Markdown 链接的地址（`[字](地址)`）里写的本机路径：`%20` 这样的转义解开，末尾的 `:12` 去掉（`#12` 可能是文件名里真有的，留着，打开时
 * 先照原样）；别的协议、网络位置、页内锚点、写法不像路径的是 `null`。解开前后都查，夹着看不见的字的也认得出协议。
 * 链接的字去掉反引号以后和地址一模一样的（`[LICENSE](LICENSE)`）也算；`localhost:3000` 这样带着端口号的不算。
 * @param {string} target @param {string} [label] 链接的字 @returns {string|null}
 */
export function linkPath(target, label = '') {
  const raw = target.trim();
  let path = raw;
  try { path = decodeURIComponent(raw); } catch { /* 不成对的 `%`（`100%.md`）：照原样 */ }
  for (const text of [raw, path]) {
    if (/\p{Cc}/u.test(text)) return null;
    const seen = text.replace(/[\s\p{Cf}]/gu, '');
    if (FOREIGN.test(seen) || SCHEME.test(lineless(seen))) return null;
  }
  const bare = lineless(path);
  const name = label.replaceAll('`', '').trim();
  const same = bare === path && (name === raw || name === path) && /[\p{L}\p{N}]/u.test(name);
  if (!same && !DOTS.test(bare) && !looksLikePath(bare)) return null;
  return path[bare.length] === ':' ? bare : path;
}

/** 首字母大写的 `Next.js`、`ASP.NET`：多半是名字，不是文件 */
const PRODUCT = /^\p{Lu}.*\.(?:js|JS|net|NET|io)$/u;

/**
 * 一看就是一个文件：带目录、最后一段是 `名字.后缀`、中间没有别的 `名字.后缀`。没有方括号标明是链接的地方（「标题（地址）」）、方括号紧跟着
 * 字母数字的（`handlers[type](event.data)`）照它认：「速度（km/h）」「前端（React/Next.js）」「清空（/clear）」都不算。
 * @param {string} path `linkPath` 认得的
 */
export function plainlyFile(path) {
  const parts = lineless(path).split(/[\\/]/);
  const name = parts.pop() ?? '';
  return parts.length > 0 && looksLikePath(name) && !parts.some(looksLikePath) && !PRODUCT.test(name);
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
