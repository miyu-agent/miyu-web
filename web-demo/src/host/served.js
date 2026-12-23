// @ts-check
//! 浏览器的第二份宿主：页面由网页软件 `miyu-web` 给（`miyu web` 打开的；蓝图 `web/architecture.md`「浏览器的第二份宿主」、`web.md`「连核心」
//! 第 1 条下面几款、`web-module.md` 第一条）。和走桥的那一份只差连法：
//! - 线是 `/ws`，身份在握手里（核心 SU-1：只有主人一个人，2026-10-28 项目主人定）：地址带 `#setup=<一次性码>` 的读下来、从地址栏抹掉，握手带
//!   `code`；带 `#ticket=<票>` 的（`miyu web --print` 印出来的、im 网页的「打开主网页」开的；W-1089 起 `miyu web` 交给浏览器的不带票）先用记着的设备令牌、作废了再用票；都没有的用这台浏览器记着的设备令牌
//!   （`login`）；再没有的、页面开在本机地址上的先 `POST /ticket` 问网页软件要一张交接票（`localTicket`，W-1089，2026-11-03 项目主人：本机就不要
//!   凭证了），一个页面只要一次；要不到的交 `null`，内核出「输入访问密码」，握手带 `password`。勾了「自动登录」的令牌存 `localStorage` 的 `miyu.web.login`（30 天），
//!   没勾的只放这个标签页（`sessionStorage` 的 `miyu.web.session`）；读写都兜着。原来多账号时的 `miyu.web.accounts` 读到时照上次用的那个账号的令牌迁成一份。
//! - 本机文件、blob 的地址带设备令牌 `POST /media` 换票据（`web-ui.md`「怎么走」第三条）；同一样东西换过的记着，不再换。软件后台页 `POST /page`，
//!   外观包的网页外观 `POST /theme`（核心 TH-1）。
//! - 打开目录、选目录、桌面壁纸（`web-ui.md`「怎么走」第五条，2026-10-30 起）：带设备令牌请网页软件（`/reveal`、`/pick-dir`、`/wallpaper`、
//!   `/wallpaper/events`）；页面开在局域网地址上的不请，交 `null`，用的地方照旧退回（复制路径、自己画的文件夹浏览器、没有「跟随壁纸」）。

/**
 * @typedef {import('./files.js').FileRef} FileRef
 * @typedef {import('./files.js').Channel} Channel
 */

import { socketUrl } from './socket.js';
import { notify } from './notify.js';
import { fileTools, store, dropFromHash, hashRoute, onThisComputer, download, locateQuery, opened, kindsOf } from './files.js';
import { writeText } from '../lib/touch.js';

/** 这台浏览器记着的设备令牌（勾了「自动登录」的）：`{token, expires}` */
const LOGIN = 'miyu.web.login';
/** 这个标签页的那一份（没勾的）：`{token, expires}` */
const SESSION = 'miyu.web.session';
/** 原来多账号时的表（迁一次就删） */
const OLD_ACCOUNTS = 'miyu.web.accounts';
/** 记着的头像（核心 AV-1，只有主人那一张）：`{v, img}`，`v` 是核心给的版本，`img` 是缩成 96 像素见方的 data URL */
const AVATAR = 'miyu.web.avatar';
/** 原来多账号时上次用的那个账号（本地存储照它搬完才删，`kernel/storage.js`；页面起到一半出错的下次照样搬） */
const FORMER = 'miyu.web.former';
/** 原来按账号记的头像（迁一次就删） */
const OLD_AVATARS = 'miyu.web.avatars';
/** 小图的边长 */
const THUMB = 96;

/** 把一张图缩成头像小图（居中裁成正方形，WebP，存不了的浏览器给 PNG） @param {Blob} blob @returns {Promise<string>} */
async function thumbnail(blob) {
  const bitmap = await createImageBitmap(blob);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = THUMB;
  canvas.height = THUMB;
  canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, THUMB, THUMB);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.85);
}

/** base64 换回 Blob @param {string} data @param {string} type */
const fromBase64 = (data, type) => new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });

/**
 * 读写都兜着：隐私窗口、清过数据、禁了存储的会抛，抛了的当没有、写不进的只管这一次。
 * @param {() => {getItem: (k: string) => string|null, setItem: (k: string, v: string) => void, removeItem: (k: string) => void}} which
 */
const safe = (which) => ({
  get: (/** @type {string} */ k) => { try { return which().getItem(k); } catch { return null; } },
  set: (/** @type {string} */ k, /** @type {string} */ v) => { try { which().setItem(k, v); return true; } catch { return false; } },
  remove: (/** @type {string} */ k) => { try { which().removeItem(k); } catch { /* 同上 */ } },
});
const disk = safe(() => store);
const tab = safe(() => sessionStorage);

/** 读一份 `{token, expires}`；坏的、不全的、过期了的是 `null` @param {string|null} raw @param {number} now */
export function readLogin(raw, now) {
  try {
    const got = JSON.parse(raw ?? 'null');
    if (typeof got?.token !== 'string' || !got.token) return null;
    const expires = typeof got.expires === 'string' ? got.expires : null;
    return expires && Date.parse(expires) <= now ? null : { token: got.token, expires };
  } catch { return null; }
}

/**
 * 原来多账号时的表（`{v: 1, current, accounts: [{account, token?, expires?, used}]}`）迁成一份：上次用的那个账号（`current`）存着的令牌，
 * 没有的照最近用过、存着令牌的那一个；都没有的是 `null`。纯的。
 * @param {string|null} raw @param {number} now
 * @returns {{token: string, expires: string|null, account: string|null}|null}
 */
export function migrateAccounts(raw, now) {
  try {
    const got = JSON.parse(raw ?? 'null');
    if (!got || !Array.isArray(got.accounts)) return null;
    const saved = got.accounts.filter((/** @type {any} */ a) => readLogin(JSON.stringify(a), now));
    const pick = saved.find((/** @type {any} */ a) => a.account === got.current)
      ?? [...saved].sort((/** @type {any} */ a, /** @type {any} */ b) => String(b.used ?? '').localeCompare(String(a.used ?? '')))[0];
    return pick ? { token: pick.token, expires: typeof pick.expires === 'string' ? pick.expires : null, account: typeof pick.account === 'string' ? pick.account : null } : null;
  } catch { return null; }
}

/** 地址里的一次性码：读下来、从地址栏抹掉（刷新以后就没了：码只能用一次）；`#` 后面别的几项（软件页面的 `package=`）留着。 */
function setupCode() {
  const m = location.hash.match(/(?:^#|&)setup=([0-9a-f]+)/);
  if (!m) return null;
  dropFromHash(['setup']);
  return m[1];
}

/**
 * 地址里的交接票（`#ticket=<票>`，`miyu web --print` 印出来的、im 网页的「打开主网页」开的；原来多账号时还带 `as=<账号>`，一起抹掉不用）：读下来、从地址栏
 * 抹掉这两项（别的几项留着）；票不对的当没有。
 * @returns {string|null}
 */
function handoff() {
  const q = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (!q.has('ticket') && !q.has('as')) return null;
  dropFromHash(['ticket', 'as']);
  const ticket = q.get('ticket') ?? '';
  return /^[0-9a-f]{16,128}$/.test(ticket) ? ticket : null;
}

/** 起直接连网页软件的宿主（地址里没有桥的口令时用它）。 */
export function servedHost() {
  let code = setupCode();
  const now = () => Date.now();
  // 原来多账号的那张表：上次用的那个账号的令牌迁成一份，表删掉（核心 SU-1）
  const old = disk.get(OLD_ACCOUNTS);
  /** 原来上次用的那个账号（这台设备上按账号分存的东西照它搬，`kernel/storage.js`） @type {string|null} */
  let former = disk.get(FORMER);
  if (old != null) {
    const moved = migrateAccounts(old, now());
    former = moved?.account ?? (() => { try { return JSON.parse(old)?.current ?? null; } catch { return null; } })();
    if (former) disk.set(FORMER, former);
    if (moved && !readLogin(disk.get(LOGIN), now())) disk.set(LOGIN, JSON.stringify({ token: moved.token, expires: moved.expires }));
    try {
      const pics = JSON.parse(disk.get(OLD_AVATARS) ?? 'null');
      const pic = moved?.account ? pics?.[moved.account] : null;
      if (pic?.v && pic?.img && disk.get(AVATAR) == null) disk.set(AVATAR, JSON.stringify(pic));
    } catch { /* 坏的不迁 */ }
    disk.remove(OLD_ACCOUNTS);
    disk.remove(OLD_AVATARS);
  }
  /** 带票过来的：记着的令牌先用、作废了再用票 */
  let ticket = code ? null : handoff();
  /** 这一次握手交的是票 */
  let usedTicket = false;
  /** 在本机地址上问网页软件要过票了（`/ticket`）：一个页面只要一次，握手被拒、再要、再被拒不来回 */
  let askedHere = false;
  /** 这个标签页的那份先用，再用存着的 */
  let token = readLogin(tab.get(SESSION), now())?.token ?? readLogin(disk.get(LOGIN), now())?.token ?? null;
  /** 记着的令牌原来是存在这台浏览器里的（勾过「自动登录」）：拿票换到的照旧存 */
  const wasKept = readLogin(disk.get(LOGIN), now()) != null;
  /** 扔掉现在这一份令牌（作废了、退出登录） */
  const dropCurrent = () => {
    if (token) {
      const gone = token;
      if (readLogin(disk.get(LOGIN), now())?.token === gone) disk.remove(LOGIN);
      if (readLogin(tab.get(SESSION), now())?.token === gone) tab.remove(SESSION);
    }
    token = null;
    tickets.clear();
  };
  /** 记着的头像（坏的当没有） @returns {{v: string, img: string}|null} */
  const readAvatar = () => {
    try {
      const got = JSON.parse(disk.get(AVATAR) ?? 'null');
      return typeof got?.v === 'string' && typeof got?.img === 'string' ? got : null;
    } catch { return null; }
  };
  /** @type {Set<() => void>} */
  const avatarWatchers = new Set();
  /** 记下、扔掉头像，叫一声 @param {{v: string, img: string}|null} one */
  const putAvatar = (one) => {
    if (one) disk.set(AVATAR, JSON.stringify(one));
    else disk.remove(AVATAR);
    for (const fn of avatarWatchers) fn();
  };
  /** 换过的票据：同一样东西不再换 @type {Map<string, Promise<string>>} */
  const tickets = new Map();
  /** 带着登录令牌 `POST` 一下，交回回应里的 `url`；换不到的交空的。 @param {string} path @param {any} body */
  const post = async (path, body) => {
    if (!token) return '';
    try {
      const got = await fetch(path, { method: 'POST', cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!got.ok) return '';
      const reply = await got.json();
      return typeof reply?.url === 'string' ? reply.url : '';
    } catch { return ''; }
  };
  /**
   * 这台电脑上的几样（`/open`、`/reveal`、`/exists`、`/pick-dir`、`/locate`、`/wallpaper`）：带登录令牌 `GET`，交回回应；页面开在局域网地址上的、没令牌的交 `null`。
   * @param {string} path @param {Record<string, string>|URLSearchParams} params
   */
  const desk = async (path, params) => {
    if (!onThisComputer() || !token) return null;
    return fetch(`${path}?${new URLSearchParams(params)}`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
  };
  /** 同 `desk`，交回回应的 JSON；问不到的交 `null` @param {string} path @param {Record<string, string>|URLSearchParams} params @returns {Promise<any>} */
  const deskJson = (path, params) => desk(path, params).then((r) => r?.json(), () => null).catch(() => null);
  /** 问、请换监听（`/listen`）：有登录令牌就带上（`POST` 一定要；别的设备上 `GET` 也要，审计 #078）；回的不是 JSON、不成的交 `null` @param {'GET'|'POST'} method */
  const listenCall = async (method) => {
    if (method === 'POST' && !token) return null;
    try {
      const got = await fetch('/listen', { method, cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!got.ok) return null;
      const reply = await got.json();
      return reply && typeof reply.port === 'number' ? reply : null;
    } catch { return null; }
  };
  /** 换一张 `/media` 的票据（换不到的不记，下次再换） @param {any} body */
  const media = (body) => {
    const sig = JSON.stringify(body);
    if (!tickets.has(sig)) {
      tickets.set(sig, post('/media', body).then((url) => {
        if (!url) tickets.delete(sig);
        return url;
      }));
    }
    return /** @type {Promise<string>} */ (tickets.get(sig));
  };
  /** @type {import('./files.js').Urls} */
  const urls = {
    file: (path, download = false) => media({ path, ...(download ? { download: true } : {}) }),
    blob: (hash, type, how = {}) => media({ blob: hash, type, ...(how.download ? { download: true } : {}), ...(how.download && how.name ? { name: how.name } : {}) }),
    // 她展示过的（核心 SW-1，W-1172）：照「会话 + 调用编号」，网页软件经 `session.shown` 一段段读、带 Range（视频拖进度）；局域网来的也一样
    shown: (s) => media({ session: s.session, call: s.call, type: s.type, ...(s.download ? { download: true } : {}), ...(s.download && s.name ? { name: s.name } : {}) }),
  };
  return {
    kind: 'served',
    /** 原来多账号时上次用的那个账号：这台设备上按账号分存的东西照它搬一次 */
    formerAccount: former,
    /** 本地存储搬完了：不再记那个账号 */
    formerMoved: () => disk.remove(FORMER),
    /** 开一条到核心的线（网页软件照转）；断线以后自己重连的带 `again`，网页软件不拉起人停的核心（核心 CS-5） */
    channel: (again = false) => /** @type {Channel} */ (/** @type {unknown} */ (new WebSocket(socketUrl(location, null, again)))),
    urls,
    /**
     * 握手带的凭据：一次性码（只用一次）、记着的设备令牌、交接票（只用一次，记着的令牌没有、作废了才用）；都没有的是 `null`（内核出「输入访问密码」）。
     * @returns {{code: string}|{login: string}|{ticket: string}|null}
     */
    credential: () => {
      if (code) {
        const c = code;
        code = null;
        return { code: c };
      }
      usedTicket = false;
      if (token) return { login: token };
      if (ticket) {
        const one = ticket;
        ticket = null;
        usedTicket = true;
        return { ticket: one };
      }
      return null;
    },
    /**
     * 手里没凭据（没有码、票、记着的令牌，或者作废了扔掉了）、页面开在本机地址上的：`POST /ticket` 问网页软件要一张交接票（W-1089，`web-ui.md`
     * 「怎么走」第一条第 12 款：只认本机的页面自己发的，要带 `X-Miyu-Local`；票不记、不缓存）。要到了交 `true`，下一次 `credential()` 交这张票，
     * 换到的令牌照本机地址存进这台浏览器（同 `#ticket=`）；局域网地址上的、要不到的（403、503、网络错）、这个页面试过了的交 `false`，
     * 内核出「输入访问密码」。
     * @returns {Promise<boolean>}
     */
    localTicket: async () => {
      if (askedHere || code || token || ticket || !onThisComputer()) return false;
      askedHere = true;
      try {
        const got = await fetch('/ticket', { method: 'POST', cache: 'no-store', headers: { 'X-Miyu-Local': '1' } });
        if (!got.ok) return false;
        const one = (await got.json())?.ticket;
        if (typeof one !== 'string' || !/^[0-9a-f]{16,128}$/.test(one)) return false;
        ticket = one;
        return true;
      } catch { return false; }
    },
    /**
     * 握手、设密码拿到的设备令牌（`{token, expires}`）：记下，以后握手、换票据都用它。`keep`（勾了「自动登录」）的存进这台浏览器，没勾的放这个标签页；
     * 拿票换到的：原来存在浏览器里的照旧存，页面开在本机地址上的也存（2026-10-30：`miyu web` 不再逼着设访问密码，本机终端开的是主人自己，
     * 收藏的地址下回直接进）。
     * @param {{token: string, expires?: string|null}} login @param {boolean} keep
     */
    remember: (login, keep) => {
      if (usedTicket) keep = keep || wasKept || onThisComputer();
      usedTicket = false;
      token = login.token;
      tickets.clear();
      const one = JSON.stringify({ token: login.token, expires: login.expires ?? null });
      if (keep) {
        disk.set(LOGIN, one);
        tab.remove(SESSION);
      } else {
        tab.set(SESSION, one);
        disk.remove(LOGIN);
      }
    },
    /**
     * 「访问」页改了访问密码，核心回了新的设备令牌（核心 SU-1 补：这条连接当场换成它，别的设备全作废）：换掉记着的那一份，
     * 原来存这台浏览器的照旧存、只放这个标签页的照旧放。
     * @param {{token: string, expires?: string|null}} login
     */
    renew: (login) => {
      token = login.token;
      tickets.clear();
      const one = JSON.stringify({ token: login.token, expires: login.expires ?? null });
      if (readLogin(disk.get(LOGIN), now()) != null) disk.set(LOGIN, one);
      else tab.set(SESSION, one);
    },
    /** 设备令牌用不了了（`bad_login`）：扔掉这一份 */
    forget: () => dropCurrent(),
    /**
     * 头像（核心 AV-1，只有主人那一张）：`sync` 握手以后对一下版本（不一样的照 `fetch` 取一次、缩成小图记下，握手没带的扔掉）；`put` 自己改了以后记下
     * （`null` 是移除）；`get` 读记着的小图；`version` 记着的版本；`watch` 换了叫一声（「访问」页照它重画）。
     */
    avatar: {
      get: () => readAvatar()?.img ?? null,
      version: () => readAvatar()?.v ?? null,
      /** @param {string|null} version @param {() => Promise<any>} fetch */
      sync: async (version, fetch) => {
        const had = readAvatar();
        if (!version) {
          if (had) putAvatar(null);
          return;
        }
        if (had?.v === version) return;
        const got = await fetch().catch(() => null);
        if (typeof got?.data !== 'string' || typeof got?.avatar !== 'string') return;
        const img = await thumbnail(fromBase64(got.data, got.media_type ?? 'image/png')).catch(() => null);
        if (img) putAvatar({ v: got.avatar, img });
      },
      /** @param {string|null} version @param {Blob|null} image */
      put: async (version, image) => {
        if (!version || !image) return putAvatar(null);
        const img = await thumbnail(image).catch(() => null);
        if (img) putAvatar({ v: version, img });
      },
      /** @param {() => void} fn */
      watch: (fn) => { avatarWatchers.add(fn); return () => avatarWatchers.delete(fn); },
    },
    /** 问口令还对不对：直接连的没有桥的口令，连不上就是网页软件没在跑 */
    check: async () => /** @type {'ok'|'bad'|'down'} */ ('down'),
    /** 能退出登录（拿设备令牌连的）：扔掉这一份令牌，重新载入出「输入访问密码」 */
    signOut: () => {
      dropCurrent();
      location.reload();
    },
    files: {
      ...fileTools(urls),
      /** 页面能不能请这台电脑做事（打开文件、问在不在、找文件在哪）：页面开在本机地址上、有令牌 */
      local: () => onThisComputer() && !!token,
      /**
       * 找一个文件在这台电脑上的哪儿（`/locate`，浏览器不给拖进来、选进来的文件的路径）：交回绝对路径；没找到、找不了的
       * （页面开在局域网地址上、问不到）交 `null`。
       */
      locate: async (/** @type {import('./files.js').Wanted} */ wanted) => {
        const got = await desk('/locate', locateQuery(wanted)).then((r) => (r?.ok ? r.json() : null), () => null).catch(() => null);
        return typeof got?.path === 'string' && got.path ? got.path : null;
      },
      /**
       * 选目录：请网页软件开系统的对话框（`/pick-dir`）。交回选的绝对路径；点了取消的交 `false`；开不了的（页面开在局域网地址上、这台电脑
       * 上没有对话框程序、问不到）交 `null`，用的地方退回自己画的文件夹浏览器；已经开着一个的交 `{busy: true}`。
       */
      pickDir: async (/** @type {{title?: string, start?: string}} */ opts = {}) => {
        const got = await desk('/pick-dir', { title: opts.title ?? '', start: opts.start ?? '' }).then((r) => r?.json(), () => null).catch(() => null);
        if (typeof got?.path === 'string') return got.path;
        if (got?.busy) return { busy: true };
        return got?.cancelled ? false : null;
      },
      /**
       * 请网页软件在这台电脑上用文件管理器打开一个目录、选中一个文件（`/reveal`）。开了交 `{ok: true}`；不在的交 `{missing: true}`；开不了的
       * 交 `null`，用的地方退回复制路径。
       */
      reveal: async (/** @type {string} */ path) => opened(await deskJson('/reveal', { path })),
      /** 请网页软件照默认程序打开一个文件（`/open`）：打开就会运行的它不开，改成在文件管理器里选中，交 `{revealed: true}`；别的同 `reveal` */
      open: async (/** @type {string} */ path) => opened(await deskJson('/open', { path })),
      /** 一批路径在这台电脑上是文件还是目录（`/exists`，见 `files.js` 的 `kindsOf`）；不在本机地址上的不问 */
      kinds: async (/** @type {string[]} */ paths) => (onThisComputer() && token ? kindsOf(paths, (q) => deskJson('/exists', q)) : paths.map(() => null)),
      /**
       * 导出原始包（W-1098，`web-ui.md`「怎么走」第七条）：带登录令牌 `POST /export`，网页软件照本机令牌叫核心写到它的临时目录、换一张一次性的
       * 下载票据，再照 `a[download]` 下载（名字照网页软件给的 `<name>.zip`）。交回包多大；没成的抛错，带 `reason`（核心的原因码，或者
       * `http_<状态码>`），`message` 是原话。
       * @param {string} session @param {string} name
       * @returns {Promise<{bytes: number}>}
       */
      bundle: async (session, name) => {
        const fail = (/** @type {string} */ reason, /** @type {string} */ message) => Object.assign(new Error(message), { reason });
        if (!token) throw fail('bad_login', 'no login');
        const got = await fetch('/export', { method: 'POST', cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ session, name }) });
        const reply = await got.json().catch(() => null);
        if (!got.ok || typeof reply?.url !== 'string') throw fail(reply?.reason ?? `http_${got.status}`, reply?.error ?? `HTTP ${got.status}`);
        download(reply.url);
        return { bytes: typeof reply.bytes === 'number' ? reply.bytes : 0 };
      },
    },
    /**
     * 网页软件在听的地址、端口（`/listen`，`web-ui.md`「怎么走」第一条第 11 款）：`get` 问一次；`relisten` 带设备令牌请它照核心的配置当场换。
     * 交回 `{listen, port, lan, error?}`，问不到的（旧网页软件没有 `/listen`、没令牌、被拒）交 `null`。
     */
    listen: {
      get: () => listenCall('GET'),
      relisten: () => listenCall('POST'),
    },
    /**
     * 正在跑的这一份网页软件的版本（`GET /listen` 的 `version`，编它时的版本；miyu-agent/miyu#108）：设置「通用」最底下照它写，不查核心的软件包列表
     * （装了几份时查到的不一定是正在跑的这一份）。问不到的、旧网页软件没有这一项的交 `null`。
     * @returns {Promise<string|null>}
     */
    version: async () => {
      const got = await listenCall('GET');
      return typeof got?.version === 'string' && got.version ? got.version : null;
    },
    /** 软件的页面：带着登录令牌换票据，交回框的地址；换不到的交 `null` */
    pages: { open: async (/** @type {string} */ id) => (await post('/page', { package: id })) || null },
    /** 外观包的网页外观（核心 TH-1）：带着登录令牌换票据，交回这个包的根（`/t/<票据>/<包>/`）；换不到的交 `null` */
    themes: { open: async (/** @type {string} */ id) => (await post('/theme', { package: id })) || null },
    /** 网页自己的路由（`#` 后面那一段） */
    route: hashRoute(),
    /**
     * 桌面壁纸（主题「跟随壁纸」）：问网页软件（`/wallpaper`），同桥的那一份——matugen 的交 `{sig, kind: 'matugen', colors}`，图的交
     * `{sig, kind: 'image', seeds}`；页面开在局域网地址上的、两样都没有的交 `null`；一时问不到的抛错，页面留着原来那一套。
     */
    wallpaper: async (/** @type {boolean} */ dark) => {
      const ask = async (/** @type {Record<string, string>} */ params) => {
        const got = await desk('/wallpaper', params);
        if (!got || got.status === 404) return null;
        if (!got.ok) throw new Error(`/wallpaper ${got.status}`);
        return got.json();
      };
      const found = await ask({ dark: dark ? '1' : '0' });
      const { sig, kind, seeds } = found ?? {};
      if (typeof sig !== 'string') return null;
      if (kind !== 'matugen') return { sig, kind: 'image', seeds: Array.isArray(seeds) ? seeds.filter((c) => typeof c === 'string') : [] };
      const colors = await ask({ dark: dark ? '1' : '0', data: '1' });
      return colors ? { sig, kind: 'matugen', colors } : null;
    },
    /** 盯着桌面壁纸换没换：开一条 `/wallpaper/events`（不要令牌，只说变了），变了叫 `changed`；页面开在局域网地址上的不开。交回关掉的函数。 */
    wallpaperChanges: (/** @type {() => void} */ changed) => {
      if (!onThisComputer() || typeof EventSource !== 'function') return () => {};
      const source = new EventSource('/wallpaper/events');
      source.onmessage = () => changed();
      return () => source.close();
    },
    open: (/** @type {string} */ url) => {
      // 不写 noopener：写了的 window.open 一律回 null，看不出被浏览器拦了没有；开了马上断掉 opener，同 noopener
      const tab = window.open(url, '_blank');
      if (tab) tab.opener = null;
      return !!tab;
    },
    /** 重新载入页面 */
    restart: () => location.reload(),
    intercept: (/** @type {HTMLElement} */ root) => () => {},
    // 写字（不是安全上下文、被拒的退回老办法，`lib/touch.js`）；写一张图（灯箱的「复制图片」，PNG：剪贴板普遍只收它）
    clipboard: { write: (/** @type {string} */ text) => writeText(text), image: (/** @type {Blob} */ png) => navigator.clipboard.write([new ClipboardItem({ [png.type]: png })]) },
    // 系统通知（`notify.js`）
    notify,
    store,
  };
}
