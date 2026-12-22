// @ts-check
//! 软件包列出的场所会话（核心 VL-1，蓝图 `web.md`「左栏」第 2c 条）：平台接入的包在清单里声明了 `[connection] sessions`，它平台上的场所会话
//! 也列进会话表，那一项带 `listed_by: "<包编号>"`。左栏一个包一组，组名照 `package.list` 的 `connection.sessions`（核心照连接的语言挑好的）。
//! 主人本人的那个（清单还声明了 `[connection] owner`、没关进沙盒，那一项带 `operable: true`）照普通会话操作；别的只能看。
//! 打开页面、删了正在看的切到哪个都不挑它们。纯的。

/** 会话表这一项是不是软件包列出的场所会话：交回包编号，本机会话是 `null`。 @param {any} it */
export const listedBy = (it) => (typeof it?.listed_by === 'string' && it.listed_by ? it.listed_by : null);

/** 列出来的、只能看的（没写 `operable: true` 的）：输入框收起、菜单只有复制编号、不拖、多选不勾。 @param {any} it */
export const lockedListed = (it) => !!listedBy(it) && it.operable !== true;

/**
 * 锁着的存档：带 `archived: true`、而且是列出来的场所会话。本机的存档不锁（2026-12-22 主人：迁移过来的会话直接能接着聊、不用按钮），
 * 人一发话核心先把它转成普通会话（核心 ARC-2），会话表那一项随后不再带 `archived`；通讯平台的存档转不了，核心照旧回 `archived`。
 * @param {any} it
 */
export const lockedArchive = (it) => it?.archived === true && !!listedBy(it);

/**
 * 只留本机的会话（打开页面进哪个、删了正在看的切到哪个照它挑）。
 * @template T @param {T[]} rows @returns {T[]}
 */
export const ownRows = (rows) => rows.filter((it) => !listedBy(it));

/**
 * 包编号 → 场所会话的组名（`package.list` 那一项的 `connection.sessions`，只留写了的）。
 * @param {any[]} listed `package.list` 的 `packages` @returns {Record<string, string>}
 */
export function groupsOf(listed) {
  const out = /** @type {Record<string, string>} */ ({});
  for (const p of Array.isArray(listed) ? listed : []) {
    const name = p?.connection?.sessions;
    if (typeof p?.package === 'string' && typeof name === 'string' && name.trim()) out[p.package] = name.trim();
  }
  return out;
}

/**
 * 把左栏「会话」那一栏的会话分开：本机的照旧（`rest`），列出来的一个包一组（`groups`，照包编号排；组里照传进来的先后）。
 * 组名照 `names`，没有的写包编号。
 * @template T @param {T[]} rows @param {Record<string, string>} names
 * @returns {{rest: T[], groups: {package: string, name: string, rows: T[]}[]}}
 */
export function splitListed(rows, names) {
  const rest = /** @type {T[]} */ ([]);
  const by = /** @type {Map<string, T[]>} */ (new Map());
  for (const it of rows) {
    const pkg = listedBy(it);
    if (!pkg) rest.push(it);
    else by.set(pkg, [...(by.get(pkg) ?? []), it]);
  }
  const groups = [...by.keys()].sort().map((pkg) => ({ package: pkg, name: names[pkg] ?? pkg, rows: by.get(pkg) ?? [] }));
  return { rest, groups };
}
