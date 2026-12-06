// @ts-check
//! 「下载软件」页算的那几样（蓝图 `web.md`「设置页」第 12a 条）：筛选、个数、一张卡片的按钮是哪一种、带了什么写成一行。不碰页面，测试直接调。

/** 第一排筛选（照这个先后） */
export const STATUS_FILTERS = /** @type {const} */ (['all', 'installed', 'upgradable', 'official', 'community']);
/** 接在第一排后面的几种常用种类（2026-10-30 项目主人：MCP、脚本、技能当快速筛选，先后照他写的）：就是按种类筛的那几种，和第一排叠着用 */
export const QUICK_KINDS = /** @type {const} */ (['mcp', 'scripts', 'skills']);
/**
 * 按种类筛（2026-10-21 项目主人：筛选图标，照包的种类筛；以后加了种类不用改网页）：一个包的种类是它清单里的种类（`kind`，核心 G-11：
 * 主题、通讯平台、语言、插件……）加上它带了的几样（`provides` 里有名字的那几格，核心 G-10：技能、脚本、MCP……）。都照核心给的编号，
 * 这里只定先后：认得的照这张表排在前面，别的照编号排在后面。
 */
export const KIND_FILTERS = /** @type {const} */ (['theme', 'connection', 'language', 'extension', 'ui', 'mascot', 'builtin',
  'skills', 'scripts', 'mcp', 'knowledge', 'command', 'slash', 'personas', 'presets', 'features', 'content']);
/** 卡片的图标：照它带的头一种 */
const FACES = { theme: 'palette', connection: 'plug', language: 'languages', extension: 'package', mascot: 'smile', personas: 'user-round', presets: 'toggle-right', knowledge: 'library', skills: 'sparkles', scripts: 'square-terminal', mcp: 'plug', command: 'square-terminal', slash: 'square-terminal', content: 'file-text', features: 'package' };

/** 清单的种类换成筛选的那一种：核心的 `process`、`worker` 对人都是插件（核心 G-11 给的是清单 `kind` 的原样） */
const KIND_ALIAS = /** @type {Record<string, string>} */ ({ process: 'extension', worker: 'extension' });
/** 不单列的种类：`bundle` 只是装技能、脚本、MCP 的壳，照它带的那几样筛 */
const KIND_HIDDEN = new Set(['bundle']);

/** 它是哪几种：清单的种类，加上带了的几样（有名字的才算） @param {any} p @returns {string[]} */
export const kindsOf = (p) => {
  const raw = typeof p?.kind === 'string' && p.kind ? KIND_ALIAS[p.kind] ?? p.kind : null;
  const own = raw && !KIND_HIDDEN.has(raw) ? [raw] : [];
  const carried = Object.entries(p?.provides ?? {}).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v)).map(([k]) => k);
  return [...new Set([...own, ...carried])];
};

/** 种类的先后：认得的照表，别的照编号排在后面 @param {string} a @param {string} b */
const byKind = (a, b) => {
  const i = KIND_FILTERS.indexOf(/** @type {any} */ (a));
  const j = KIND_FILTERS.indexOf(/** @type {any} */ (b));
  return (i < 0 ? 999 : i) - (j < 0 ? 999 : j) || a.localeCompare(b);
};

/** 卡片的图标 @param {any} p */
export const faceOf = (p) => FACES[/** @type {keyof typeof FACES} */ (kindsOf(p).sort(byKind).find((k) => k in FACES) ?? 'features')];

/** 装着的版本和软件源的不一样（照 `package.upgrades` 的 `upgrades`） @param {any} p @param {Set<string>} upgradable */
const canUpgrade = (p, upgradable) => upgradable.has(p.package);

/**
 * 一种筛选对不对得上这一项。
 * @param {any} p @param {string} f @param {Set<string>} upgradable
 */
export function matches(p, f, upgradable) {
  switch (f) {
    case 'all': return true;
    case 'installed': return p.installed != null;
    case 'upgradable': return canUpgrade(p, upgradable);
    case 'official': return !!p.official;
    case 'community': return !p.official;
    default: return kindsOf(p).includes(/** @type {any} */ (f));
  }
}

/**
 * 搜：照名字、说明、编号，几个词都得出现，不分大小写（同核心的 `package.search`，这里在拿到的那一份里边打边筛）。
 * @param {any} p @param {string} query
 */
export function found(p, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = [p.package, p.name, p.summary].filter((x) => typeof x === 'string').join('\n').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * 筛出来的那几项和每一种筛选的个数（第二排只交有的）。`searched` 是 `all` 已经是核心照搜索词搜出来的（不再照字筛）。
 * @param {any[]} all @param {{query: string, filter: string, kind: string|null}} view @param {Set<string>} upgradable @param {boolean} [searched]
 */
export function shownOf(all, view, upgradable, searched = false) {
  // 核心照搜索词搜出来的（`searched`）不再照当前语言的字筛一遍：核心各种语言、来源仓库都认（2026-12-02 主人：搜 voice 搜不到「朗读」）
  const hit = searched ? all : all.filter((p) => found(p, view.query));
  const list = hit.filter((p) => matches(p, view.filter, upgradable) && (!view.kind || matches(p, view.kind, upgradable)));
  /** @type {Record<string, number>} */
  const counts = {};
  const kinds = [...new Set(all.flatMap(kindsOf))].sort(byKind);
  for (const f of new Set([...STATUS_FILTERS, ...QUICK_KINDS, ...kinds])) counts[f] = hit.filter((p) => matches(p, f, upgradable)).length;
  return { list, counts, kinds };
}

/**
 * 卡片最下面那几个小标签（接入方式的另算）：「官方」或「社区」，被拉黑的换成「被拉黑」；不支持本机系统的（核心 PL-2：`packages.other_systems`
 * 开着时软件源也列这种包，那一行带 `unsupported: true`）再接一个「不支持当前系统」。列不列由核心定，这里不滤。
 * @param {any} p `package.search` 的一项
 * @returns {string[]} `market.<键>` 的键
 */
export function marksOf(p) {
  const first = p.blocked ? 'blocked' : p.official ? 'official' : 'community';
  return p.unsupported === true ? [first, 'unsupported'] : [first];
}

/**
 * 卡片右下角那个按钮是哪一种：被拉黑的不画（`blocked`）、在装的（`busy`）、排着队的（`queued`，下载队列里等着的）、能升级的、装着的、没装的。
 * @param {any} p @param {Set<string>} upgradable @param {string|null} busy 在装、在升的那一个
 * @param {Set<string>} [queued] 排着队的
 * @returns {'blocked'|'busy'|'queued'|'upgrade'|'installed'|'install'}
 */
export function actionOf(p, upgradable, busy, queued = new Set()) {
  if (p.blocked) return 'blocked';
  if (busy === p.package) return 'busy';
  if (queued.has(p.package)) return 'queued';
  if (canUpgrade(p, upgradable)) return 'upgrade';
  if (p.installed != null) return 'installed';
  return 'install';
}

/** 带程序的种类（核心 U23下上：自己那一层只收不带程序的包） */
const PROGRAM_KINDS = new Set(['process', 'worker', 'ui', 'builtin']);

/**
 * 带不带程序（蓝图第 12a 条第 8 款）：种类是插件、界面、内置，或者带了子命令、MCP 服务的；平时只装得进自己那一层的人装不了它。
 * @param {any} p `package.search` 的一项
 */
export function hasProgram(p) {
  const has = (/** @type {string} */ k) => { const v = p?.provides?.[k]; return Array.isArray(v) ? v.length > 0 : !!v; };
  return PROGRAM_KINDS.has(p?.kind) || has('command') || has('mcp');
}

/**
 * 卡片上点「安装」要不要先开详情给人看：要权限的、要一起装依赖的先看（`package.install {source, preview: true}` 的回应）。
 * @param {any} preview
 */
export const needsLook = (preview) => (Array.isArray(preview?.capabilities) && preview.capabilities.length > 0) || (Array.isArray(preview?.with) && preview.with.length > 0);

/**
 * 「包含」一行：一种一段，「技能 weather、forecast」，段之间用 `；`（种类的名字照 `names`）。
 * @param {any} provides @param {Record<string, string>} names @param {string} sep
 */
export function providesLine(provides, names, sep = '、') {
  return Object.keys(provides ?? {}).sort(byKind).map((k) => {
    const v = provides?.[k];
    const items = Array.isArray(v) ? v : v ? [String(v)] : [];
    return items.length ? `${names[k] ?? k} ${items.join(sep)}` : null;
  }).filter(Boolean).join('；');
}

/**
 * 「提供」一行（核心 PV-1 的 `tools`，W-1084）：一个工具一项 `{title, name}`，`title` 照界面语言挑（`local`），没写的是 `null`；
 * 不是数组、没有 `name` 的不算。
 * @param {any} tools @param {(value: any) => string} local @returns {{title: string|null, name: string}[]}
 */
export function toolRows(tools, local) {
  return (Array.isArray(tools) ? tools : []).filter((x) => typeof x?.name === 'string' && x.name).map((x) => {
    const title = x.title && typeof x.title === 'object' ? local(x.title) : null;
    return { title: typeof title === 'string' && title.trim() ? title : null, name: x.name };
  });
}

/**
 * 「所需权限」一行的一项一项（`package.install {source, preview: true}` 的 `capabilities`）：核心 IN-3 起一项是 `{id, name, summary}`，
 * 写 `name`（照连接的语言的人话），悬停看 `summary`；旧核心给编号的字、`{name: 编号}` 的写编号。认不出的不写。
 * @param {any} capabilities @returns {{name: string, summary: string|null}[]}
 */
export function capabilityRows(capabilities) {
  return (Array.isArray(capabilities) ? capabilities : []).map((c) => {
    if (typeof c === 'string') return c ? { name: c, summary: null, held: false } : null;
    const name = typeof c?.name === 'string' && c.name ? c.name : typeof c?.id === 'string' && c.id ? c.id : null;
    return name ? { name, summary: typeof c?.summary === 'string' && c.summary ? c.summary : null, held: c?.held === true } : null;
  }).filter((x) => x !== null);
}

/**
 * 新版要、还没批过的能力（全部升级的确认里只列这些：批过的不用再问，2026-11-30 主人：「（已批）很让人难绷」）。
 * @param {any} capabilities
 */
export function newCapabilities(capabilities) {
  return capabilityRows(capabilities).filter((c) => !c.held);
}

/** 核心 PK-3 上以后才有的「从哪来」（`official`、`community` 旧核心也会出：那时 `source` 是源的名字，官方源就叫 `official`）。 */
const NEW_SOURCES = new Set(['file', 'shipped', 'distro']);

/**
 * 预览是不是核心 PK-3 上以后的（认 `approve`）：从软件源装的有 `feed`，别的 `source` 是 `file`、`shipped`、`distro`；升级的看 `upgrades`
 * 里的。旧核心不认 `approve`，带了会拒，只在新核心上带（W-1109）。 @param {any} preview
 */
export function takesApprove(preview) {
  const one = (/** @type {any} */ x) => typeof x?.feed === 'string' || NEW_SOURCES.has(x?.source);
  return one(preview) || (Array.isArray(preview?.upgrades) && preview.upgrades.some(one));
}

/**
 * 装、升的时候一起批的能力（核心 PK-3 上的 `approve: {"<编号>": [能力…]}`）：照预览拼，装的是要装的那个（`id`）加上 `with` 里的，
 * 升的是 `upgrades` 加上 `with` 里的；没要能力的不写。一项都没有、或者是旧核心的预览，交 `null`（不带这一格）（W-1109）。
 * @param {any} preview `package.install` / `package.upgrade` 带 `preview: true` 的回应 @param {string|null} [id] 装的那个包
 */
export function approveOf(preview, id = null) {
  if (!preview || !takesApprove(preview)) return null;
  const ids = (/** @type {any} */ caps) => (Array.isArray(caps) ? caps.map((c) => (typeof c === 'string' ? c : c?.id)).filter((x) => typeof x === 'string' && x) : []);
  /** @type {Record<string, string[]>} */
  const out = {};
  const add = (/** @type {any} */ pkg, /** @type {any} */ caps) => {
    const got = ids(caps);
    if (typeof pkg === 'string' && pkg && got.length) out[pkg] = [...new Set([...(out[pkg] ?? []), ...got])];
  };
  if (id) add(id, preview.capabilities);
  for (const u of Array.isArray(preview.upgrades) ? preview.upgrades : []) add(u?.package, u?.capabilities);
  for (const w of Array.isArray(preview.with) ? preview.with : []) add(w?.package, w?.capabilities);
  return Object.keys(out).length ? out : null;
}

/** 下载进度：百分数（没有总数的是 `null`） @param {{done?: number, total?: number}|null} p */
export const percentOf = (p) => (p && typeof p.total === 'number' && p.total > 0 ? Math.min(100, Math.round(((p.done ?? 0) / p.total) * 100)) : null);

/** 排序（核心设计 54）：默认照索引的先后（编号），别的照 `package.search` 每一项的一格从大到小 */
export const SORTS = /** @type {const} */ (['default', 'latest', 'downloads', 'trending']);

/** 每一种排序照哪一格 */
const SORT_FIELD = { latest: 'published', downloads: 'downloads', trending: 'downloads_week' };

/** 一项某一格的数（`published` 是时刻，照毫秒）；没有的、读不成的是 `null` @param {any} p @param {string} field */
function sortValue(p, field) {
  const v = p?.[field];
  if (field === 'published') {
    const at = typeof v === 'string' ? Date.parse(v) : NaN;
    return Number.isFinite(at) ? at : null;
  }
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * 照排序排一份（不动原来的）：默认照编号；别的从大到小，没有那一格的排最后、再照编号。
 * @param {any[]} list @param {string} sort @returns {any[]}
 */
export function sortedBy(list, sort) {
  const byId = (/** @type {any} */ a, /** @type {any} */ b) => String(a.package).localeCompare(String(b.package));
  const field = /** @type {Record<string, string>} */ (SORT_FIELD)[sort];
  if (!field) return [...list].sort(byId);
  return [...list].sort((a, b) => {
    const x = sortValue(a, field);
    const y = sortValue(b, field);
    if (x === null && y === null) return byId(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x || byId(a, b);
  });
}

/** 哪几种排序排得了：一个包都没有那一格的（旧索引、自建的软件源）排不了 @param {any[]} all @returns {Record<string, boolean>} */
export function sortsAvailable(all) {
  /** @type {Record<string, boolean>} */
  const out = { default: true };
  for (const [sort, field] of Object.entries(SORT_FIELD)) out[sort] = all.some((p) => sortValue(p, field) !== null);
  return out;
}

/**
 * 接入方式的标签（2026-11-12 项目主人：包编号不再带接入方式，改成列表、搜索结果上的标签）：照核心已有的几格认，不加清单字段。
 * 软件源搜索的一行看 `kind`、`provides`；装着的一项（`package.list`）看 `kind`、`connection`、`mcp`、`command`。照这个先后，最多三个。
 */
export const ACCESS_TAGS = /** @type {const} */ (['connection', 'program', 'mcp', 'skills', 'scripts', 'theme', 'mascot', 'ui', 'personas']);
/** 最多画几个 */
export const ACCESS_MAX = 3;

/** 一个包的接入方式标签，照 `ACCESS_TAGS` 的先后，最多 `ACCESS_MAX` 个；认不出的没有。 @param {any} p @returns {string[]} */
export function accessTags(p) {
  const carried = (/** @type {string} */ k) => { const v = p?.provides?.[k]; return Array.isArray(v) ? v.length > 0 : !!v; };
  const kind = typeof p?.kind === 'string' ? p.kind : '';
  const has = {
    connection: !!p?.connection || kind === 'connection',
    program: kind === 'process' || kind === 'worker' || !!p?.command || carried('command'),
    mcp: (Array.isArray(p?.mcp) && p.mcp.length > 0) || carried('mcp'),
    skills: carried('skills'),
    scripts: carried('scripts'),
    theme: kind === 'theme',
    mascot: kind === 'mascot',
    ui: kind === 'ui',
    personas: carried('personas'),
  };
  return ACCESS_TAGS.filter((k) => has[k]).slice(0, ACCESS_MAX);
}

/**
 * 装包被拒成 `package_conflict` 时，核心交回的 `data.conflicts` 读成一条一条：哪一样（`kind`）、什么名字、谁占着——一个装着的包
 * （`package`）、人格和预设的一层（`layer`：`home`、`system`、`shipped`），或者核心自带的（`core`）。读不懂的一条不要。
 * （2026-11-30 主人：装旧编号的「终端界面」只说「名称已被占用，无法安装。」，看不出是什么撞了）
 * @param {any} conflicts
 * @returns {Array<{kind: string, name: string, package?: string, layer?: string, core?: true}>}
 */
export function conflictsOf(conflicts) {
  return (Array.isArray(conflicts) ? conflicts : []).flatMap((c) => {
    if (!c || typeof c.kind !== 'string' || typeof c.name !== 'string') return [];
    const one = { kind: c.kind, name: c.name };
    if (c.core === true) return [{ ...one, core: /** @type {true} */ (true) }];
    if (typeof c.layer === 'string' && c.layer) return [{ ...one, layer: c.layer }];
    if (typeof c.package === 'string' && c.package) return [{ ...one, package: c.package }];
    return [];
  });
}

/**
 * 全部升级要排进下载队列的几件：预览里列的每个软件一件，照预览的先后；同一个编号只排一次，已经在队里（`busy`）的不排。
 * @param {any} preview `package.upgrade {preview: true}` 的回应 @param {(id: string) => boolean} busy
 * @returns {string[]}
 */
export function upgradeIds(preview, busy) {
  /** @type {string[]} */
  const out = [];
  for (const u of Array.isArray(preview?.upgrades) ? preview.upgrades : []) {
    const id = u?.package;
    if (typeof id === 'string' && id && !busy(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * 一个软件依赖的几个（`package.search` 一项的 `depends`，照索引的原样：编号，或者带版本下限的 `编号>=版本`）：拆成编号和下限，写错的不要。
 * @param {any} p @returns {{id: string, min: string|null}[]}
 */
export function dependsOf(p) {
  /** @type {{id: string, min: string|null}[]} */
  const out = [];
  for (const d of Array.isArray(p?.depends) ? p.depends : []) {
    const m = typeof d === 'string' ? /^\s*([^\s>=]+)\s*(?:>=\s*(\S+))?\s*$/.exec(d) : null;
    if (m && !out.some((x) => x.id === m[1])) out.push({ id: m[1], min: m[2] ?? null });
  }
  return out;
}

/**
 * 软件源里依赖它的（反查 `depends`）：照列表的先后交回编号。装没装都算，看得出装了它是给谁用的、卸了谁会用不了。
 * @param {any[]} list `package.search` 的 `packages` @param {string} id @returns {string[]}
 */
export function requiredByOf(list, id) {
  return (Array.isArray(list) ? list : []).filter((p) => p?.package !== id && dependsOf(p).some((d) => d.id === id)).map((p) => p.package);
}

/**
 * 两个版本号谁小：照数字一段段比（`0.1.10` 比 `0.1.9` 大），后面带字的（`-rc.1`）只比前面的数字。`a` 比 `b` 小交回 true。
 * @param {string} a @param {string} b
 */
export function versionBelow(a, b) {
  const parts = (/** @type {string} */ v) => String(v).split(/[^0-9]+/).filter(Boolean).map(Number);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}

/**
 * 一个依赖在这台机器上怎样（2026-12-04 主人选的：详情里每个依赖标上本机的情况）。照软件源列表里那一项的 `installed`（装着的版本，没装是 `null`）：
 * 这个软件还没装时，没装的依赖 `install`（会一起装）、装了但版本不够的 `upgrade`（会一起升，`to` 是软件源里的版本）；这个软件已经装着时，
 * 那两种是 `missing`、`old`（装了却缺，软件包页写「缺少依赖」的那种）；够的都是 `ok`。
 * @param {{id: string, min: string|null}} dep @param {any[]} list `package.search` 的 `packages` @param {boolean} mine 这个软件自己装着
 * @returns {{state: 'ok'|'install'|'upgrade'|'missing'|'old', have?: string, to?: string}}
 */
export function dependState(dep, list, mine) {
  const q = (Array.isArray(list) ? list : []).find((p) => p?.package === dep.id);
  const have = typeof q?.installed === 'string' ? q.installed : null;
  if (have == null) return { state: mine ? 'missing' : 'install' };
  if (dep.min && have && versionBelow(have, dep.min)) return mine ? { state: 'old', have } : { state: 'upgrade', have, to: q?.version ?? dep.min };
  return { state: 'ok' };
}

/**
 * 下载软件页的详情要不要出「打开设置」：这个软件在「软件包」页能点开（装着，`package.list` 里有、带状态；2026-12-07 主人）。
 * 照设置框读到的软件包列表认，不照软件源那一行的 `installed`：刚装完时两份都重读过，没读到列表的不出，免得点进去写「没有这个软件包」。
 * @param {any[]|null|undefined} packages 设置框的 `packages` @param {string} id
 */
export function hasInfoPage(packages, id) {
  return (Array.isArray(packages) ? packages : []).some((p) => p?.package === id && !!p.status);
}
