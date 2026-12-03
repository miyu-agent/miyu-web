// @ts-check
//! 段尾链接的小标签（蓝图 `web.md`「链接卡片」第 6 条，2026-12-03 项目主人定）：一段话末尾的链接画成「网站图标 + 短名字」的小标签。
//! 这里定哪几个链接算段尾、标签上写什么；画在 `ui/linkchips.js`。纯函数。

/** GitHub 上不是用户、组织名的第一截（站点自己的页面）：这些地址不当仓库写。 */
const GITHUB_PAGES = new Set(['about', 'collections', 'enterprise', 'explore', 'features', 'login', 'marketplace', 'new',
  'notifications', 'orgs', 'organizations', 'pricing', 'pulls', 'issues', 'search', 'settings', 'sponsors', 'topics', 'trending']);

/**
 * 一段里的一个子节点，照小标签要的几样描述：字（`text`，只有空白的算空）、换行（`br`）、链接（`a`，带地址）、别的（加粗、代码……）。
 * @typedef {{kind: 'text'|'br'|'a'|'other', text?: string, href?: string}} Bit
 */

/**
 * 段尾的链接：从后往前，链接和空白、换行都算，碰到别的停。前面没有别的字的不算（整段只有链接的是链接卡片，或者就是一串链接），
 * `alone` 的（表格的格子：放不下卡片，「来源」一列常常整格只有链接）也算。只认 `http(s)` 的。交回这几个链接在 `bits` 里的位置，
 * 从前往后。
 * @param {Bit[]} bits
 * @param {{alone?: boolean}} [opts]
 * @returns {number[]}
 */
export function trailingLinks(bits, { alone = false } = {}) {
  const found = [];
  let i = bits.length - 1;
  for (; i >= 0; i -= 1) {
    const bit = bits[i];
    if (bit.kind === 'br' || (bit.kind === 'text' && !bit.text?.trim())) continue;
    if (bit.kind === 'a' && /^https?:\/\//i.test(bit.href ?? '')) {
      found.unshift(i);
      continue;
    }
    break;
  }
  const before = bits.slice(0, i + 1).some((b) => b.kind === 'other' || b.kind === 'a' || (b.kind === 'text' && b.text?.trim()));
  return before || alone ? found : [];
}

/**
 * 主机名，去掉 `www.`；写坏了的地址是空的。
 * @param {string} href
 */
export function hostOf(href) {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * GitHub 的仓库（`owner/repo`）、issue 和 PR（`owner/repo#123`）；别的地址是 `null`。
 * @param {string} href
 */
export function githubName(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null;
  const [owner, repo, kind, number] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo || GITHUB_PAGES.has(owner.toLowerCase())) return null;
  const name = `${owner}/${repo.replace(/\.git$/, '')}`;
  return (kind === 'issues' || kind === 'pull') && /^\d+$/.test(number ?? '') ? `${name}#${number}` : name;
}

/**
 * 标签上写什么：GitHub 写仓库名；别的写网页的标题（太长的由样式省略）；标题还没取回、取不到的写网站名，再没有写主机名。
 * @param {string} href
 * @param {{title?: string|null, site?: string|null}|null|undefined} preview 核心 `link.preview` 的 `card`
 */
export function chipLabel(href, preview) {
  const pick = (/** @type {unknown} */ s) => (typeof s === 'string' && s.trim() ? s.trim() : null);
  return githubName(href) ?? pick(preview?.title) ?? pick(preview?.site) ?? (hostOf(href) || href);
}

/**
 * 没有图标时画的那个字：网站名、主机名的第一个字，大写。
 * @param {string} href
 * @param {{site?: string|null}|null|undefined} preview
 */
export function chipLetter(href, preview) {
  const from = (typeof preview?.site === 'string' && preview.site.trim()) || hostOf(href) || '?';
  return from.trim().charAt(0).toUpperCase();
}
