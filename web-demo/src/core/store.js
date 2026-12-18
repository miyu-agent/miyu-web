// @ts-check
//! 头这边记着的会话：会话表（核心的会话列表流，`session-index.js`）、读进来的会话手里的条目和会话状态、限额、没看过的。
//! 不是每个会话都读：正在看的、在跑的、派过子代理的（左栏要画它下面那棵树）才读、订阅（蓝图 `web.md`「连核心」第 3 条）。
//!
//! 照条目画（蓝图 `web.md`「照条目画」，核心 9-8）：读一个会话就是订阅它的视图流（`subscribe {stream: "view"}`），回应是最新一页的
//! 条目和会话状态，之后照推送改（`view.js`）；往上翻读更早的一页（`view.page {view: true}`）。正文、状态都照它，网页不再自己从事件算。
//! 展开、滚到哪这些纯界面的状态不在这里（`04-核心协议.md` P3）。

import { res } from '../util/res.js';
import { SessionIndex } from './session-index.js';
import { ProjectList } from './projects.js';
import { ViewLog, VIEW_PUSHES } from './view.js';
import { spokenAt, spokenOf } from '../model/session.js';
import { autoplays } from '../model/voice.js';
import { listedBy } from '../model/listed.js';
import { syncParentIndex } from '../model/tree.js';

/**
 * @typedef {{id: string, view: ViewLog, limits: any, todos: {content: string, status: string}[],
 *   model: {ref?: string, endpoint?: string, model?: string, effort?: {level: string, from: string}}|null,
 *   first: number|null, more: boolean, paged: boolean, older: boolean, base: Base|null, gone?: boolean,
 *   broken?: {segment: string|null, line: number|null, message: string}|null, unavailable?: {message: string}|null, tries?: number, retry?: number}} Session
 *   `first` 读进来的最早一条的序号，`more` 还有更早的（`view.page`），`paged` 往前翻过，`older` 正在读更早的一页；`broken` 日志中间坏了一行、
 *   只读地看（核心 YC-6 的 `session_read_only`）；`unavailable` 这一刻读不了、过一会儿再订阅（核心 YC-2 的 `session_unavailable`），`tries` 自己
 *   再试了几次、`retry` 排着的那一次
 */
/**
 * @typedef {{upto: number, usage: any, permission: {level: string, read_only: boolean}|null, jobs: any[]|null, workspace: {cwd: string, dirs?: string[]}|null, defaultWorkspace: string|null, compactable?: boolean|null}} Base
 *   订阅回应里「这一刻的」：累计用量、权限级别、还在跑的任务、工作区（会话状态里也有，之后照 `view.status` 换）
 */

/**
 * 会话这一刻读不了（核心 YC-2 的 `session_unavailable`：读日志时读写出错，日志没坏）以后隔多久再订阅一次（毫秒），照先后，试完这几次不再自己试；
 * 再点开它的照头一次再来（W-1138）
 */
export const UNAVAILABLE_RETRY_MS = [3000, 10000, 30000, 60000];

/** 核心的会话编号（UUID）：样张这类页面自己造的不是 */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 一个刚知道、还没读的会话。 @param {string} id @returns {Session} */
export function emptySession(id) {
  return { id, view: new ViewLog(), limits: {}, model: null, todos: [], first: null, more: false, paged: false, older: false, base: null };
}

export class Store {
  /** @param {import('./connection.js').Connection} conn */
  constructor(conn) {
    this.conn = conn;
    /** @type {Map<string, Session>} */
    this.sessions = new Map();
    /** 已读入会话任务表的反向父会话索引（`childSessionId -> parentSessionId`），供 O(1) 查场所子会话的父会话 @type {Map<string, string>} */
    this.childParents = new Map();
    /** 每个已读入父会话当前登记在 `childParents` 里的子会话集合 @type {Map<string, Set<string>>} */
    this.indexedKids = new Map();
    /** @type {Map<string, Promise<boolean>>} 正在读更早一页的（`older`）：同一个会话一次只读一页 */
    this.olderRuns = new Map();
    /** 会话表：全部会话，照核心推的跟着变 */
    this.index = new SessionIndex(conn);
    /** 项目（核心 H-1）：左栏的「项目」那一栏、全部会话的「项目」那一页照它 */
    this.projects = new ProjectList(conn);
    /** 全部会话那一页开的老会话：最近活动排不进左栏的也列上 */
    this.extra = /** @type {Set<string>} */ (new Set());
    /** 左栏「会话」那一栏点「显示更多」多列的（分段加载，`listMore`）：在 `listed_sessions` 上面再加这几个 */
    this.listedMore = 0;
    /** 没看过的：别的会话一轮结束了（读进来的照会话状态回到 `idle`，没读的照会话表里 `busy` 去掉了） */
    this.unread = /** @type {Set<string>} */ (new Set());
    /** 正在看的会话：别的会话一轮结束了才记成没看过。 */
    this.viewing = /** @type {string|null} */ (null);
    /** 上一次告诉核心开着的（`session.viewing`）；还没说过的是 `undefined` @type {string|null|undefined} */
    this.told = undefined;
    /** 别处删掉了一个读进来的会话（不是这一页删的）：界面收掉它 @type {(id: string) => void} */
    this.removed = () => {};
    /** 排着的话被退回了（视图流推到 `withdrawn` 的那一刻）：界面把字放回输入框 @type {(session: string, text: string) => void} */
    this.withdrawn = () => {};
    /** 后台开始提前压缩了（会话状态的 `preparing` 从没有变成有，核心 6-11 三补）：界面弹一句；重新订阅换上的不算 @type {(session: string) => void} */
    this.preparing = () => {};
    /** 推送里新来的一段语音、照谁开的这一轮该在这个页面上当场放的（核心 SD-1，`model/voice.js` 的 `autoplays`）：界面去放 @type {(session: string, entry: any) => void} */
    this.voiced = () => {};
    this.listeners = new Set();
    /** 要人留意的（系统通知照它，蓝图「系统通知」）：一轮做完了、她在问、要人确认 @type {Set<(session: string, what: 'done'|'ask'|'approve', detail: any) => void>} */
    this.attention = new Set();
    conn.onPush((method, params) => this.push(method, params));
    this.index.on((id, before, after) => this.entryChanged(id, before, after));
    this.projects.on(() => this.changed());
  }

  /**
   * 左栏列哪些（蓝图 `web.md`「左栏」）：顶层的会话（不是一次性的、不是子会话）照人最后一次发话的几个（`layout.json` 的 `listed_sessions`，
   * 没人说过话的照开的时刻，同 `spokenAt`；点过「显示更多」的再多几个，`listMore`），加上置顶的、项目里的（项目展开时露前几个、
   * 点「显示更多」露全部）、全部会话那一页开过的；先后由界面排（`rank`）。
   */
  get order() {
    const top = this.index.all().filter((e) => !e.oneshot && !e.parent);
    const at = (e) => spokenAt({ session: e.session, spoken: spokenOf(e) });
    const sorted = [...top].sort((a, b) => at(b) - at(a));
    // 项目里的会话不在下面按时间的那几组里（蓝图「会话整理和项目」第 4 条），不占那几个的数
    const recent = sorted.filter((e) => !e.project).slice(0, this.listedLimit).map((e) => e.session);
    const pinned = top.filter((e) => e.pinned).map((e) => e.session);
    const inProject = sorted.filter((e) => e.project && !e.pinned).map((e) => e.session);
    return [...new Set([...recent, ...pinned, ...inProject, ...this.extra])];
  }

  /** 左栏这时列几个不在项目里的会话（`order`） */
  get listedLimit() {
    return res.layout.listed_sessions + this.listedMore;
  }

  /** 不在项目里、还没列进左栏的顶层会话有几个（左栏「会话」那一栏的「显示更多」照它，蓝图「会话整理和项目」第 2 条） */
  unlisted() {
    const loose = this.index.all().filter((e) => !e.oneshot && !e.parent && !e.project).length;
    return Math.max(0, loose - this.listedLimit);
  }

  /** 左栏「会话」那一栏点了「显示更多」：再多列 `count` 个（分段加载，2026-12-18 主人：原地展开、分段加载） @param {number} count */
  listMore(count) {
    this.listedMore += count;
    this.changed();
  }

  /** 左栏「会话」那一栏点了「收起」：回到只列 `listed_sessions` 个 */
  listReset() {
    if (!this.listedMore) return;
    this.listedMore = 0;
    this.changed();
  }

  /**
   * 会话表里一项变了：一轮结束了（`busy` 去掉）、你没在看的记成没看过；开始跑的顶层会话读进来（在跑的才有时间线、子代理、后台命令）；
   * 别处删掉了读进来的、不是这一页删的，交给界面收掉。
   */
  entryChanged(id, before, after) {
    if (before?.busy && !after?.busy && id !== this.viewing) this.unread.add(id);
    if (after?.busy && !after.parent && !after.oneshot && !this.sessions.has(id)) this.follow(id);
    const s = this.sessions.get(id);
    if (!after) {
      this.unread.delete(id);
      this.extra.delete(id);
      if (s && !s.gone) this.removed(id);
    }
    this.changed();
  }

  /** 读进来一个会话，读不了的不留（原因记在控制台）。 */
  follow(id) {
    this.load(id).then(() => this.changed(), (err) => {
      console.error(`会话 ${id} 读不了：${err.message}`);
      this.sessions.delete(id);
      this.syncKids(id, null);
      this.changed();
    });
  }

  /** 更新或清理 `id` 在 `childParents` 里的子会话反向索引。 @param {string} id @param {any[]|null|undefined} jobs */
  syncKids(id, jobs) {
    syncParentIndex(id, jobs, this.childParents, this.indexedKids);
  }
  /** 有变化就告诉界面。 */
  on(fn) { this.listeners.add(fn); }

  changed() { for (const fn of this.listeners) fn(); }

  /**
   * 起来：订阅会话表（在跑的会话由 `entryChanged` 读进来）；左栏里派过子代理的也读进来，好画它下面那棵树（蓝图 `web.md`「连核心」第 3 条）。
   *
   * # Errors
   * 核心拒绝列会话时抛出来；单个会话读不了的跳过。
   */
  async boot() {
    await Promise.all([this.index.start(), this.projects.start()]);
    // 刚连上、重连以后（核心照连接记，断了就忘了）：告诉核心开着哪个
    this.tell(true);
    this.followParents();
    this.changed();
  }

  /** 左栏里有子会话的（会话表里有谁的 `parent` 是它）还没读的，读进来。 */
  followParents() {
    const parents = new Set(this.index.all().map((e) => e.parent).filter(Boolean));
    for (const id of this.order) if (parents.has(id) && !this.sessions.has(id)) this.follow(id);
  }

  /** 读一个会话、订阅它的视图流：回应是最新一页的条目和会话状态，之后照推送改；更早的往上翻时再读（`older`）。 @param {string} id */
  async load(id) {
    const s = emptySession(id);
    this.sessions.set(id, s);
    await this.subscribeView(s);
  }

  /**
   * 往上翻：读更早的一页（`view.page {view: true}` 带 `before`，上一页的 `first`；`turns` 是一页最多几轮，不写照核心的默认），拼在前面、照编号去重。
   * 没有更早的不再读；正在读的等那一次读完（跳转条往前读到一句时和滚到顶读的撞上）。交回读没读。
   * @param {string} id
   * @param {number} [turns]
   */
  older(id, turns) {
    const s = this.sessions.get(id);
    if (!s || !s.more || s.first == null) return Promise.resolve(false);
    const running = this.olderRuns.get(id);
    if (running) return running;
    const run = this.readOlder(s, turns).finally(() => this.olderRuns.delete(id));
    this.olderRuns.set(id, run);
    return run;
  }

  /** @param {Session} s @param {number} [turns] */
  async readOlder(s, turns) {
    const id = s.id;
    s.older = true;
    this.changed();
    try {
      const page = await this.conn.request('view.page', { session: id, view: true, before: s.first, ...(turns ? { turns } : {}) });
      s.view.prepend(page);
      s.first = s.view.first;
      s.more = s.view.more;
      s.paged = true;
      return true;
    } finally {
      s.older = false;
      this.changed();
    }
  }

  /**
   * 订阅视图流（核心 9-8 下）：回应是最新一页的条目和会话状态，换上手里的（掉了队、断了又连上也照这样重来一遍）；限额、模型、待办、
   * 「这一刻的」底数照回应记下（会话状态里也有，之后照 `view.status` 换）。
   * @param {Session} s
   */
  async subscribeView(s) {
    let r;
    try {
      r = await this.conn.request('subscribe', { session: s.id, stream: 'view' });
    } catch (err) {
      const reason = /** @type {any} */ (err)?.reason;
      if (reason === 'session_read_only') return this.readOnly(s, /** @type {any} */ (err));
      if (reason === 'session_unavailable') return this.unavailable(s, /** @type {any} */ (err));
      throw err;
    }
    s.unavailable = null;
    s.tries = 0;
    // 订阅的最新一页碰到坏行的也带 `broken`（核心 YC-6）：同 `session_read_only`，只读地看
    s.broken = r?.broken ? { segment: typeof r.broken.segment === 'string' ? r.broken.segment : null, line: typeof r.broken.line === 'number' ? r.broken.line : null, message: '' } : null;
    s.view.reset(r);
    this.syncKids(s.id, s.view.status?.jobs);
    s.first = s.view.first;
    s.more = s.view.more;
    s.limits = r.limits ?? s.limits ?? {};
    s.model = r.status?.model ?? r.model ?? null;
    s.todos = r.status?.todos ?? r.todos ?? [];
    s.base = { upto: r.last ?? 0, usage: r.usage ?? null, permission: r.permission ?? null, jobs: r.jobs ?? null, workspace: r.workspace ?? null,
      // 这个会话自己的默认工作区（核心 5-14 中：没选目录的会话一个会话一个子目录）：`cwd` 和它一样的写「默认工作区」
      defaultWorkspace: typeof r.default_workspace === 'string' ? r.default_workspace : null,
      // 这时压缩有没有东西可压（核心 86097c26：判法同 `session.compact` 回不回 `nothing_to_compact`；旧核心没有是 `null`）
      compactable: typeof r.compactable === 'boolean' ? r.compactable : null };
  }

  /**
   * 开一个会话，排在最前面（蓝图 `web.md`「连核心」第 5 条：第一句话发出去时才开）。`model` 是还没开时在换模型的菜单里选的引用。
   *
   * # Errors
   * 核心拒绝时抛出来。
   */
  async create(cwd, model = null, persona = null, preset = null, project = null) {
    // 还没开的新会话里选过模型（核心施工 8-8）、人格（P-1）、预设（P-2）的，开的时候带上；不写的核心照默认（预设的默认人格、配置项）。
    // 人格是 `false` 的是明着不用人格，发 `null`（核心：不看预设、默认人格；2026-10-08 项目主人：人格可以留空）。预设是 `false` 的是「无工具」，也发 `null`（核心 P-16 下）。
    // 目录太宽的核心照用，回应带 `wide`（核心 5-14 起不看 `chosen`、照收不切，2026-11-13 审计：没发版前去掉旧格，头不再发）
    // 在项目里开的带 `project`（核心 H-2）：没写的人格、预设核心照项目的
    const who = persona === false ? { persona: null } : persona ? { persona } : {};
    const { session, wide, cwd: used } = await this.conn.request('session.create', {
      cwd, ...(model ? { model } : {}), ...who, ...(preset === false ? { preset: null } : preset ? { preset } : {}), ...(project ? { project } : {}),
    });
    /** 刚开的这个会话的目录太宽（照人选的用着）：外面照它提醒一句 */
    this.createdWide = wide === true ? session : null;
    /** 刚开的这个会话实际在哪干活（核心 WN-1：选的目录太宽、核心改用别处的，回应写实际的），外面照它和选的比 */
    this.createdCwd = typeof used === 'string' ? used : null;
    // 推送还没到时先记上，左栏当场有它
    // 没选目录的核心另给这个会话一个子目录（核心 5-14 上），照回应的记
    this.index.seed(session, { cwd: typeof used === 'string' ? used : cwd, ...(project ? { project } : {}) });
    await this.load(session);
    this.changed();
    return session;
  }

  /** 要删这个会话了（`on` 为 false 是没删成）：这期间推来的 `resync` 不去补（它是因为删才停的）。 */
  leaving(id, on = true) {
    const s = this.sessions.get(id);
    if (s) s.gone = on;
  }

  /** 删了的会话：从表里拿掉，不再列。 */
  drop(id) {
    clearTimeout(this.sessions.get(id)?.retry);
    this.sessions.delete(id);
    this.syncKids(id, null);
    this.extra.delete(id);
    this.unread.delete(id);
    this.changed();
  }

  /** 说一句话；`extra` 是跟着发的（附件 `{attachments}`、在哪个目录干活 `{cwd}`），合进参数；交回核心的回应（`cwd` 是实际在哪干活）。 */
  send(id, text, extra = {}) { return this.conn.request('session.send', { session: id, text, ...extra }); }

  /**
   * 左栏的一项：标题、置顶、最近活动、哪儿开的照会话表（没标题的照 `preview`，整个会话的第一句话）；在不在跑读进来了的照会话状态，没读的照会话表。
   * @param {string} id
   */
  summary(id) {
    const s = this.sessions.get(id);
    const e = this.index.get(id);
    const listed = Date.parse(e?.last_active ?? '');
    const state = s?.view.status?.state;
    // 人最后一次发话（核心 SX-1）：左栏照它排，切进去不挪（`spokenAt`）
    const spoken = spokenOf(e);
    // 标题：会话表的；场所会话不在会话表里（核心 VW-2），照会话状态的 `title`（订阅回应带，换了推一份新的）
    const titled = typeof s?.view.status?.title === 'string' && s.view.status.title ? s.view.status.title : null;
    return { session: id, title: e?.title ?? titled ?? e?.preview ?? null, running: state ? state !== 'idle' : !!e?.busy,
      // 在等人确认、回答（核心 SL-1：会话表的 `waiting`；读进来了的照会话状态）
      waiting: state ? state === 'waiting' : e?.waiting === true, created: null, pinned: !!e?.pinned, active: Number.isNaN(listed) ? null : listed, spoken, unread: this.unread.has(id), project: e?.project ?? null,
      // 哪儿开的（核心 8-33 四补：终端集成开的是 `terminal`，左栏单开一栏）
      origin: e?.origin ?? null,
      // 软件包列出的场所会话（核心 VL-1）：列它的包的编号，左栏一个包一组、只能看；本机会话是 `null`
      listed_by: listedBy(e),
      // 主人本人的那个场所会话（核心 VL-1 的 `operable: true`）：照普通会话操作，只是分在包那一组
      operable: e?.operable === true,
      // 分叉出来的子代理（核心照 A-F 给会话表那一行加 `forked: true`；没有这一格的照普通子代理）
      forked: e?.forked === true,
      // 导进来的只读存档（核心 SE-1 下的 `archived: true`，W-1094）：「会话」那一栏排在最后一段「存档」
      archived: e?.archived === true };
  }

  /**
   * 一个还没读的会话：读进来、订阅上。子代理的（挂在派它的会话下面）不进会话表的顶层；`listed` 的（全部会话那一页开的老会话）
   * 进，排在最后。读过的不再读。
   */
  async ensure(id, listed = false) {
    if (listed) this.extra.add(id);
    const had = this.sessions.get(id);
    if (had) {
      // 这一刻读不了、自己试完了的：再点开的照头一次再来
      if (had.unavailable && !had.retry) {
        had.tries = 0;
        await this.catchUp(had);
      } else if (listed) this.changed();
      return;
    }
    await this.load(id);
    this.changed();
  }

  /** 看这个会话：没看过的记号去掉，告诉核心。 */
  view(id) {
    this.viewing = id;
    if (id) this.unread.delete(id);
    this.tell();
    this.changed();
  }

  /**
   * 告诉核心这一页开着哪个会话（蓝图 `web.md`「连核心」第 3b 条，核心 HV-1 `session.viewing`：几个头同时开着时后台通知只由开着
   * 它的那个头出）：变了才说，`again` 的（刚连上、重连以后）照样说；不是核心的会话（样张）说 `null`。旧核心不认的不报错。
   * @param {boolean} [again]
   */
  tell(again = false) {
    const session = this.viewing && SESSION_ID.test(this.viewing) ? this.viewing : null;
    if (!again && session === this.told) return;
    this.told = session;
    this.conn.request('session.viewing', { session }).catch(() => {});
  }

  push(method, p) {
    const s = p?.session ? this.sessions.get(p.session) : null;
    if (!s) return;
    if (method === 'resync') {
      if (s.gone) return;
      this.catchUp(s).catch((err) => console.error(`会话 ${s.id} 掉队以后补不上：${err.message}`));
      return;
    }
    if (!VIEW_PUSHES.has(method)) return;
    this.viewPush(s, method, p);
    this.changed();
  }

  /**
   * 视图流的一条推送：照它改手里的条目；会话状态换了的，待办、模型跟着换，一轮做完了、你没在看的记成没看过；排着的话被退回的
   * （`withdrawn`）告诉界面放回输入框。
   * @param {Session} s @param {string} method @param {any} p
   */
  viewPush(s, method, p) {
    const log = s.view;
    const was = log.status?.state ?? 'idle';
    /** 这一下之前就在等的（照工具调用的编号）：新冒出来的才算她在问、要人确认 */
    const waited = new Set((log.status?.waiting ?? []).map((/** @type {any} */ w) => w.call));
    const wasPreparing = !!log.status?.preparing;
    if (method === 'view.update' && p.entry?.withdrawn && !log.list.find((e) => e.id === p.entry.id)?.withdrawn) this.withdrawn(s.id, p.entry.text ?? '');
    // 新来的语音（手里没有的 `view.add`）：读进来、重新订阅换上的老条目不走这里，不会再放一遍
    const fresh = method === 'view.add' && p.entry?.kind === 'voice' && log.at(p.entry.id) < 0;
    log.apply(method, p);
    if (fresh && autoplays(p.entry, { mine: (id) => !!this.conn.mine?.(id), viewing: s.id === this.viewing })) this.voiced(s.id, p.entry);
    if (method !== 'view.status') return;
    const status = log.status ?? {};
    this.syncKids(s.id, status.jobs);
    // 待办：全做完了、清空了待办那一块当场收（2026-10-17 项目主人在终端定的），清空前那一份（`todos_done`）不用
    s.todos = status.todos ?? [];
    if (status.model) s.model = status.model;
    if (was !== 'idle' && status.state === 'idle' && s.id !== this.viewing) this.unread.add(s.id);
    if (!wasPreparing && status.preparing) this.preparing(s.id);
    // 要人留意的：重新订阅换上的那一份不走这里（`subscribeView`），读进来、重连时不会把旧的再报一遍
    if (was !== 'idle' && status.state === 'idle') this.notice(s.id, 'done', null);
    for (const w of status.waiting ?? []) if (!waited.has(w.call)) this.notice(s.id, w.what === 'approve' ? 'approve' : 'ask', w);
  }

  /** 听要人留意的；交回怎么不听。 @param {(session: string, what: 'done'|'ask'|'approve', detail: any) => void} fn */
  onAttention(fn) {
    this.attention.add(fn);
    return () => { this.attention.delete(fn); };
  }

  /** 告诉听着的（一个出了错不影响别的）。 @param {string} id @param {'done'|'ask'|'approve'} what @param {any} detail */
  notice(id, what, detail) {
    for (const fn of this.attention) {
      try {
        fn(id, what, detail);
      } catch (err) {
        console.error(`要人留意的那一下出了错：${/** @type {Error} */ (err).message}`);
      }
    }
  }

  /**
   * 断了又连上了（蓝图 `web.md`「连核心」第 1 条）：读进来了的会话一个个重新订阅（和掉了队一样）；会话表重新订阅，断着时别处开的、
   * 改的、删的照它跟上。单个会话补不上的跳过，原因记在控制台。
   */
  async resume() {
    for (const s of this.sessions.values()) {
      if (s.gone) continue;
      await this.catchUp(s).catch((err) => console.error(`会话 ${s.id} 重连以后补不上：${err.message}`));
    }
    await Promise.all([this.index.start(), this.projects.start()]);
    // 刚连上、重连以后（核心照连接记，断了就忘了）：告诉核心开着哪个
    this.tell(true);
    this.followParents();
    this.changed();
  }

  /**
   * 日志中间坏了一行（核心 YC-6 的 `session_read_only`：说话、订阅都拒，`data` 带 `segment`、`line`）：不订阅，照 `view.page` 读坏行以前的最新一页
   * （回应带 `broken`），只读地看；往上翻照常。界面照 `broken` 锁住输入框、写核心那一句（W-1138）。
   * @param {Session} s @param {any} err
   */
  async readOnly(s, err) {
    const page = await this.conn.request('view.page', { session: s.id, view: true });
    const at = page?.broken ?? err?.data ?? {};
    s.unavailable = null;
    s.broken = { segment: typeof at.segment === 'string' ? at.segment : null, line: typeof at.line === 'number' ? at.line : null, message: err?.message ?? '' };
    s.view.reset(page);
    this.syncKids(s.id, s.view.status?.jobs);
    s.first = s.view.first;
    s.more = s.view.more;
  }

  /**
   * 这一刻读不了（核心 YC-2 的 `session_unavailable`）：一时的错，会话照常列着、不当成坏了；记下核心那一句，照 [`UNAVAILABLE_RETRY_MS`] 过一会儿
   * 再订阅一次，订上了就好了（W-1138）。
   * @param {Session} s @param {any} err
   */
  unavailable(s, err) {
    s.unavailable = { message: err?.message ?? '' };
    const tries = s.tries ?? 0;
    if (s.retry || tries >= UNAVAILABLE_RETRY_MS.length) return;
    s.retry = /** @type {any} */ (setTimeout(() => {
      s.retry = 0;
      s.tries = tries + 1;
      if (s.gone || this.sessions.get(s.id) !== s) return;
      this.catchUp(s).catch((e) => console.error(`会话 ${s.id} 再订阅不上：${e.message}`));
    }, UNAVAILABLE_RETRY_MS[tries]));
  }

  /**
   * 说话时核心回了 `session_read_only`（订阅时还好、后来坏的这种）：照只读的再读一遍。
   * @param {string} id @param {any} err
   */
  markReadOnly(id, err) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.readOnly(s, err).then(() => this.changed(), (e) => console.error(`会话 ${id} 读不了：${e.message}`));
  }

  /** 掉了队、断线重连：重新订阅视图流，换上最新的一页（`04-核心协议.md` 第七节）。 @param {Session} s */
  async catchUp(s) {
    await this.subscribeView(s);
    this.changed();
  }
}
