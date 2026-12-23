// @ts-check
//! 行内的写法 → 一串节点（蓝图 `web.md`「她的回答：Markdown」第 3 条，照旧版 `app.js:4246-4578`）。纯函数，不碰 DOM：
//! 节点交给 `build.js` 造 DOM，这里测得了。
//!
//! 照这个先后认：独占一行的「标题（地址）」；`\(…\)`、`$$…$$`、`$…$` 公式；反斜杠转义；换行；`` `代码` ``；
//! `![说明](地址)` 图片（旧版没有，蓝图「图片」第 1 条加的）；`[^名字]` 脚注的引用；`[字](地址)`；引用式链接 `[字][名字]`、`[名字]`（照 `parse.js` 收的定义）；不带属性的 `<br>`；
//! 成对、不带属性的 `<kbd>` 这几个（第 1 条，2026-10-23）；`<地址>`；裸地址；`~~删除~~`；`***粗斜***`、`___粗斜___`；`**粗**`、`__粗__`；`*斜*`、`_斜_`。
//! 认不出的照字。嵌套最多 `markdown.json` 的 `inline_depth` 层，再深的整段照字。
//!
//! 节点：字是字符串（挨着的并成一段）；别的是 `{type, …}`，见 [`Inline`]。

import { res } from '../util/res.js';
import { linkPath, looksLikePath, plainlyFile } from '../model/path-words.js';
import { lineless } from '../lib/open-file.js';
import { INLINE_TAGS, safeAttrs } from './html.js';

/**
 * 一个行内节点。
 * @typedef {string
 *   | {type: 'br'}
 *   | {type: 'code', text: string}
 *   | {type: 'math', tex: string, raw: string}
 *   | {type: 'link', href?: string, path?: string, kids: Inline[], title?: string}
 *   | {type: 'autolink', href: string, text: string}
 *   | {type: 'image', src: string, alt: string, title?: string}
 *   | {type: 'titled', href?: string, path?: string, indent: string, title: Inline[], gap: string, open: string, url: string, close: string}
 *   | {type: 'del' | 'strong' | 'em', kids: Inline[]}
 *   | {type: 'tag', tag: string, attrs?: {style?: string, title?: string}, kids: Inline[]}
 *   | {type: 'fnref', id: string, raw: string}} Inline
 *   `tag` 是放行的成对标签（`TAGS` 里的，名字小写）；`fnref` 是 `[^名字]`，有没有定义造 DOM 时才知道，没有的照 `raw` 写；
 *   `math` 的 `raw` 是原文：KaTeX 排不了时照它写（第 6 条）；`autolink` 是 `<地址>` 和裸地址，字照原样；
 *   `titled` 是「标题（地址）」一整行，标题、括号、地址都在同一个链接里；链接网上的、`file://` 的带 `href`，写成路径的带 `path`（绝对路径）
 */

/**
 * 链接指到哪：网上的、`file://` 的是 `href`，本机路径是 `path`（换好的绝对路径）。
 * @typedef {{href?: string, path?: string}} Target
 * @typedef {{local?: (path: string) => (string|null), tail?: string}} Links `local` 把写的本机路径换成绝对路径，换不成的是 `null`（没给的，本机路径
 *   一律照字）；`tail` 是还在收的回答的最后一行
 */

/**
 * 这一条回答的链接定义（`[名字]: 地址`，`parse.js` 解析前收好、解析完拿掉）：名字照 `refKey` 规范过 → 指到哪、标题。
 * 解析是同步的一口气，挂在模块上不会串到别的回答。
 * @type {Map<string, Target & {title: string|null}>}
 */
let refs = new Map();
/** 这一条回答的本机路径怎么认 @type {Links} */
let links = {};

/** 链接定义的名字：不分大小写、空白并成一个 @param {string} label */
export const refKey = (label) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/** 有没有这个名字的链接定义 @param {string} key `refKey` 规范过的 */
export const hasRef = (key) => refs.has(key);

/**
 * 解析一条回答：照 `how` 认本机路径，先收链接定义（`defs`），再跑 `fn`（里面的 `inline` 认引用式链接）。
 * @template T @param {Links} how @param {() => typeof refs} defs @param {() => T} fn @returns {T}
 */
export function withLinks(how, defs, fn) {
  const was = { refs, links };
  links = how;
  refs = new Map();
  try {
    refs = defs();
    return fn();
  } finally {
    ({ refs, links } = was);
  }
}

/**
 * 链接的地址指到哪（第 3 条）：`http`、`https`、`file`，或者本机路径；都不是的是 `null`，照字写。
 * @param {string} value @param {string} [label] 链接的字 @returns {Target|null}
 */
export function linkTarget(value, label) {
  const href = validLinkUrl(value);
  if (href) return { href };
  const written = links.local ? linkPath(value, label) : null;
  const path = written && links.local?.(written);
  return path ? { path } : null;
}

/** 带协议的只认这几种地址（第 3 条）。`file` 在里面是因为模型会拿它指本机路径（旧版 `app.js:4246`）。 */
const SCHEME = /^(?:https?|file):\/\//i;
const PROTOCOLS = ['http:', 'https:', 'file:'];
/** 反斜杠后面照字写的几个。 */
const ESCAPES = '\\`*_[]|~$';
/** 不带属性的 `<br>`、`<br/>`、`<br />`，大小写不论；粘着从游标处试。带属性的、别的标签照字（第 1 条）。 */
const BREAK_TAG = /<br[ \t]*\/?>/iy;
/** 放行的成对行内标签（第 1 条）：不带属性，里面照行内的写法；配不上收尾的照字。 */
export const TAGS = INLINE_TAGS;
/** 放行的标签开头：名字后面可以跟属性（`html.js` 挑剩安全的几样），不跨 `<`、`>` */
const OPEN_TAG = new RegExp(`<(${TAGS.join('|')})(\\s[^<>]*)?>`, 'iy');
/** 脚注的引用 `[^名字]`：名字不带空白、`]`，最长 40 个字（同 `parse.js` 的定义）。 */
export const FOOTNOTE_NAME = '[^\\]\\s]{1,40}';
const FOOTNOTE_REF = new RegExp(`\\[\\^(${FOOTNOTE_NAME})\\]`, 'y');
/**
 * 裸地址：中日韩的标点一个都不进地址（「…archlinux.org、AUR」里顿号后面还有字母，只修末尾不够，
 * 整段会被 `new URL` 当成域名；旧版实测）。汉字本身不排除：维基那种中文路径是合法的。
 */
const BARE_URL = /(?:https?|file):\/\/[^\s<>"'`  -⁯　-〿＀-￯]+/iy;
/** 「标题（地址）」独占一行（旧版 `app.js:4352-4373`，和终端 `src/render/link.rs` 同一套）。 */
const TITLE_URL_LINE = /^([ \t]*)(\S[^\n]*?)([ \t]*)([（(])[ \t]*((?:https?|file):\/\/[^\s)）]+)[ \t]*([)）])[ \t]*$/;
/** 括号里写的是本机路径的（带空格的写成 `%20`） */
const TITLE_PATH_LINE = /^([ \t]*)(\S[^\n]*?)([ \t]*)([（(])[ \t]*([^\s()（）]+)[ \t]*([)）])[ \t]*$/;

/**
 * 认得的地址规范化以后的样子；不认的是 `null`。
 * @param {string} value
 * @returns {string|null}
 */
export function validLinkUrl(value) {
  const raw = String(value ?? '').trim();
  if (!SCHEME.test(raw)) return null;
  // 解析不了的地址就是不认的地址：照字写，不算出错
  if (!URL.canParse(raw)) return null;
  const url = new URL(raw);
  return PROTOCOLS.includes(url.protocol) ? url.href : null;
}

/**
 * `file://` 地址里的本机路径：转义解开；解不开的照原样（第 4 条：点一下打开它、悬停看它）。Windows 的 `file:///C:/a.md` 去掉盘符前面那一道。
 * @param {string} href
 */
export function filePath(href) {
  const path = String(href).replace(/^file:\/\//i, '').replace(/^\/(?=[a-z]:\/)/i, '');
  try {
    return decodeURIComponent(path) || String(href);
  } catch {
    // 地址里有不成对的 `%`：解不开就照写，路径照样能看、能复制
    return path;
  }
}

/**
 * 一段行内的字 → 节点。
 * @param {string} source
 * @param {number} [depth] 第几层：嵌套的写法里每进一层加一
 * @param {boolean} [inLink] 在链接的字里：不再认裸地址、`<地址>`、「标题（地址）」，链接里不套链接
 * @returns {Inline[]}
 */
export function inline(source, depth = 0, inLink = false) {
  const text = String(source ?? '');
  if (depth > res.markdown.inline_depth) return text ? [text] : [];
  /** @type {Inline[]} */
  const out = [];
  let i = 0;
  let plain = 0;
  /** 配对的方括号，头一次用到才算 @type {Map<number, number>|null} */
  let pairs = null;
  /** 游标前面没认出来的字照写，接上认出来的节点，跳到 `next`。 */
  const emit = (node, next) => {
    if (i > plain) push(out, text.slice(plain, i));
    push(out, node);
    i = next;
    plain = next;
  };
  const deeper = (s) => inline(s, depth + 1, inLink);
  while (i < text.length) {
    const c = text[i];
    if ((i === 0 || text[i - 1] === '\n') && !inLink) {
      const hit = titleUrlLine(text, i);
      if (hit) {
        const { to, indent, gap, open, url, close } = hit;
        emit({ type: 'titled', ...to, indent, title: inline(hit.title, depth + 1, true), gap, open, url, close }, i + hit.length);
        continue;
      }
    }
    if (c === '\\' && text[i + 1] === '(') {
      const end = text.indexOf('\\)', i + 2);
      if (end > i + 1) {
        emit({ type: 'math', tex: text.slice(i + 2, end), raw: text.slice(i, end + 2) }, end + 2);
        continue;
      }
    }
    if (c === '\\' && i + 1 < text.length && ESCAPES.includes(text[i + 1])) {
      emit(text[i + 1], i + 2);
      continue;
    }
    if (c === '$') {
      const end = mathEnd(text, i);
      if (end > 0) {
        const wide = text[i + 1] === '$' ? 2 : 1;
        emit({ type: 'math', tex: text.slice(i + wide, end), raw: text.slice(i, end + wide) }, end + wide);
        continue;
      }
    }
    if (c === '\n') {
      emit({ type: 'br' }, i + 1);
      continue;
    }
    if (c === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        emit({ type: 'code', text: text.slice(i + 1, end) }, end + 1);
        continue;
      }
    }
    // 图片的地址照写，不挑协议：本机的路径（相对的、~/ 的）由扩展点换成桥的地址（build.js 的 hooks.image）
    if (c === '!' && text[i + 1] === '[') {
      const labelEnd = text.indexOf('](', i + 2);
      const dest = labelEnd >= 0 ? destAt(text, labelEnd + 2) : null;
      if (dest && dest.url) {
        emit({ type: 'image', src: dest.url, alt: text.slice(i + 2, labelEnd), ...(dest.title ? { title: dest.title } : {}) }, dest.end);
        continue;
      }
    }
    if (c === '[' && text[i + 1] === '^') {
      FOOTNOTE_REF.lastIndex = i;
      const ref = FOOTNOTE_REF.exec(text);
      if (ref) {
        emit({ type: 'fnref', id: ref[1], raw: ref[0] }, i + ref[0].length);
        continue;
      }
    }
    // 引用式链接：`[字][名字]`、`[名字][]`、`[名字]`，照这条回答的链接定义；没定义的往下照别的认（最后照字）
    if (c === '[' && !inLink && refs.size) {
      const ref = refAt(text, i);
      if (ref) {
        emit({ type: 'link', ...ref.to, kids: inline(ref.label, depth + 1, true), ...(ref.title ? { title: ref.title } : {}) }, ref.end);
        continue;
      }
    }
    if (c === '[' && !inLink) {
      pairs ??= brackets(text);
      const close = pairs.get(i) ?? -1;
      // 字里套着图的不算：图照旧画出来
      const labelEnd = text[close + 1] === '(' && text.slice(i + 1, close).trim() && !text.slice(i, close).includes('![') ? close : -1;
      const dest = labelEnd > 0 ? destAt(text, labelEnd + 2) : null;
      const to = dest ? linkTarget(dest.url, text.slice(i + 1, labelEnd)) : null;
      // `handlers[type](event.data)`：方括号紧跟着字母数字、右括号的多半是代码，一看就是文件的才算
      const code = to?.path && i > plain && /[\w)\]]/.test(text[i - 1]) && !plainlyFile(linkPath(dest?.url ?? '') ?? '');
      if (dest && to && !code) {
        emit({ type: 'link', ...to, kids: inline(text.slice(i + 1, labelEnd), depth + 1, true), ...(dest.title ? { title: dest.title } : {}) }, dest.end);
        continue;
      }
      // 拆不开、括号里又没有引号的照原来的认法：到第一个右括号为止整截是地址（`file://` 常带空格：`[本机](file:///tmp/a b.md)`）
      const urlEnd = labelEnd > i + 1 ? text.indexOf(')', labelEnd + 2) : -1;
      const raw = urlEnd > labelEnd + 2 ? text.slice(labelEnd + 2, urlEnd) : '';
      const loose = raw && !/["']/.test(raw) ? validLinkUrl(raw) : null;
      if (loose) {
        emit({ type: 'link', href: loose, kids: inline(text.slice(i + 1, labelEnd), depth + 1, true) }, urlEnd + 1);
        continue;
      }
    }
    // <br> 排在 ` 后面：行内代码里的 <br> 照字
    if (c === '<') {
      BREAK_TAG.lastIndex = i;
      const br = BREAK_TAG.exec(text);
      if (br) {
        emit({ type: 'br' }, i + br[0].length);
        continue;
      }
      OPEN_TAG.lastIndex = i;
      const open = OPEN_TAG.exec(text);
      const tag = open?.[1].toLowerCase();
      const close = tag ? closeOf(text, i + open[0].length, tag) : null;
      if (tag && open && close && close.start > i + open[0].length) {
        const attrs = safeAttrs(open[2] ?? '');
        emit({ type: 'tag', tag, ...(Object.keys(attrs).length ? { attrs } : {}), kids: deeper(text.slice(i + open[0].length, close.start)) }, close.end);
        continue;
      }
    }
    // <地址> 和裸地址排在 ` 和 [](…) 后面：行内代码和 Markdown 链接先被认走，这里看不到它们里面的字
    if (c === '<' && !inLink) {
      const end = text.indexOf('>', i + 1);
      const href = end > i + 1 ? validLinkUrl(text.slice(i + 1, end)) : null;
      if (href) {
        emit({ type: 'autolink', href, text: text.slice(i + 1, end) }, end + 1);
        continue;
      }
    }
    if ('hHfF'.includes(c) && !inLink) {
      const bare = bareUrlAt(text, i);
      if (bare) {
        emit({ type: 'autolink', href: bare.href, text: bare.raw }, i + bare.raw.length);
        continue;
      }
    }
    if (text.startsWith('~~', i)) {
      const end = text.indexOf('~~', i + 2);
      if (end > i + 2 && text.slice(i + 2, end).trim()) {
        emit({ type: 'del', kids: deeper(text.slice(i + 2, end)) }, end + 2);
        continue;
      }
    }
    // 粗斜：三个的两头，粗体里套斜体（2026-10-23：原来先认成粗、里面剩一个 * 照字）
    const both = text.startsWith('***', i) ? '***' : text.startsWith('___', i) ? '___' : null;
    if (both && !(both === '___' && isWordChar(text[i - 1]))) {
      const end = both === '___' ? underscoreCloser(text, i + 3, '___') : text.indexOf('***', i + 3);
      if (end > i + 3 && text.slice(i + 3, end).trim()) {
        emit({ type: 'strong', kids: [{ type: 'em', kids: deeper(text.slice(i + 3, end)) }] }, end + 3);
        continue;
      }
    }
    const strong = text.startsWith('**', i) ? '**' : text.startsWith('__', i) ? '__' : null;
    if (strong && !(strong === '__' && isWordChar(text[i - 1]))) {
      const end = strong === '__' ? underscoreCloser(text, i + 2, '__') : text.indexOf('**', i + 2);
      if (end > i + 2 && text.slice(i + 2, end).trim()) {
        emit({ type: 'strong', kids: deeper(text.slice(i + 2, end)) }, end + 2);
        continue;
      }
    }
    if (c === '*' || (c === '_' && !isWordChar(text[i - 1]))) {
      const end = c === '_' ? underscoreCloser(text, i + 1, '_') : text.indexOf('*', i + 1);
      if (end > i + 1 && text.slice(i + 1, end).trim()) {
        emit({ type: 'em', kids: deeper(text.slice(i + 1, end)) }, end + 1);
        continue;
      }
    }
    i += 1;
  }
  if (text.length > plain) push(out, text.slice(plain));
  return out;
}

/**
 * 每个 `[` 配对的 `]` 在哪，反斜杠转义的、行内代码里的不算：`arr[0] 见 [说明](地址)` 的字只有「说明」。
 * @param {string} text
 */
function brackets(text) {
  /** @type {Map<number, number>} */
  const pairs = new Map();
  /** @type {number[]} */
  const open = [];
  for (let k = 0; k < text.length; k += 1) {
    if (text[k] === '\\') k += 1;
    else if (text[k] === '`') k = Math.max(k, text.indexOf('`', k + 1));
    else if (text[k] === '[') open.push(k);
    else if (text[k] === ']' && open.length) pairs.set(/** @type {number} */ (open.pop()), k);
  }
  return pairs;
}

/**
 * `[字](` 后面那一截（从 `from` 起）：地址（可以 `<>` 括起来；不括的到空白或右括号为止，成对的括号算在地址里）、可有可无的标题
 * （`"…"`、`'…'`、`(…)`），再是右括号。`{url, title, end}`，`end` 是右括号后面那一个字；拆不开的是 `null`（照字）。
 * @param {string} text @param {number} from
 */
function destAt(text, from) {
  let k = from;
  const skip = () => { while (text[k] === ' ' || text[k] === '\t') k += 1; };
  skip();
  let url = '';
  if (text[k] === '<') {
    const close = text.indexOf('>', k + 1);
    if (close < 0 || /[\n<]/.test(text.slice(k + 1, close))) return null;
    url = text.slice(k + 1, close);
    k = close + 1;
  } else {
    let depth = 0;
    const start = k;
    for (; k < text.length && !/\s/.test(text[k]); k += 1) {
      if (text[k] === '(') depth += 1;
      else if (text[k] === ')') {
        if (depth === 0) break;
        depth -= 1;
      }
    }
    url = text.slice(start, k);
  }
  const gap = k;
  skip();
  /** @type {string|null} */
  let title = null;
  const quote = /** @type {Record<string, string>} */ ({ '"': '"', "'": "'", '(': ')' })[text[k]];
  if (quote && k > gap) {
    const close = text.indexOf(quote, k + 1);
    if (close < 0) return null;
    title = text.slice(k + 1, close);
    k = close + 1;
    skip();
  }
  return text[k] === ')' && url ? { url, title, end: k + 1 } : null;
}

/**
 * 从 `i`（一个 `[`）起的引用式链接：`{label, to, title, end}`，`end` 是后面那一个字的位置；不是的（后面跟着 `(` 的是普通链接）、
 * 没定义的是 `null`。
 * @param {string} text @param {number} i
 */
function refAt(text, i) {
  const close = text.indexOf(']', i + 1);
  if (close <= i + 1 || text.slice(i + 1, close).includes('[')) return null;
  const label = text.slice(i + 1, close);
  if (text[close + 1] === '(') return null;
  if (text[close + 1] === '[') {
    const close2 = text.indexOf(']', close + 2);
    if (close2 < 0) return null;
    const def = refs.get(refKey(close2 === close + 2 ? label : text.slice(close + 2, close2)));
    return def ? found(label, def, close2 + 1) : null;
  }
  const def = refs.get(refKey(label));
  return def ? found(label, def, close + 1) : null;
}

/** @param {string} label @param {Target & {title: string|null}} def @param {number} end */
function found(label, { title, ...to }, end) {
  return { label, to, title, end };
}

/**
 * 从 `from` 起配对的 `</tag>`：同名的套着的按层数配对（`<span>a<span>b</span></span>`）。没有的是 `null`。
 * @param {string} text @param {number} from @param {string} tag
 * @returns {{start: number, end: number}|null}
 */
export function closeOf(text, from, tag) {
  const re = new RegExp(`<(/?)${tag}(?=[\\s>])[^<>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  for (let m; (m = re.exec(text));) {
    if (!m[1]) depth += 1;
    else if (--depth === 0) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/** 接上一个节点：字和前面的字并成一段。 */
function push(out, node) {
  const last = out.length - 1;
  if (typeof node === 'string' && typeof out[last] === 'string') out[last] += node;
  else out.push(node);
}

/**
 * `$` 开头的公式在哪收尾（右边那个 `$` 的位置），不是公式的是 -1。
 * `$$…$$` 找下一个 `$$`；`$…$` 里面不空、不跨行、两头不是空白，右边的 `$` 后面不跟数字（`$5 到 $10` 是价钱）。
 */
function mathEnd(text, i) {
  if (text[i + 1] === '$') return text.indexOf('$$', i + 2);
  const end = text.indexOf('$', i + 1);
  if (end <= i + 1) return -1;
  const inner = text.slice(i + 1, end);
  const ok = !inner.includes('\n') && !/^\s|\s$/.test(inner) && !/\d/.test(text[end + 1] ?? '');
  return ok ? end : -1;
}

/**
 * 从 `i` 起的一个裸地址：`{raw, href}`，不是的是 `null`。前一个字是字母数字的不认（`xhttps://` 这种粘着的）。
 */
function bareUrlAt(text, i) {
  if (i > 0 && /[A-Za-z0-9]/.test(text[i - 1])) return null;
  BARE_URL.lastIndex = i;
  const matched = BARE_URL.exec(text);
  if (!matched) return null;
  const raw = trimUrlTail(matched[0]);
  const href = raw ? validLinkUrl(raw) : null;
  return href ? { raw, href } : null;
}

/** 句尾的标点吐回去（「见 https://a.com。」的句号不是地址的）；右括号只在成对时留下：维基的地址本身就带括号。 */
function trimUrlTail(raw) {
  const { url_tail: tail, url_pairs: pairs } = res.markdown;
  let value = raw;
  while (value) {
    const last = value.at(-1);
    if (Object.hasOwn(pairs, last)) {
      const opens = value.split(pairs[last]).length - 1;
      const closes = value.split(last).length - 1;
      if (closes <= opens) break;
    } else if (!tail.includes(last)) break;
    value = value.slice(0, -1);
  }
  return value;
}

/**
 * 从 `i` 起的这一行是不是「标题（地址）」：是的话给出各段和整行多长。
 * 标题里再有地址的不算；结尾是 `]` 的是 `[字](地址)`，不拦。标题得是一句名字、不是一段话：
 * 有中文的句末标点、英文的句界（句点问号叹号、空格、大写或汉字）、太长的，只让地址成链（旧版 09-11 手机上实测，
 * 一整段正文被包成了一个链接）。括号里写本机路径的认得更严：一看就是一个文件，标题里没有别的路径，不是 `load(src/a.rs)` 这样的调用；还在收的
 * 最后一行不算（后面也许还有字，链接会变回去）。
 */
function titleUrlLine(text, i) {
  const lineEnd = text.indexOf('\n', i);
  const line = lineEnd < 0 ? text.slice(i) : text.slice(i, lineEnd);
  const matched = TITLE_URL_LINE.exec(line) ?? (links.local && /[)）]$/.test(line.trimEnd()) ? TITLE_PATH_LINE.exec(line) : null);
  if (!matched) return null;
  const [, indent, title, gap, open, url, close] = matched;
  if (title.includes('://') || title.includes('](') || title.endsWith(']')) return null;
  if ([...title].length > res.markdown.title_max_chars || /[。！？；]/.test(title) || /[.!?]\s+[A-Z一-鿿]/.test(title)) return null;
  const to = linkTarget(url);
  if (!to) return null;
  if (to.path) {
    if (!plainlyFile(linkPath(url) ?? '') || title.split(/\s+/).some((w) => looksLikePath(lineless(w)))) return null;
    if (open === '(' && !gap && /[\w)]$/.test(title)) return null;
    if (links.tail != null && lineEnd < 0 && links.tail.endsWith(line)) return null;
  }
  return { length: line.length, indent, title, gap, open, url, close, to };
}

/** 字母、数字、下划线是词内的字：下划线的粗斜两头都不能挨着它们（CommonMark 的词内规矩）。 */
function isWordChar(ch) {
  return Boolean(ch) && /[\p{L}\p{N}_]/u.test(ch);
}

/** 下划线的收尾：后面紧跟着词内的字的不算，接着往后找。 */
function underscoreCloser(text, from, marker) {
  let end = text.indexOf(marker, from);
  while (end !== -1) {
    if (!isWordChar(text[end + marker.length])) return end;
    end = text.indexOf(marker, end + 1);
  }
  return -1;
}
