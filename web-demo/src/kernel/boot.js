// @ts-check
//! 起内核（蓝图 `web/architecture.md`「分层」「发行版」）：读资源、连核心、握手，起编进内核的服务，再照发行版和个人那一层
//! 加载软件包。内核自己站得住：一个包都起不来时，页面上列出哪个包卡在哪，不白屏。
//!
//! 发行版的包起完以后，核心装着的外观包里带网页外观的接在后面加载，跟着装卸（`themes.js`，核心 TH-1）。
//!
//! 编进内核的服务（宏内核：决定快慢、彼此紧挨着的放在一起，像编进内核的驱动）：
//! `core` 连核心（线是宿主给的）、`sessions` 会话仓库、`host` 宿主（平台有关的：这个页面登录成的账号、新会话的工作目录（账号的工作区）和家目录、
//! 附件从哪来、外链、剪贴板、桌面壁纸；蓝图「宿主」）、`page` 页面的根、`slots` 挂载位、`seams` 职能、`packages` 软件包（状态、停用、
//! 启用、改配置）、`storage` 这台设备上存的东西（「多用户、多终端」）、`language` 界面语言（内核自己的设置项，
//! 蓝图 `web.md`「界面语言」）。
//!
//! 个人那一层（软件包的开关、配置，内核自己的设置）跟着人走：存在核心里（`prefs.js`，核心 HP-1），这台设备上记着的一份只当缓存，
//! 起来先照它画、核心的回来了再换；旧核心照原来只记在这台设备上。
//!
//! 界面语言先照发行版、浏览器定一种（还不知道账号：连不上桥的那句照它写），握手知道账号以后再照个人那一层定一次，变了重装字。职能选出来的提供者也当服务发出去（名字就是
//! 职能的名字），用它的包跟着重来。
//!
//! 运行状态（`run-status.js`）：内核照对话区的 `view.changed` 和核心的 `status.words` 发公开事件 `status.changed`，
//! 不在哪个软件包里产生（蓝图 `web.md`「运行状态行」第 1c 条）；词跟着配置的订阅：订上、重订以后再问一次。
//!
//! 宿主现在只有浏览器一份（`src/host/browser.js`）；桌面端（Tauri）加一份，在这里照所在的平台选。

import { Registry, Fiber, useLanguage } from './context.js';
import { Slots } from './slots.js';
import { Seams } from './seams.js';
import { Loader, rows } from './loader.js';
import { Themes, themeManifest } from './themes.js';
import { waitScreen } from './wait.js';
import { resolve } from './config.js';
import { loadResources, useTexts, moreIcons, res, t } from '../util/res.js';
import { pick, settingOf, options, languageSpec, fromConfig } from './language.js';
import { Connection, Refusal } from '../core/connection.js';
import { Store } from '../core/store.js';
import { loadHuman } from '../core/human.js';
import { placeOf } from '../model/paths.js';
import { useHost } from '../core/host.js';
import { browserHost } from '../host/browser.js';
import { askPrefix } from '../ui/prefix-ask.js';
import { servedHost } from '../host/served.js';
import { skinMark } from '../host/files.js';
import { SIGNIN_SCHEME, signIn, passwordProblem, changePassword } from './signin.js';
import { ownerStorage } from './storage.js';
import { Prefs } from './prefs.js';
import { useIcons } from '../lib/dom.js';
import { usePackageLogos } from '../lib/logo.js';
import { KERNEL_SERVICES } from './services.js';
import { followRunStatus } from './run-status.js';

/** 页面开在这台机器上的地址（改访问密码不要当前密码）：同核心认本机的一样，127.x 整段、localhost、::1 */
const onLoopback = (/** @type {string} */ host) => host === 'localhost' || host === '[::1]' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
/** JSON-RPC 的「没有这个方法」：连的核心还没有配置的接口 */
const NO_METHOD = -32601;
/** 个人那一层（停用、启用、改配置）在这台设备上记着的名字：核心有 `prefs` 的是它的缓存，旧核心照它（`prefs.js`） */
const USER_LAYER = 'packages';
/** 这台设备上原来记着的那一层已经交给核心了（第一次连上有 `prefs` 的核心时推一次，之后以核心为准） */
const MOVED = 'prefs.moved';
/** 内核自己的设置项在个人那一层里的编号（和软件包的补丁放在一起；发行版的写在 `distro.json` 的 `kernel`） */
const KERNEL = 'kernel';
/** 原来不分账号时的名字：第一次读时搬到这个账号名下 */
const LEGACY = { [USER_LAYER]: 'miyu.packages' };

/**
 * 起页面。
 * @param {HTMLElement} root 页面的根
 */
export async function boot(root) {
  // 皮肤包还没加载：照这台浏览器记着的先在根上写 `data-skin`，登录那几屏、引导一开始就是对的那一套（「第一次引导」第 2 条；皮肤包换皮肤时记）
  const skin = skinMark.get();
  if (skin && !document.documentElement.dataset.skin) document.documentElement.dataset.skin = skin;
  const base = new URL('../../', import.meta.url);
  const resources = new URL('resources/', base);
  await loadResources(resources);
  useIcons(res.lucide.icons);
  const distro = await fetch(new URL('distro.json', base)).then((r) => r.json());
  // 界面语言：先照发行版、浏览器定一种（个人那一层按账号存，握手以后才读得到）
  const browser = typeof navigator === 'object' ? navigator.languages ?? [] : [];
  let language = pick(settingOf(res.languages, distro.kernel ?? {}, {}), browser, res.languages);
  await useTexts(resources, language);
  document.documentElement.lang = language.tag;
  // 连着桥的时候页面正中写一句，不留一片白（蓝图 `web.md`「连核心」第 9 条）
  // 两份宿主：有桥的口令走桥，没有的是网页软件给的页面（蓝图 `web/architecture.md`「浏览器的第二份宿主」）
  const host = browserHost() ?? servedHost();
  const served = host.kind === 'served';
  root.replaceChildren(waitScreen(t(served ? 'boot.connecting_web' : 'boot.connecting'), served ? t('boot.connecting_slow') : null));
  // 旧代码（src/ui）经它拿地址、开外链、写剪贴板
  useHost(host);
  // 能当场确认、回答（确认和提问的抽屉，核心 D-1、D-2）：核心照造会话的那个连接的 `caps.input` 定这个会话有没有人能确认、回答
  // 认识管理员模式（`scope`，核心 Y-12下上；蓝图「管理员模式」第 1 条）：核心只对声明了的连接要求改系统那一层带 `scope`
  const greeting = { protocol: [1, 1], head: { kind: 'web', version: '0.0.0' }, locale: language.tag, caps: { input: true, scope: true, prefix_ask: true } };
  // 开线、握手（凭据、登录框、「账号」那一屏在 `signin.js`）。断了自己重连（蓝图 `web.md`「连核心」第 1 条）：连上以后重新握手、补上漏掉的，
  // 见下面 `onReopen`。那一头连不上核心的（`core_unreachable`）照它给的那一句写；线开不了的：走桥的问口令还对不对，照它写为什么
  // （口令用不了、桥没在跑），直接连的就是网页软件没在跑
  const { conn, hello, setup } = await signIn(host, greeting, root, async (err) => {
    if (err instanceof Refusal && err.reason === 'core_unreachable') throw new Offline(served ? 'served' : 'core', err.message);
    if (served) throw new Offline('web');
    const key = await host.check();
    throw new Offline(key === 'ok' ? 'core' : key, key === 'ok' ? t('no_bridge') : '');
  }, res.layout.reconnect_ms);
  // 刚在「设置访问密码」一屏设好的：那一屏留着，等页面起好换掉（2026-10-23 项目主人：原来先清成一片空白，像刷新了一下）
  if (!setup) root.replaceChildren();
  // 头像（核心 AV-1，只有主人那一张）：版本和这台浏览器记着的不一样的取一次、缩成小图记下（「输入访问密码」那一屏、「访问」页照它画），不等它
  const avatar = /** @type {any} */ (host).avatar ?? null;
  if (avatar) avatar.sync(typeof hello?.avatar === 'string' ? hello.avatar : null, () => conn.request('account.avatar', {})).catch(() => {});
  // 这台设备上存的（原来按账号分的照上次用的那个账号、走桥时的 admin 搬过来）
  const storage = ownerStorage(host.store, LEGACY, [.../** @type {any} */ (host).formerAccount ? [/** @type {any} */ (host).formerAccount] : [], 'admin']);
  /** @type {any} */ (host).formerMoved?.();
  const registry = new Registry();
  // 运行状态（公开事件 `status.changed`）：先发一个 `null`，软件包一登记就拿到现在的
  const runStatus = followRunStatus(registry, conn);
  /** 输入框上面说一句（还没有输入框的写进控制台） @param {string} text */
  const say = (text) => {
    const composer = registry.get('composer');
    if (composer) composer.say(text);
    else console.info(text);
  };
  // 个人那一层（`prefs.js`）：先照这台设备上记着的，订上核心的照它换；变了照新的对账（加载器起来以后才接上，之前的第一次对账照它读）
  let relayer = () => Promise.resolve();
  const prefs = new Prefs({
    request: (method, params) => conn.request(method, params),
    cache: { get: () => storage.get(USER_LAYER, {}), set: (layer) => storage.set(USER_LAYER, layer) },
    moved: { get: () => storage.get(MOVED, false) === true, set: () => storage.set(MOVED, true) },
    changed: () => relayer(),
    tooBig: () => say(t('prefs.too_big')),
  });
  const followPrefs = () => prefs.follow().catch((err) => console.error(`个人设置对账出错了：${err?.message ?? err}`));
  followPrefs();
  // 别处改了、掉了队的推送；重连以后重订（同软件包自己的订阅）
  conn.onPush((method, params) => { prefs.push(method, params); });
  conn.onRejoin(() => { followPrefs(); });
  // 知道账号了：照个人那一层再定一次界面语言；界面的字、收起那一行的写法有一样变了重装字（重连时的握手照新的写）。
  // 核心有配置的：配置的 `ui.language` 说了算（蓝图「界面语言」第 5 条，规矩 A，和终端界面一样）；旧核心照这台设备上记的
  let setting = settingOf(res.languages, distro.kernel ?? {}, prefs.get()[KERNEL]?.config ?? {});
  /** 核心有没有配置的接口（`config.get`）：没有的，`/language` 只记在这台设备上 */
  let viaCore = false;
  const readCore = () => conn.request('config.get', { keys: ['ui.language'] }).then((got) => {
    viaCore = true;
    return fromConfig(got);
  }, (err) => {
    if (err?.code !== NO_METHOD) console.error(`读不到配置的界面语言：${err.message}`);
    return null;
  });
  const fromCore = await readCore();
  if (fromCore) setting = fromCore;
  const chosen = pick(setting, browser, res.languages);
  if (chosen.code !== language.code || chosen.summary !== language.summary) {
    await useTexts(resources, chosen);
    document.documentElement.lang = chosen.tag;
    greeting.locale = chosen.tag;
  }
  language = chosen;
  // 包的字照它取
  useLanguage(language);
  // 新会话在哪个目录里干活、家目录：握手回应的 `host`（核心施工 W-3；新会话默认在账号的工作区）
  const info = placeOf(hello);
  // 访问密码设没设（核心 SU-1 补：握手回应总带；旧核心没有的是 `null`）
  let passwordSet = typeof hello?.password_set === 'boolean' ? hello.password_set : null;
  // 给人看的字（工具的显示名、结果那一句）：问核心的 `human.get`；拿不到的照工具名写
  res.human = await loadHuman(conn, language.code).catch((err) => {
    console.error(`拿不到给人看的字：${err.message}`);
    return { tools: {}, said: {}, packages: {}, icons: {}, groups: {} };
  });
  // 正文、状态照条目画（蓝图 `web.md`「照条目画」）：握手的 `view` 要 1 起（核心 9-8），旧核心不画，写「核心版本过旧」
  if ((hello?.view ?? 0) < 1) throw new Offline('old');
  // 文件改了、前缀要变（核心 OV-1 下）：发送前问一声（蓝图「连核心」第 6a 条）
  conn.onPrefixAsk = (data) => askPrefix(data);
  const store = new Store(conn);
  await store.boot();
  // 断了又连上了（核心重启过）：重新握手，读进来了的会话重新订阅、补上漏掉的，断着时别处开的会话接上
  conn.onReopen(() => {
    conn.request('hello', { ...greeting, ...(host.credential() ?? {}) })
      .then(() => store.resume())
      // 配置的订阅也要等重新握手以后（蓝图「界面语言」第 5 条）
      .then(() => followConfig())
      // 软件包自己的订阅（界面块）在这之后重订
      .then(() => conn.rejoined())
      .catch((err) => {
        // 登录令牌作废了（别处重设了密码）：忘掉，重新载入出登录框（蓝图「连核心」第 1 条下面几款）
        if (err?.reason === 'bad_login') {
          host.forget();
          host.restart();
          return;
        }
        console.error(`重连以后接不上：${err.message}`);
      });
  });

  /**
   * 换成这个设置（`auto` 或一种语言）：记进个人那一层（下次起来、旧核心照它）；界面的字、收起那一行的写法有一样变了，
   * 重新载入页面。交回换完用哪一种、重不重载。
   * @param {string} value
   */
  const applyLanguage = (value) => {
    prefs.edit(KERNEL, (had) => ({ ...had, config: { ...had?.config, language: value } }))
      .catch((err) => console.error(`记不下界面语言：${err?.message ?? err}`));
    setting = value;
    const next = pick(value, browser, res.languages);
    const reload = next.code !== language.code || next.summary !== language.summary;
    if (reload) location.reload();
    return { language: next, reload };
  };
  // 订阅配置（蓝图「界面语言」第 5 条）：别的头、命令行、手改设置文件改了 `ui.language`，当场跟着；掉了队、断了又连上，重新订阅、再读一次
  const followConfig = () => {
    if (!viaCore) return;
    conn.request('subscribe', { stream: 'config' })
      // 运行状态行的词也在这条流上推（`status.words.changed`）：订上、掉了队重订以后重新问一次
      .then(() => {
        void runStatus.refresh();
        return readCore();
      })
      .then((value) => { if (value && value !== setting) applyLanguage(value); })
      .catch((err) => console.error(`订阅不上配置：${err.message}`));
  };
  conn.onPush((method, params) => {
    if (method === 'config.changed') {
      const value = fromConfig(params);
      if (value && value !== setting) applyLanguage(value);
    }
    if (method === 'resync' && params?.stream === 'config') followConfig();
  });
  followConfig();

  const slots = new Slots();
  const seams = new Seams();
  // 外观包（核心 TH-1）：网页软件给的页面才有（走桥的没有 `/theme`，宿主的 `themes` 是 `null`，不加载）
  const opener = /** @type {any} */ (host).themes ?? null;
  const themes = opener ? new Themes({
    request: (method, params) => conn.request(method, params),
    open: (id) => opener.open(id),
    taken: new Set(distro.packages.map((/** @type {any} */ p) => p.id)),
    changed: () => sync(),
    say: (name) => say(t('themes.refresh', { name })),
  }) : null;
  /** 一个包的根：外观包是网页软件给的地址，别的是 `packages/<编号>/` @param {string} id */
  const rootOf = (id) => (themes?.has(id) ? new URL(themes.base(id), base) : new URL(`packages/${id}/`, base));
  /** 清单：读一次记着（停了的包也要列名字、设置项） */
  const manifests = new Map();
  const manifestOf = async (id) => {
    if (!manifests.has(id)) {
      const got = await fetch(new URL('manifest.json', rootOf(id)));
      if (!got.ok) throw new Error(`找不到软件包 ${id}（${got.status}）`);
      const manifest = await got.json();
      manifests.set(id, themes?.has(id) ? themeManifest(manifest, id) : manifest);
    }
    return manifests.get(id);
  };
  const loader = new Loader(registry, {
    load: async (id) => {
      const manifest = await manifestOf(id);
      // 外观包取过一次（取坏了的也算：同一个地址再取还是那一份），升级了要刷新页面
      if (themes?.has(id)) themes.loaded(id);
      const module = await import(new URL('index.js', rootOf(id)).href);
      if (typeof module.apply !== 'function') throw new Error(`软件包 ${id} 的 index.js 没有导出 apply`);
      return { manifest, apply: module.apply };
    },
    // 包的样式跟着包挂上、撤下；交回下载完了没有（下载不了的也算完，不卡着包），加载器等它再跑包
    styles: (id, files) => {
      const links = files.map((f) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL(f, rootOf(id)).href;
        link.dataset.package = id;
        document.head.append(link);
        return link;
      });
      const ready = Promise.all(links.map((l) => new Promise((done) => {
        l.addEventListener('load', done, { once: true });
        l.addEventListener('error', done, { once: true });
      })));
      return { ready, remove: () => links.forEach((l) => l.remove()) };
    },
  });
  /** 发行版的包、外观包（接在后面），合上个人那一层 */
  const allRows = () => rows([...distro.packages, ...(themes?.rows() ?? [])], prefs.get());
  // 一次对完再对下一次（个人那一层、外观包推来的几下挨着来，同一个包不起两份），照对的那一刻的列表
  let syncing = Promise.resolve();
  const sync = () => (syncing = syncing.catch(() => {}).then(() => loader.sync(allRows())));
  // 职能选哪个：发行版的默认，个人那一层（内核那一行配置的 `seams`）盖在上面（蓝图 `web/architecture.md`「职能」的选法）
  const seamPrefs = () => ({ ...distro.seams, ...prefs.get()[KERNEL]?.config?.seams });

  // 内核自己：编进内核的服务
  const kernel = new Fiber(registry, {
    manifest: { id: 'kernel' },
    apply: (ctx) => {
      ctx.provide('core', conn);
      // 软件包带的供应商没有目录图标时画包自带的图标（`lib/logo.js`）
      usePackageLogos((id) => conn.request('package.logo', { package: id }));
      ctx.effect(() => () => usePackageLogos(null));
      ctx.provide('sessions', store);
      ctx.provide('host', {
        kind: host.kind,
        /** 「账号」那几屏右上角点过的明暗（主题还没起来时记的，`signin.js`）：引导照它换成主题的设置；读一次就拿掉 */
        signinScheme: takeSigninScheme(host.store),
        /** 退出登录（拿设备令牌连的才有）：忘掉设备令牌、重新载入；走桥的是 `null` */
        signOut: host.signOut ?? null,
        /** 记下现在的皮肤（皮肤包换皮肤时；下次页面一开始照它先写 `data-skin`，`host/files.js` 的 `skinMark`） */
        rememberSkin: (/** @type {string|null} */ id) => skinMark.set(id),
        /** 网页软件在听的地址、端口，请它照配置当场换（设置「通用」的「访问」一组；`served.js` 的 `listen`）；走桥的是 `null` */
        listen: /** @type {any} */ (host).listen ?? null,
        /**
         * 访问密码（核心 SU-1 补，设置「访问」页）：`set()` 设没设（握手的 `password_set`；旧核心没给的是 `null`，不出那一行），`needsOld()` 改的时候要不要
         * 旧密码（设过了、拿设备令牌连的；走桥的是本机令牌，不要），`problem` 照「设置访问密码」那一屏查，`change` 设、改（成了交 `null`，拒了交一句）。
         */
        access: {
          set: () => passwordSet,
          // 本机连上的（桌面端的窗口、本机的浏览器，页面地址是本机回环）不要当前密码；局域网别的设备连进来的要（2026-10-31 项目主人，核心同一天放开）
          needsOld: () => passwordSet === true && host.kind !== 'browser' && !onLoopback(location.hostname),
          problem: (/** @type {string} */ password, /** @type {string} */ again) => passwordProblem(password, again),
          change: async (/** @type {string} */ password, /** @type {string|null} */ old) => {
            const why = await changePassword(conn, host, password, old);
            if (!why) passwordSet = true;
            return why;
          },
        },
        /**
         * 你的头像（核心 AV-1，设置「访问」页、「输入访问密码」那一屏）：`get` 记着的小图、`version` 现在的版本（握手、上一次设的），`set` 设好了以后记下
         * （`null` 移除），`watch` 换了叫一声。走桥的是 `null`。
         */
        avatar: avatar ? {
          get: () => avatar.get(),
          version: () => avatar.version() ?? (typeof hello?.avatar === 'string' ? hello.avatar : null),
          set: (/** @type {string|null} */ version, /** @type {Blob|null} */ image) => avatar.put(version, image),
          watch: (/** @type {() => void} */ fn) => avatar.watch(fn),
        } : null,
        /** 这次起页面时设了访问密码（一次性码连上的）：引导第一段算走过，不再出欢迎页 */
        signedUp: setup,
        cwd: info.cwd,
        home: info.home,
        /** 核心在哪个系统上（握手 `host.platform`）：Windows 上路径照 Windows 的写法给人看（`shownPath`） */
        platform: info.platform,
        files: host.files,
        /** 一个 blob 的地址（`blob.get`，照这个账号、不分会话；软件包 `voice` 放合成好的声音，W-1128） */
        blobUrl: (/** @type {string} */ hash, /** @type {string} */ type) => host.urls.blob(hash, type),
        pages: host.pages,
        route: host.route,
        open: host.open,
        clipboard: host.clipboard,
        notify: host.notify,
        wallpaper: host.wallpaper,
        wallpaperChanges: host.wallpaperChanges,
      });
      // 页面里的外链、下载：浏览器照原样，桌面端改走系统的浏览器、存文件的对话框
      ctx.effect(() => host.intercept(root));
      ctx.provide('page', { root });
      // 整套图标（`lucide-all.json`）：软件包、预设自己写的图标名要的，用到时才读（核心 P-5、F-6 上）
      ctx.provide('icons', { more: () => moreIcons() });
      ctx.provide('slots', slots);
      ctx.provide('seams', seams);
      ctx.provide('storage', storage);
      // 界面语言（蓝图 `web.md`「界面语言」）：现在用哪一种、设置项写的什么、能写哪些、浮层里的几行；改了记进个人那一层，
      // 界面的字、收起那一行的写法有一样变了重新载入页面（界面的字在内核起来时装，包的字在加载时取）
      ctx.provide('language', {
        current: language,
        get setting() { return setting; },
        choices: /** @type {string[]} */ (languageSpec(res.languages).choices),
        /** `/language` 浮层里的几行 */
        options: () => options(setting, browser, res.languages),
        /**
         * 改设置项（`auto` 或表里的一种）；界面的字、时间线收起那一行的写法有一样变了，重新载入页面。交回改完用哪一种、
         * 重不重载。
         */
        set: async (value) => {
          // 核心有配置的写回配置（成了才换；拒了的抛出去，由命令那边提示原因）；旧核心只记在这台设备上
          if (viaCore) await conn.request('config.set', { layer: 'system', changes: [{ key: 'ui.language', value }] });
          return applyLanguage(value);
        },
      });
      ctx.provide('packages', {
        /**
         * 职能（时间线、回答的排版这类）：能用的提供者 `{id, name, owner}`、现在用的是哪个（`null` 是没有）、换一个（记进个人那一层，
         * 当场换；设置页「主题」一组用，蓝图 web.md「换画法」第 6 条）
         */
        seams: {
          list: (/** @type {string} */ name) => seams.providers(name).map((r) => ({ id: r.provider.id, name: /** @type {any} */ (r.provider).name ?? r.provider.id, owner: r.owner })),
          current: (/** @type {string} */ name) => {
            const choice = seams.choose(name);
            return 'provider' in choice ? choice.provider.id : null;
          },
          set: (/** @type {string} */ name, /** @type {string} */ id) => {
            const done = prefs.edit(KERNEL, (had) => ({ ...had, config: { ...had?.config, seams: { ...had?.config?.seams, [name]: id } } }));
            seams.prefer(seamPrefs());
            return done;
          },
        },
        /** 每个包：状态，加上清单里的名字、种类（读不到清单的只有编号） */
        list: async () => Promise.all(loader.status().map(async (s) => ({ ...s, manifest: await manifestOf(s.id).catch(() => null) }))),
        status: () => loader.status(),
        /** 一个包的设置项：清单里的、最终值、每一项来自哪一层（`default`、`distro`、`user`）、写错的（设置页用；停了的包也列） */
        settings: async (id) => {
          const manifest = await manifestOf(id);
          const row = allRows().find((r) => r.id === id);
          const layers = [{ name: 'distro', values: row?.distro ?? {} }, { name: 'user', values: row?.user ?? {} }];
          return { manifest, ...resolve(manifest.settings ?? {}, layers) };
        },
        /** 改个人那一层给一个包的补丁（停用、启用、改配置），当场对账；核心只收这个包的那一个键（`prefs.js`） */
        set: async (id, patch) => {
          await prefs.edit(id, (had = {}) => {
            // 配置按项合：改一项不冲掉别的项；值写 null 的是改回出厂（删掉这一项）
            const config = patch.config ? Object.fromEntries(Object.entries({ ...had.config, ...patch.config }).filter(([, v]) => v !== null)) : had.config;
            return { ...had, ...patch, ...(config ? { config } : {}) };
          });
        },
      });
    },
  }, {});
  kernel.start();
  const missing = KERNEL_SERVICES.filter((name) => !registry.has(name));
  if (missing.length) throw new Error(`内核少提供了 ${missing.join('、')}`);
  // 职能选出来的提供者当服务发出去
  seams.watch((name, choice) => {
    if ('provider' in choice) registry.set(name, choice.provider, kernel);
    else registry.unset(name, kernel);
  });
  seams.prefer(seamPrefs());
  // 个人那一层变了（核心的回来了、别处改了、这里改了）：职能重选、照新的对账
  relayer = async () => {
    seams.prefer(seamPrefs());
    await sync();
  };

  await sync();
  // 外观包：订 `packages` 对一遍、接在发行版的后面加载，之后跟着装卸；重连以后重订
  if (themes) {
    conn.onPush((method, params) => { themes.push(method, params); });
    conn.onRejoin(() => { themes.follow(); });
    await themes.follow();
  }
  if (!root.childElementCount) showStatus(root, loader.status());
}

/** 连不上桥（蓝图 `web.md`「连核心」第 9 条）：为什么是哪一种，入口照它画一张卡。 */
export class Offline extends Error {
  /** @param {'bad'|'none'|'down'|'core'|'served'|'old'|'web'} kind @param {string} [detail] 桥、网页软件给的原因 */
  constructor(kind, detail = '') {
    super(detail || kind);
    this.kind = kind;
    this.detail = detail;
  }
}

/** 一个包都没画出东西：列出每个包在哪一步，不白屏。 */
function showStatus(root, status) {
  const list = document.createElement('ul');
  list.className = 'kernel-status';
  for (const s of status) {
    const li = document.createElement('li');
    const why = s.reason ?? (s.missing.length ? `等着：${s.missing.join('、')}` : '');
    li.textContent = `${s.id}：${s.state}${why ? `（${why}）` : ''}`;
    list.append(li);
  }
  root.replaceChildren(list);
}

/** 「账号」那几屏记的明暗：读出来、拿掉（只交一次）；没有的是 `null`。 @param {any} store */
function takeSigninScheme(store) {
  try {
    const v = store?.getItem(SIGNIN_SCHEME) ?? null;
    store?.removeItem?.(SIGNIN_SCHEME);
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
}
