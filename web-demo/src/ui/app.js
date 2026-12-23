// @ts-check
//! 整个页面：左栏、对话区、输入框这一块（蓝图 `web.md`「整页」）。状态只有几样：看哪个会话（没有的是一个还没开的
//! 新会话）、左栏收没收起、窄屏上左栏开没开、还没开的新会话上点过的权限级别。收起是这个终端的状态，按账号记在这台设备上
//! （内核的 `storage`，蓝图 `web/architecture.md`「多用户、多终端」；照旧版 `app.js:1130-1155`）。
//!
//! 权限级别点一下换下一级（照 TUI 的 Tab）：发 `session.set_permission_level`，画的是核心记下的
//! （`session.policy_changed`）。还没开的新会话先记着，开了会话、说第一句话之前发给核心（蓝图「框下面那一行」）。
//!
//! 输入框上面的一叠（蓝图 `web.md`「命令列表」「待办」「运行状态行」）：命令列表归输入框，执行交给 `ui/commands.js`；
//! 待办、运行状态行是软件包（`todo`、`pulse`），挂进 `composer.above`：待办照事件 `session.opened`、`view.changed` 画，运行状态行照内核
//! 由 `view.changed` 算出的 `status.changed` 画（`kernel/run-status.js`）。
//! 框里的附件是软件包（`attachments`），挂进 `composer.plus`（`+` 菜单里的「添加文件」）、`composer.head`、`composer.payload`（蓝图「附件」）。

import { echoFor, withEcho } from '../model/echo.js';
import { h, icon } from './dom.js';
import { show } from '../lib/motion.js';
import { mountList, mountSingle } from '../lib/mount.js';
import { res, t } from '../util/res.js';
import { Sidebar } from './sidebar.js';
import { Chat } from './chat.js';
import { Composer } from './composer.js';
import { Artifacts } from './artifacts.js';
import { runCommand, runUnlisted, refusalText, redo, copyTurn, turnText, Commands, revertLatest } from './commands.js';
import { coreSpecs, interjects } from '../model/commands.js';
import { readSkills } from '../model/skills.js';
import { rank, byActivity, openAtStart } from '../model/session.js';
import { lockedArchive, lockedListed, ownRows } from '../model/listed.js';
import { STYLE_KEYS, timelineStyle } from '../model/timeline-style.js';
import { ChatWidth } from './chat-width.js';
import { SideColumn } from './side.js';
import { SidebarWidth } from './sidebar-width.js';
import { statusFooter, levelLabel, nextLevel, levelParams, previewRing, defaultLevelFromConfig } from '../model/footer.js';
import { watchOnly } from '../model/watch.js';
import { localPath, movedFrom } from '../model/paths.js';
import { fileOpener } from '../lib/open-file.js';
import { useOpener } from '../core/host.js';
import { PathLinks } from './path-links.js';
import { itemsOf, levelOf } from '../model/entries.js';
import { statusRows } from '../model/status.js';
import { compactingOf, lastTurn, turnEnded, untouchedTurnOf } from '../model/view-state.js';
import { copy } from '../markdown/build.js';
import { childrenFromStatus, runningDeepStatus, realTitle } from '../lib/jobs.js';
import { agentLabel } from '../model/notes.js';
import { SessionsPage } from './sessions-page.js';
import { listFiles } from '../core/files.js';
import { footerOf, footerLabel, modelLogo, effortLevels, effortLabel, effortOf, effortChange, defaultModelChange } from '../model/model-menu.js';
import { Crumbs, BackButton } from './crumbs.js';
import { pathOf, resolveParent } from '../model/tree.js';
import { draftOf, colorOf } from '../model/project.js';
import { emptySession } from '../core/store.js';
import { upload } from '../lib/upload.js';
import { importDone, importRefusal } from '../model/session-import.js';
import { localeOf } from '../model/session-export.js';
import { restBefore } from '../model/pace.js';
import { Desks } from '../model/desk.js';
import { openExport } from './export-dialog.js';
import { StoppedCard } from './stopped-card.js';
import { followVisible, onSwipe, focusOnOpen } from '../lib/touch.js';
import { playVoice } from './voice.js';

/** 有会话在回答时，正文以外顺带跟着变的最多多久画一次（毫秒，`coolDue`）：一秒五次，看着连续，省下大半的重画 */
const COOL_MS = 200;
/** 皮肤样张的会话编号：只在这一页（核心那边没有这个会话） */
const GALLERY = 'gallery:skin';
/** @param {string} id */
const isGallery = (id) => id === GALLERY;

/** 输入历史记在这台设备上的名字（蓝图「输入历史」第 1 条；内核的 `storage` 会带上账号） */
const HISTORY = 'input_history';
/** 左栏收没收，记在这台设备上的名字（内核的 `storage` 会带上账号） */
const COLLAPSED = 'sidebar_collapsed';
/** 跳转条往前读到一句时一页读几轮（`view.page` 最多 50）：往上滚着读的照核心的默认 */
const REACH_TURNS = 50;

export class App {
  /**
   * @param {import('../core/store.js').Store} store
   * @param {import('../core/connection.js').Connection} conn
   * @param {{cwd: string|null, home: string|null, platform?: string|null, account?: string, accounts?: any}} info 服务 `host`：新会话在哪个目录里干活（账号的工作区，握手回应的 `host.workspace`）、家目录、登录成的账号
   * @param {any} ctx 软件包 `app` 的上下文：声明挂载位、画挂进来的东西（蓝图 `web/architecture.md`）
   * @param {() => any} lightbox 交回现在的灯箱（软件包 lightbox；没装是 `undefined`）
   */
  constructor(store, conn, info, ctx, lightbox) {
    this.ctx = ctx;
    /** 软件包接进来的：挂载位、现在的灯箱（`rich.js` 的 `Ext`） */
    /** 正在看的会话能点名的技能（`command.catalog` 的 `skills`，W-1124）、问的是哪个会话（空会话是 `null`，还没问是 `undefined`）、名字（气泡里着色照它） */
    this.skills = /** @type {import('../model/skills.js').Skill[]} */ ([]);
    this.skillsFor = /** @type {string|null|undefined} */ (undefined);
    this.skillNames = /** @type {Set<string>} */ (new Set());
    this.ext = { slots: ctx.slots, lightbox, storage: ctx.storage, skills: () => this.skillNames, titleOf: (id) => this.titleOf(id), detail: (session, call) => this.callDetail(session, call), shownState: (session, s) => this.shownState(session, s), nested: (session, which, after) => this.nestedDetail(session, which, after), summary: (session, upto) => this.compactionSummary(session, upto), open: (/** @type {string} */ id) => this.open(id), platform: info.platform ?? null, paths: new PathLinks(/** @type {any} */ (info).files) };
    /** 一次调用改了什么（`view.detail`）：同一次调用的结果不会变，照「会话 调用」记着只问一次 @type {Map<string, Promise<any>>} */
    this.details = new Map();
    /** 展示过的文件还读不读得到（`shownState`） @type {Map<string, Promise<string|null>>} */
    this.shownStates = new Map();
    this.store = store;
    this.cwd = info.cwd;
    /** 家目录（`@` 选文件写路径照它写成 `~/…`） */
    this.home = info.home ?? null;
    this.home = info.home;
    /** 宿主的选文件、读字节（服务 `host` 的 `files`）：导入会话（W-1094）照它选包、分块传；没有的宿主不出「导入会话…」 */
    this.files = /** @type {any} */ (info).files ?? null;
    /** 打开、选中本机文件，复制路径（`lib/open-file.js`）：回答里的路径、时间线的差异、右侧边栏、会话信息卡都用这一个 */
    this.opener = fileOpener({
      files: this.files,
      resolve: (path) => localPath(path, { home: this.home, cwd: this.workdir(), platform: info.platform ?? null }),
      copy: (path) => copy(path, (said, good) => this.composer.say(good ? t('files.path_copied', { path }) : said, good)),
      say: (text, good) => this.composer.say(text, good),
      t,
    });
    useOpener(this.opener);
    this.current = /** @type {string|null} */ (null);
    /** 各会话框里没发的那一份（W-1137，`model/desk.js`） */
    this.desks = new Desks();
    /** 还没开的新会话上点过的权限级别；`null` 是没点过（核心开出来是什么就是什么）。 */
    this.pendingLevel = /** @type {string|null} */ (null);
    /** 核心配置 `permission.start_read_only` 决定的新会话默认权限级别（没读到之前照 `full`）。 */
    this.defaultLevel = /** @type {string} */ ('full');
    /** 问 `permission.start_read_only` 的序号：后发的盖过先发的，旧回应不倒灌。 */
    this.defaultLevelSeq = 0;
    /**
     * 刚按了发送、核心还没把这一句交回来的（`model/echo.js`）：先画在正文末尾，核心交回来了换成真的那一条（2026-12-02 主人：回车以后先空等
     * 一会儿、自己那句才出现）。`session` 是 `null` 的是还没开出来的新会话。
     * @type {import('../model/echo.js').Echo|null}
     */
    this.echo = null;
    /** 还没开的新会话里选的模型（换模型的菜单、`/model`）：开会话时带上 */
    this.pendingModel = /** @type {string|null} */ (null);
    /** 新会话的上下文预览：照哪组人格、预设问的，问到的 */
    this.preview = /** @type {{sig: string, data: any}|null} */ (null);
    /** 还没开的新会话里选的人格、预设、工作区（软件包 `setup` 经服务 `chat` 改）：开会话时带上，没选的照默认 */
    // 人格 `null` 是没选（照默认的），`false` 是明着不用人格；`project` 是在哪个项目里新建的（蓝图「会话整理和项目」第 9 条，开会话时带上）
    this.draft = /** @type {{persona: string|false|null, preset: string|false|null, cwd: string|null, project: string|null}} */ ({ persona: null, preset: null, cwd: null, project: null });
    /** 会话用的人格画成什么样（名字、头像）：软件包 `setup` 经 `chat.look` 交来；没人交的照旧的一份（`resources/persona.json`） */
    this.looker = /** @type {((session: string|null) => import('./chat.js').Look|null|undefined)|null} */ (null);
    /** 上一次交给对话区、输入框的（一样的不再交） */
    this.lookSig = '';
    /** 会话 → 选过、还没生效的模型（下一轮才换）和那时开过几轮：开了新的一轮就照核心推的 */
    this.picked = /** @type {Map<string, {ref: string, turns: number}>} */ (new Map());
    /** 会话（新会话是空的）→ 模型 → 选过、还没生效的思考强度和那时开过几轮（核心施工 8-18：强度是这个会话里这一个模型的一格） */
    // 选了还没写好的思考强度（模型 → 档）：写好了重问 `model.list`，回来之前照它写
    this.pickedEffort = /** @type {Map<string, string|null>} */ (new Map());
    /** 上一次问到的 `model.list`：新会话框下面写默认的那一个；换模型的菜单每次打开再问一次 */
    this.models = /** @type {any} */ (null);
    /** 换级别的命令发出去了还没回应：这时候再点不算。 */
    this.switching = false;
    this.sidebar = new Sidebar({
      newSession: () => this.newSession(),
      open: (id) => this.open(id),
      // 左上角的头像：打开这个会话的人格的编辑页（软件包 setup 听这个事件，2026-10-10 项目主人）
      identity: () => this.ctx.emit('persona.open'),
      // 临时浮出来时点收起那个按钮是真展开（蓝图「左栏」的「临时浮出」）
      close: () => this.drawer(false),
      theme: () => this.ctx.theme?.toggle(),
      dark: () => !!this.ctx.theme?.dark(),
      copyId: (id) => copy(id, (text, good) => this.composer.say(text, good)),
      // 导出会话（W-1098）：开导出框，存档也能导
      exportSession: (id) => this.exportSession(id),
      notYet: (name) => this.composer.say(t('sidebar.not_yet', { name })),
      // 改名：空着的是去掉标题（回到照第一句话写）；改成了照推来的 session.meta_changed 画
      rename: async (id, title) => {
        const trimmed = title.trim();
        try {
          await this.store.conn.request('session.set_meta', { session: id, title: trimmed || null });
        } catch (err) {
          this.composer.say(refusalText(err));
        }
      },
      // 置顶、取消置顶（`session.set_meta` 的 `pinned`）：成了照推来的 session.meta_changed 画、重排
      pin: async (id, on) => {
        try {
          await this.store.conn.request('session.set_meta', { session: id, pinned: on });
        } catch (err) {
          this.composer.say(refusalText(err));
        }
      },
      // 移进、移出项目（核心 H-2：`project` 是编号移进去、`null` 移出来），拖进项目时一起取消置顶
      place: async (id, patch) => {
        if (!Object.keys(patch).length) return;
        try {
          await this.store.conn.request('session.set_meta', { session: id, ...patch });
        } catch (err) {
          this.composer.say(refusalText(err));
        }
      },
      projects: () => ({ supported: this.store.projects.supported, list: this.store.projects.list }),
      // 全部会话的「项目」那一页、一个项目的页（占对话区那一块）
      // 窄屏的抽屉：进了那一页就收起，不然还盖在上面（2026-11-11 手机上点「全部会话」页面换了、抽屉不走）
      viewProjects: () => { this.drawer(false); this.sessionsPage.open('projects'); },
      openProject: (id) => { this.drawer(false); this.sessionsPage.openProject(id); },
      // 新建项目、项目设置：窗口由软件包 setup 画（人格、预设、工作区的下拉照它的）
      editProject: (id) => this.ctx.emit('project.edit', { project: id ? this.store.projects.get(id) : null, count: this.store.projects.list.length }),
      newIn: (id) => this.newIn(id),
      deleteProject: (id) => this.deleteProject(id),
      // 子代理的会话照它最上面的主会话算在哪个项目（正在看的在里面的项目展开）
      parentOf: (id) => this.parentOf(id),
      // 收起了哪几栏：记在这台设备上（按账号分开，内核的 `storage`）
      prefs: { get: (key, fallback) => ctx.storage.get(key, fallback), set: (key, value) => ctx.storage.set(key, value) },
      dropped: (id) => {
        // 它下面的子代理的会话跟着它一起没了（核心删父会话连子会话一起挪进回收处）
        const kids = this.descendants(id);
        if (kids.includes(this.current ?? '')) this.current = id;
        for (const kid of kids) this.store.drop(kid);
        this.store.drop(id);
        // 删掉的会话：框里记着的那一份不要了
        for (const gone of [id, ...kids]) this.desks.drop(gone);
        // 正在看的被删了：开会话表里下一个还在的（一起删的几个里还没收完的跳过）
        if (this.current === id) this.open(byActivity(this.summaries()).find((x) => !this.store.sessions.get(x)?.gone) ?? null);
      },
      // 全部会话那一页（头上交互区的「全部会话」）
      viewAll: () => { this.drawer(false); this.sessionsPage.open(); },
      // 「会话」那一栏的「显示更多」：还有几个没列进左栏、再多列几个（分段加载）
      unlisted: () => this.store.unlisted(),
      listMore: (count) => this.store.listMore(count),
      listReset: () => this.store.listReset(),
      // 挂在一个会话下面的子代理（左栏的树）：标题照派它时的；子会话自己改过标题的照它
      kids: (id) => this.kids(id),
      // 左栏露出来的子代理：读进它们的会话（才知道下面还挂了几个）
      shown: (ids) => { for (const id of ids) if (!this.store.sessions.has(id)) this.store.ensure(id).catch(() => {}); },
      // 删（一个、几个）：照先后一个个删，交回删成的；没删成的提示一句（一个的照原因码，几个的写几个没删）
      removeMany: async (ids) => {
        const done = [];
        const failed = [];
        for (const id of ids) {
          // 它和它下面的子代理的会话：这期间推来的掉队不去补（是因为删才停的）
          for (const kid of [id, ...this.descendants(id)]) this.store.leaving(kid);
          try {
            await this.store.conn.request('session.delete', { session: id });
            done.push(id);
          } catch (err) {
            for (const kid of [id, ...this.descendants(id)]) this.store.leaving(kid, false);
            failed.push(err);
          }
        }
        if (failed.length === 1 && ids.length === 1) this.composer.say(refusalText(failed[0]));
        else if (failed.length) this.composer.say(t('sidebar.bulk_failed', { count: failed.length, reason: refusalText(failed[0]) }));
        return done;
      },
    });
    // Markdown 的代码块照语言分派给挂进来的包（mermaid 这类）；挂的变了，回答整个重画
    ctx.slots.declare('markdown.code', 'keyed');
    this.chat = new Chat(this.home, { say: (text, good) => this.composer.say(text, good) }, {
      copy: (text) => copy(text, (said, good) => this.composer.say(said, good)),
      copyTurn: (turn) => copyTurn(this, turn),
      edit: (text) => redo(this, text),
      redo: () => redo(this, null),
      // 打断那一轮后面那一句：打开后台任务的浮层（软件包 jobs 听这个事件）
      openJobs: () => this.ctx.emit('jobs.open'),
      openSession: (id) => this.open(id),
      // 她 show 过的那一样在右栏打开（正文里的卡片、灯箱里的「在右栏打开」）
      reveal: (path) => this.artifacts.reveal(path),
      // 只给路径的附件点了（蓝图「附件」第 10 条）：在这台电脑的文件管理器里选中它
      revealFile: (path) => void this.opener.reveal(path),
      // 收尾那一行复制、重做中间软件包挂的按钮（挂载位 `turn.actions`：`render({turn, session})` 交一个节点，朗读这类，W-1128）
      turnTools: (turn) => ctx.slots.list('turn.actions').flatMap((/** @type {any} */ e) => {
        try {
          const node = e.render?.({ turn, session: this.current });
          return node ? [node] : [];
        } catch (err) {
          console.error(`收尾那一行的按钮画不出来（${e.id}）：${/** @type {any} */ (err)?.message}`);
          return [];
        }
      }),
    }, this.ext);
    ctx.slots.watch('markdown.code', () => this.chat.redraw());
    ctx.slots.declare('turn.actions', 'list');
    ctx.slots.watch('turn.actions', () => this.chat.redraw());
    // 正文里交给软件包画的条目（确认和提问了结以后留的，按 `asking`）；挂的变了，正文重画
    ctx.slots.declare('chat.item', 'keyed');
    ctx.slots.watch('chat.item', () => this.chat.redraw());
    /** 斜杠命令：出厂的一份加软件包登记的（服务 `commands`）；成员改不了界面语言，不列 `/language`（蓝图「连核心」第 1 条「成员」那一款） */
    this.commands = new Commands(res.commands.commands);
    this.composer = new Composer({
      send: (text, extra) => this.send(text, extra),
      interrupt: () => this.interrupt(),
      interject: (sent) => this.interject(sent),
      cycleLevel: () => this.cycleLevel(),
      command: (spec, words) => runCommand(this, spec, words),
      // `/status` 里点会话 ID：复制，输入框上面说一句
      copyText: (text) => copy(text, (said, good) => this.composer.say(said, good)),
      // 列表里没有的命令：开着的会话里交核心认，核心不认、带着字的交回 'talk' 照话发
      unlisted: (name, words, opens) => runUnlisted(this, name, words, opens),
      // 命令列表开了：照正在看的会话重问核心认哪些（预设、记忆开关换了，下一次打开就是新的）
      commandsOpened: () => this.refreshCommands(),
      // 空会话里核心认、要等会话的命令名（打了不当话发）
      laterCommands: () => this.commands.later,
      // `/help`：核心认的全部（不照会话筛）
      allCommands: async () => this.commands.listWith(coreSpecs((await this.store.conn.request('command.catalog', {}))?.commands ?? [])),
      // 输入历史：记在这台设备上、按账号分开（内核的 `storage`）；读到坏的丢掉
      history: {
        load: () => [].concat(ctx.storage.get(HISTORY, [])).filter((x) => typeof x?.text === 'string' && typeof x?.at === 'number'),
        save: (items) => ctx.storage.set(HISTORY, items),
      },
      session: () => this.current,
      // `$` 点名技能（W-1124）：问过这个会话的照记着的，没问过的先问
      skills: () => (this.skillsFor === this.current ? Promise.resolve(this.skills) : this.refreshCommands().then(() => this.skills)),
      // 上下文明细、累计按用途的浮窗问核心（蓝图「上下文明细、累计按用途」）
      request: (method, params) => this.store.conn.request(method, params),
      preview: () => this.previewParams(),
      // 累计浮窗的「在用量页看」：用量页（软件包 `usage`）听这一声，开设置、弹这个会话的细则
      openUsage: (session) => this.ctx.emit('usage.show', { session }),
      // 用量那一格卡住时的「压缩」：同 `/compact`（出错照斜杠命令的规矩写一句，蓝图「框下面那一行的数」的「用量那一格」）
      compact: () => {
        const spec = this.commands.list().find((x) => x.name === 'compact');
        if (spec) runCommand(this, spec, null);
      },
      // 换模型的菜单（蓝图「换模型的菜单」）：每次打开问一次 `model.list`；选了下一轮生效
      // 会话列表（`/sessions`，蓝图「会话列表」）：全部顶层会话照会话表；在不在跑、看没看过：读过日志的照日志，没读过的照会话表
      sessions: {
        rows: async () => this.store.index.all().filter((s) => !s.oneshot && !s.parent).map((s) => {
          const it = this.store.summary(s.session);
          return { session: s.session, title: this.titleOf(s.session), pinned: it.pinned, active: it.active, spoken: it.spoken };
        }),
        current: () => this.current,
        live: (/** @type {string} */ id) => {
          const it = this.store.summary(id);
          return { running: it.running, unread: it.unread };
        },
        choose: (/** @type {string} */ id) => this.open(id, true),
      },
      models: {
        load: () => this.loadModels(),
        cached: () => this.models,
        current: () => this.modelRef(),
        choose: (row) => this.setModel(row.ref),
        effort: () => {
          const ref = this.modelRef();
          const model = ref && !ref.startsWith('@') ? ref : null;
          return { model, levels: effortLevels(this.models, model), current: this.effortLevel() };
        },
        chooseEffort: (level) => this.setEffort(level),
        addProvider: () => this.ctx.settings?.open?.('models'),
      },
      // `@` 选文件（蓝图「`@` 选文件」）：问核心列、找（`fs.list`、`fs.find`，核心施工 W-2），照这个会话的工作目录
      // 新会话没选工作区：它自己的工作区开会话时才建，还是空的，不列；账号工作区那一层里是别的会话各自的目录（2026-11-30 检查：打 `@`
      // 列出了别的会话的工作区）。写了绝对路径（`@/…`、`@~/…`）的照常列
      files: (plan, fresh, onUpdate, stale) => {
        const cwd = this.current ? this.workdir() : this.draft.cwd ?? null;
        const absolute = plan.mode === 'dir' && /^(~|\/|[A-Za-z]:)/.test(plan.dir);
        if (!cwd && !absolute) return Promise.resolve({ items: [], partial: false, layer: plan.mode === 'dir' });
        return listFiles(this.store.conn, cwd ?? this.cwd, plan, fresh, onUpdate, stale);
      },
      where: () => ({ cwd: this.workdir(), home: this.home }),
    }, () => this.commands.list(), () => ctx.slots.list('composer.payload'));
    // 框里：下面一排左边的按钮、发送左边挨着的（语音的麦克风）、写字的地方上面一排（附件这类软件包画）；跟着话一起发的不画，发的时候交出来。
    // `+` 的菜单（`composer.plus`，2026-12-07）挂的是数据 `{id, label, icon?, run}`（同 `sidebar.more`），框画成菜单项
    const failedSlot = (owner, reason) => h('div.slot-failed', t('slot_failed', { owner, reason }));
    ctx.slots.declare('composer.bar', 'list');
    ctx.slots.declare('composer.plus', 'list');
    ctx.slots.declare('composer.send_side', 'list');
    ctx.slots.declare('composer.head', 'list');
    ctx.slots.declare('composer.payload', 'list');
    ctx.slots.declare('composer.footer', 'list');
    ctx.slots.declare('composer.float', 'list');
    ctx.slots.declare('composer.takeover', 'list');
    ctx.effect(() => mountList(this.composer.tools, ctx.slots, 'composer.bar', failedSlot));
    ctx.effect(() => {
      const sync = () => this.composer.setPlus(ctx.slots.list('composer.plus'));
      sync();
      return ctx.slots.watch('composer.plus', sync);
    });
    ctx.effect(() => mountList(this.composer.sendSide, ctx.slots, 'composer.send_side', failedSlot));
    ctx.effect(() => mountList(this.composer.head, ctx.slots, 'composer.head', failedSlot));
    ctx.effect(() => mountList(this.composer.middle, ctx.slots, 'composer.footer', failedSlot));
    ctx.effect(() => mountList(this.composer.float, ctx.slots, 'composer.float', failedSlot));
    ctx.effect(() => mountList(this.composer.takeoverEl, ctx.slots, 'composer.takeover', failedSlot));
    ctx.effect(() => ctx.slots.watch('composer.payload', () => this.composer.syncButton()));
    // 左栏底下一行靠右、换主题按钮左边的按钮（设置页这类软件包画，蓝图「左栏」的「底下一行」）
    // 左栏底下最左边当前账号的头像：直接连网页软件、知道是哪个账号的才画（蓝图「连核心」第 1 条「选择账号」）
    ctx.slots.declare('sidebar.actions', 'list');
    ctx.effect(() => mountList(this.sidebar.actions, ctx.slots, 'sidebar.actions', failedSlot));
    // 左上角人格的头像、名字那一块（蓝图「左栏」第 1 条，2026-11-02 外观包要的，项目主人：头像和名字也是主题能改的，可以藏掉）：
    // 有包挂了整块顶替，交 null 是藏掉；拿掉了照原来的画
    // 左栏「更多」（W-1071）：软件包挂入口 `{id, label, icon?, run}`，左栏画成菜单
    ctx.slots.declare('sidebar.more', 'list');
    ctx.effect(() => {
      const sync = () => this.sidebar.setMore(ctx.slots.list('sidebar.more'));
      sync();
      return ctx.slots.watch('sidebar.more', sync);
    });
    ctx.slots.declare('sidebar.brand', 'single');
    ctx.effect(() => mountSingle(this.sidebar.brandBox, ctx.slots, 'sidebar.brand', failedSlot, (on) => { this.sidebar.identity.hidden = on; }));
    // 框上面的一叠：挂进 `composer.above` 的（待办这类软件包）在流里、占着地方，下面是运行状态行，再下面是框
    this.dockAbove = h('div.dock-above');
    this.composer.box.before(this.dockAbove);
    // 子代理的会话里：输入框正上方靠左回派它的那一层（蓝图「子代理的会话顶上那条路径」）
    this.back = new BackButton((id) => this.open(id));
    this.composer.box.before(this.back.el);
    ctx.slots.declare('composer.above', 'list');
    ctx.effect(() => mountList(this.dockAbove, ctx.slots, 'composer.above', failedSlot));
    // 子代理的会话顶上那条路径：点了回派它的那一层、进路径上的会话
    this.crumbs = new Crumbs((id) => this.open(id));
    this.scrim = h('button.page-scrim', { type: 'button', 'aria-label': t('sidebar.collapse'), onclick: () => this.drawer(false) });
    // 收起着时最左边那一条：指针进来左栏临时浮出来，离开了滑回去（蓝图「左栏」的「临时浮出」）
    const zone = h('div.sidebar-peek-zone', { style: `--peek-zone: ${res.layout.sidebar_peek.zone}px` });
    this.peekTimer = 0;
    // 左栏的开关（桌面）：只有这一个，钉在整页左上角、盖在左栏上面；收起、展开、浮出来都是它，不跟着左栏滑（2026-10-16 项目主人照 Claude：
    // 原来左栏里一个、对话区一个，动画里两个一起露出来）。收起着的点了是真展开（浮出来的时候也是）
    this.toggle = h('button.icon-button.sidebar-toggle', { type: 'button', onclick: () => { this.autoCollapsed = false; this.collapse(!this.root.classList.contains('is-sidebar-collapsed')); } }, icon('panel-left'));
    this.root = h('div.app-shell',
      this.scrim,
      zone,
      this.sidebar.el,
      this.toggle,
      this.stageEl = h('main.stage',
        h('div.stage-float',
          h('button.icon-button.mobile-menu-button', { type: 'button', title: t('sidebar.expand'), onclick: () => this.drawer(true) }, icon('panel-left'))),
        this.lostBar = h('div.bridge-lost', { hidden: true, role: 'alert' }, t('boot.lost')),
        // 对话区左上角浮着的一小条（挂载位 `stage.info`：软件包 `setup` 画标题）；看着子代理时前面接上面几层的小片（`crumbs`，CSS 排在最前）
        this.stageInfo = h('div.stage-info', this.crumbs.el),
        this.chat.el,
        this.stageRight = h('div.stage-right'),
        // 右上角的按钮（预览工作区的开关；以后看这个会话改了哪些文件的那一个也放这儿），和左上角的左栏开关对称
        this.stageTools = h('div.stage-tools'),
        this.composer.el,
        // 新会话的首页、输入框下面（挂载位 `stage.home`：扩展的界面块，软件包 `widgets`）；只在输入框居中的空会话里露（styles/chat.css）
        this.stageHome = h('div.stage-home')));
    // 对话那一列的宽能拖（蓝图「样子」三列那一条下面）：两边沿看不见的抓手
    this.chatWidth = new ChatWidth(this.stageEl, () => this.stageEl.querySelector('.chat-scroll > .timeline'), ctx.storage);
    // 左上角浮着的那一条露着没有、多高：露着时正文从它下面起、顶上淡出（`.has-info`、`--stage-info-h`，styles/chat.css）
    const infoSize = new ResizeObserver(() => {
      const tall = this.stageInfo.getBoundingClientRect().height;
      this.stageEl.classList.toggle('has-info', tall > 0);
      this.stageEl.style.setProperty('--stage-info-h', `${Math.round(tall)}px`);
    });
    infoSize.observe(this.stageInfo);
    // 开着的页面，桥重启过换了口令：不再白试重连，对话区顶上挂一条提示（蓝图「连核心」第 9 条）
    this.store.conn.onLost(() => show(this.lostBar));
    // 断了以后自己重连、核心是人停的（核心 CS-5）：正中一张「核心已停止」的卡，「启动」照常连；接上了收卡（蓝图「连核心」第 1 条，W-1210）
    const stopped = new StoppedCard(() => this.store.conn.start());
    this.root.append(stopped.el);
    this.store.conn.onStopped((message) => stopped.stopped(message));
    this.store.conn.onUnreached((message) => stopped.failed(message));
    this.store.conn.onRejoin(() => stopped.joined());
    // 全部会话：占对话区那一块（左栏「查看全部」、`/sessions`）
    this.sessionsPage = new SessionsPage({
      // 全部会话照会话表（核心推的跟着变）；标题、最近活动、在不在跑读进来了的照日志，没读的照会话表
      list: () => this.store.index.all(),
      titleOf: (id) => this.store.summary(id).title,
      active: (id) => this.store.summary(id).active,
      running: (id) => this.store.summary(id).running,
      unread: (id) => this.store.summary(id).unread,
      jobs: (id) => this.jobsDeep(id),
      agents: (id) => this.descendants(id).length,
      agentsRunning: (id) => this.descendants(id).filter((kid) => this.store.summary(kid).running).length,
      // 读进来的会话的上下文用量（同框下面那一行：`context.used`，窗口照 `context.window`、订阅回应的限额）
      context: (id) => {
        const s = this.store.sessions.get(id);
        const used = s?.view.status?.context?.used ?? 0;
        const window = s?.view.status?.context?.window ?? s?.limits?.window ?? null;
        return used > 0 ? { used, window: window || null } : null;
      },
      open: (id) => this.open(id, true),
      newSession: () => this.newSession(),
      newIn: (id) => this.newIn(id),
      editProject: (id) => this.sidebar.on.editProject(id),
      projects: () => ({ supported: this.store.projects.supported, list: this.store.projects.list }),
      color: (c) => colorOf(c, !!this.ctx.theme?.dark()),
      // 人格、预设的名字照软件包 setup 读到的列表（没装、没读到的写编号）
      personaName: (id) => this.ctx.personas?.personaName?.(id) ?? id,
      presetName: (id) => this.ctx.personas?.presetName?.(id) ?? id,
      defaultWorkdir: () => this.cwd ?? '',
      // 左栏头上的交互区：开着哪一页那一行亮着
      // 开着哪一页告诉别的包（右侧边栏照它让出来，2026-11-30）：`sessions`、`projects`，关了是 `null`
      page: (view) => {
        this.sidebar.setPage(view);
        this.ctx.publish('stage.page', { page: view ?? null });
        // 那一页盖着对话区时，底下的对话不画、不接焦点（`sessions.css`），关了照最新的画一次（2026-11-30 检查：底下照常画、Tab 进得去）
        const paged = !!view;
        if (this.root.classList.contains('is-paged') !== paged) {
          this.root.classList.toggle('is-paged', paged);
          if (!paged) this.schedule();
        }
      },
      removeMany: (ids) => this.sidebar.on.removeMany(ids),
      dropped: (id) => this.sidebar.on.dropped(id),
      // 导入会话（W-1094）：系统的选文件框只列 `.zip`、只选一个
      ...(this.files?.pick && this.files?.read ? {
        pickBundle: async () => (await this.files.pick({ accept: '.zip,application/zip', multiple: false }))?.[0] ?? null,
        importBundle: (ref) => this.importSession(ref),
      } : {}),
      notice: (text) => this.composer.say(text),
    });
    this.root.querySelector('.stage')?.append(this.sessionsPage.el);
    // 别处（终端、别的页面）删掉了读进来的会话：和这里删的一样收掉，正在看的换到下一个
    this.store.removed = (id) => this.sidebar.on.dropped(id);
    // 排着的话被退回了（视图流推到 `withdrawn`，打断时没听到的那几条）：正在看的会话的放回输入框（核心 `view.md`「种类」的 `user`）
    // 后台开始提前压缩了（核心 6-11 三补）：正在看的会话弹一句，正文里不画（2026-10-10 项目主人）
    this.store.preparing = (session) => { if (session === this.current) this.composer.say(t('notes.compaction_started')); };
    this.store.withdrawn = (id, text) => {
      if (id === this.current && text) this.composer.putBack(text);
    };
    // 她说出来的语音（核心 SD-1，W-1212）：这个页面上说的话开的一轮、开着的会话里没人开口的一轮，推来的当场放（`model/voice.js`）
    this.store.voiced = (session, entry) => playVoice(session, entry);
    // 对话区右边的挂载位：跳转条这类挂进来（软件包 rail）
    ctx.slots.declare('stage.right', 'list');
    // 正文末尾、最后一轮下面（确认和提问了结以后留的这类）
    ctx.slots.declare('chat.tail', 'list');
    ctx.effect(() => mountList(this.chat.tail, ctx.slots, 'chat.tail', failedSlot));
    ctx.effect(() => mountList(this.stageRight, ctx.slots, 'stage.right', failedSlot));
    ctx.slots.declare('stage.info', 'list');
    ctx.effect(() => mountList(this.stageInfo, ctx.slots, 'stage.info', failedSlot));
    this.root.classList.toggle('is-sidebar-collapsed', !!ctx.storage.get(COLLAPSED, false));
    // 按页读（核心 9-6 下）：往上滚到顶自动读更早的一页（2026-10-08 项目主人定）
    this.chat.el.addEventListener('scroll', () => this.maybeOlder(), { passive: true });
    this.menuButton = /** @type {HTMLElement} */ (this.root.querySelector('.mobile-menu-button'));
    this.titleToggle();
    for (const el of [zone, this.toggle, this.menuButton, this.sidebar.el]) {
      el.addEventListener('mouseenter', () => this.peek(true));
      el.addEventListener('mouseleave', () => this.peek(false));
    }
    // 预览工作区：右边一栏，开着时顶替会话概况；开关按钮在输入框右下角、发送的左边
    this.artifacts = new Artifacts(this.root, (text, good) => this.composer.say(text, good), () => this.schedule(), this.ext);
    this.root.append(this.artifacts.el);
    // 右上角那一排：软件包挂的按钮（挂载位 `stage.tools`，仪表盘的开关这类）排在预览工作区开关前面
    ctx.slots.declare('stage.tools', 'list');
    const tools = h('div.stage-tools-slot');
    this.stageTools.append(tools, this.artifacts.toggle);
    ctx.effect(() => mountList(tools, ctx.slots, 'stage.tools', failedSlot));
    // 右边那一栏给软件包用（服务 `side`，蓝图「仪表盘」）：和预览工作区互斥
    // 窄栏拖过的宽记在这台设备上；最宽到对话那一列只剩 `chat_min`（左栏开着的照它的宽算）
    this.side = new SideColumn(this.root, this.artifacts, () => this.fitArtifacts(), {
      storage: ctx.storage,
      room: () => {
        const scale = parseFloat(getComputedStyle(this.root).zoom) || 1;
        // 量出来的是屏幕上的像素，换成自己的 CSS 像素
        const left = this.root.classList.contains('is-sidebar-collapsed') ? 0 : (this.sidebar.el.getBoundingClientRect().width / scale) || 252;
        return innerWidth / scale - left - res.artifacts.chat_min;
      },
      // 左栏自己的宽（收起着也照它：收起只是滑出去，宽不变）
      base: () => (this.sidebar.el.getBoundingClientRect().width / (parseFloat(getComputedStyle(this.root).zoom) || 1)) || 252,
    });
    this.root.append(this.side.el);
    // 左栏右边沿拖着改宽、记在这台设备上（蓝图「整页」左栏的宽那一条）；拖完右栏照左栏的宽重算、放不放得下重看一次
    this.sidebarWidth = new SidebarWidth(this.root, this.sidebar.el, { storage: ctx.storage, changed: () => this.fitArtifacts() });
    this.artifacts.onTakeOver = () => this.side.yield();
    this.artifacts.alongside = () => this.side.fadeable();
    // 右栏开着、对话挤得不够时自动收起左栏，关上放回来（`fitArtifacts`）
    this.autoCollapsed = false;
    this.artifacts.onLayout = () => this.fitArtifacts();
    addEventListener('resize', () => this.fitArtifacts());
    // 新会话的首页（`stage.home`）、输入框下面那一行用量前面（`composer.status`）：扩展的界面块
    ctx.slots.declare('stage.home', 'list');
    ctx.effect(() => mountList(this.stageHome, ctx.slots, 'stage.home', failedSlot));
    ctx.slots.declare('composer.status', 'list');
    ctx.effect(() => mountList(this.composer.status, ctx.slots, 'composer.status', failedSlot));
    // 用量那一截要给它让地方：挂的变了重排一次
    ctx.slots.watch('composer.status', () => this.schedule());
    // 跳到底部（蓝图「输入框」）：正文离底部远了才露；点了回到最底下、接着跟着最新的
    const syncJump = () => this.composer.showJump(this.chat.distanceToBottom() > res.layout.jump_after);
    this.chat.el.addEventListener('scroll', syncJump, { passive: true });
    this.composer.onJump = () => {
      this.chat.reveal();
      syncJump();
    };
    this.syncJump = syncJump;
    conn.onStatus((s) => this.sidebar.setStatus(s));
    store.on(() => this.schedule());
    // 打断时她还没开始做事的那一轮：结束了就撤掉、把话放回框里（蓝图「按键」两下 `Esc`）
    store.on(() => this.takeBackIfEnded());
    addEventListener('resize', () => this.schedule());
    // 手机上输入法弹出来、收回去：整页照可见区域定高，输入框贴着输入法的上沿（蓝图「手机上」）；跟着最新的正文重新贴底
    followVisible(document.documentElement, () => { this.schedule(); this.syncJump?.(); });
    // 窄屏的抽屉：手指在左栏上往左划收起
    onSwipe(this.sidebar.el, 'left', () => this.drawer(false));
    ctx.on('theme.changed', () => this.sidebar.drawThemeButton());
    // 主题换了、它的样式刚读到（皮肤包每画一次叫一声）：框里字的大小、内边距可能变了，等这一帧排好再量一次高度
    ctx.on('skin.changed', () => requestAnimationFrame(() => this.composer.fit()));
    this.frame = 0;
    /** 歇着等下一次画的定时器、上一次画用了多久、什么时候画完的（`schedule`） */
    this.resting = 0;
    this.drawMs = 0;
    this.drawnAt = 0;
    /** 新会话说第一句时正在开的那个会话（`createSession`）：这期间再说的等它，不另开 @type {Promise<void>|null} */
    this.creating = null;
    /** 会话 → 照回应再画一次的回顾（`/recap` 回应里 `cached` 为真的，蓝图「回顾」第 3 条；只在这一页里） */
    this.recapsAgain = /** @type {Map<string, {after: string, text: string}[]>} */ (new Map());
    // 新会话框下面写默认的模型：起来时问一次（问不到的不写，菜单打开时再问）
    this.loadModels().catch(() => {});
    this.loadDefaultLevel().catch(() => {});
    // 时间线的样式先照出厂的定下来（读到核心配置以前画的也是这一种），再读核心配置
    this.timelineBase = { ...res.timeline, expand: { ...res.timeline.expand } };
    Object.assign(res.timeline, timelineStyle(this.timelineBase, null));
    this.loadTimelineStyle().catch(() => {});
    // 模型、供应商、池的配置变了（设置页、第一次引导、别的头、命令行改的）：重读模型列表，新会话框下面照新的默认写（2026-10-10 项目主人：
    // 引导里选了模型，框下面照旧写原来那个）
    this.store.conn.onPush((method, params) => {
      // 模型列表自己变了（核心 V-26：后台拉到的列表真变了才推，不带条目）：整份重问，换模型的菜单开着的当场照新的画
      if (method === 'models.changed') {
        this.loadModels().then((got) => this.composer.modelMenu.apply(got), () => {});
        return;
      }
      if (method !== 'config.changed') return;
      const keys = Object.keys(params?.keys ?? {});
      if (keys.some((k) => /^(models|providers|pools)\./.test(k))) this.loadModels().catch(() => {});
      if (keys.includes('permission.start_read_only')) this.loadDefaultLevel().catch(() => {});
      if (keys.some((k) => STYLE_KEYS.includes(k))) this.loadTimelineStyle().catch(() => {});
    });
  }

  /** @param {HTMLElement} el */
  mount(el) {
    el.replaceChildren(this.root);
    this.sidebar.setStatus('online');
    // 打开页面时进哪个会话照共用的 `ui.startup`（蓝图「连核心」第 4 条）：先是新会话，读到 `recent` 再换到最近的那个；
    // 这一会儿人已经动了（开了别的会话、打了字）的不换
    this.open(null);
    // 老核心上的成员读不了配置（Y-2下下上）：照新会话（`openAtStart`）
    void openAtStart({
      ask: () => this.store.conn.request('config.get', { keys: ['ui.startup'] }),
      rows: () => this.summaries(),
      idle: () => this.current === null && !this.composer.input.value,
      open: (id) => this.open(id),
    });
    this.composer.changed();
    this.composer.focus();
  }

  /** 回顾没有新内容（`cached`）：照回应在这一刻的末尾再画一次；同一处同一句不重复。 @param {string} session @param {string} text */
  recapAgain(session, text) {
    const s = this.store.sessions.get(session);
    // 排在这一刻最后一条条目后面（编号）
    const after = s?.view.list.at(-1)?.id ?? '';
    const list = this.recapsAgain.get(session) ?? [];
    if (list.some((r) => r.after === after && r.text === text)) return;
    this.recapsAgain.set(session, [...list, { after, text }]);
    this.schedule();
  }

  /**
   * 滚到离顶不远（`layout.json` 的 `older_px`）、还有更早的、没在读：读更早的一页。读之前记下离底边多远，画完照它放回去，正在看的不跳。
   */
  maybeOlder() {
    const s = this.current ? this.store.sessions.get(this.current) : null;
    const el = this.chat.el;
    if (!s?.more || s.older || el.scrollTop > res.layout.older_px) return;
    this.keepFromBottom = el.scrollHeight - el.scrollTop;
    this.store.older(s.id).catch((err) => {
      this.keepFromBottom = null;
      this.composer.say(refusalText(err));
    });
  }

  /**
   * 跳转条点了一句还没读进来的你的话（W-1069，核心 SP-2 的 `session.prompts` 列全了）：往前一页页读（一次 [`REACH_TURNS`] 轮），读进了序号 `seq`
   * 的那一条、没有更早的了、换了会话为止。交回读进来了没有；画出来的照常经 `render`。
   * @param {number} seq
   */
  async reach(seq) {
    const id = this.current;
    for (;;) {
      const s = id ? this.store.sessions.get(id) : null;
      if (!s || this.current !== id) return false;
      if (s.first == null || s.first <= seq) return true;
      if (!s.more || !(await this.store.older(id, REACH_TURNS))) return false;
    }
  }

  /**
   * 在项目里新建会话（蓝图「会话整理和项目」第 9 条）：空会话照项目的工作区、人格、预设先选上（输入框上面那三颗照它写，人照样能改），发第一句时带
   * `project`。
   * @param {string} id
   */
  newIn(id) {
    const p = this.store.projects.get(id);
    this.newSession();
    if (p) this.setDraft(draftOf(p));
  }

  /**
   * 人点「新建会话」（左栏、全部会话那一页、项目里新建、只能看的会话那一句的按钮、`/new`）：开一个新会话，光标放进输入框，接着就能打字
   * （2026-12-07 网页验收：原来焦点停在点的那个按钮上，要再点一下框）。手机上不放（`focusOnOpen`：一放就弹输入法盖住半屏，W-1208）。
   */
  newSession() {
    this.open(null);
    focusOnOpen(this.composer, { preventScroll: true });
  }

  /**
   * `/delete`：删除当前会话，删完进入新建会话的画面（光标放进输入框，同 `newSession`）。
   * 还没开的新会话、皮肤样张提示没有可删的；回答进行中由核心拒（`turn_running`），留在这个会话里。
   */
  async deleteCurrent() {
    const id = this.current;
    if (!id || isGallery(id)) {
      this.composer.say(t('commands.nothing_to_delete'));
      return;
    }
    if (this.store.sessions?.get(id)?.gone) return;
    const title = this.titleOf(id) || t('sidebar.untitled');
    const kids = this.descendants(id);
    for (const kid of [id, ...kids]) this.store.leaving(kid);
    try {
      await this.store.conn.request('session.delete', { session: id });
    } catch (err) {
      for (const kid of [id, ...kids]) this.store.leaving(kid, false);
      throw err;
    }
    for (const kid of kids) this.store.drop(kid);
    this.store.drop(id);
    // 等回应的空档里人自己切走了的，留在人切去的那个会话；还看着被删掉的（或它下面的子会话）才回新建会话的画面
    if (this.current === id || kids.includes(this.current ?? '')) this.newSession();
    for (const gone of [id, ...kids]) this.desks.drop(gone);
    this.composer.say(t('commands.deleted', { title }));
  }

  /**
   * 删项目，连里面的会话一起删（2026-10-19 项目主人：删除后会话应该一起被删除，不是移出去）：先照左栏删会话那样一个个删（收起来的动画、子代理跟着删），
   * 再删项目（核心的 `project.delete` 只把会话挪出来，没删成的会话就留在外面）。
   * @param {string} id
   */
  async deleteProject(id) {
    const ids = this.store.index.all().filter((e) => e.project === id && !e.parent && !e.oneshot).map((e) => e.session);
    // 左栏：菜单收完，整块项目收起来；这期间删会话、删项目
    await this.sidebar.removeProject(id, async () => {
      const done = ids.length ? await this.sidebar.on.removeMany(ids) : [];
      try {
        await this.store.conn.request('project.delete', { project: id });
        if (this.draft.project === id) this.setDraft({ project: null });
      } catch (err) {
        this.composer.say(refusalText(err));
      }
      return done;
    });
  }

  /** 一个会话（子代理的照它最上面那个主会话）在哪个项目；`null` 是还没开的新会话，照选的。 @param {string|null} id */
  projectOfSession(id) {
    return this.projectOf(id ? pathOf(id, (x) => this.parentOf(x)).map((session) => ({ session })) : []);
  }

  /** 正在看的会话（子代理的照它最上面那个主会话）在哪个项目；还没开的新会话照选的。 */
  projectOf(path) {
    const top = path[0]?.session ?? null;
    const id = top ? this.store.index.get(top)?.project ?? null : this.draft.project;
    return this.store.projects.get(id);
  }

  /** 这个会话是不是锁着的存档（导进来的通讯平台存档，`model/listed.js` 的 `lockedArchive`；本机的存档照普通会话用）。 @param {string|null} id */
  archivedOf(id) {
    return !!id && lockedArchive(this.store.index.get(id));
  }

  /** 这个会话是不是只能看（通讯平台上的群、私聊，im 的「查看会话」点名打开的，W-1168；`model/watch.js`）。 @param {string|null} id */
  watchOnlyOf(id) {
    const s = id ? this.store.sessions.get(id) : null;
    const entry = id ? this.store.index.get(id) : null;
    return watchOnly({ id, loaded: this.store.index.loaded, listed: !!entry, venue: lockedListed(entry), dream: !!this.dreamOf(id),
      gallery: !!id && isGallery(id), subscribed: !!s?.base && !s.broken && !s.unavailable && !s.gone });
  }

  /**
   * 导入会话（蓝图 `web.md`「全部会话」的「导入会话…」，核心 SE-1 下 `session.import`，设计 58 第二节，W-1094）：有本机路径的（桌面端）
   * 核心照路径存（`blob.put {path}`），浏览器给的只有内容，分块传（同附件，`lib/upload.js`），再交 blob 的哈希导进来。不带 `archive`：
   * 新版导出的包默认导成能接着聊的（包里写了存档的核心照样导成存档）。成了打开包的主会话（`present` 里有它的是早就在的，多说一句）；
   * `session_exists` 的打开撞的那一个、说一句。这两种交回 `null`；别的没成的交回要说的那一句（全部会话那一页写在大标题下面）。
   * @param {any} ref 宿主选文件交来的（`FileRef`）
   * @returns {Promise<string|null>}
   */
  async importSession(ref) {
    const request = (/** @type {string} */ method, /** @type {any} */ params) => this.store.conn.request(method, params);
    try {
      // 媒体类型不写：浏览器给的 zip 有好几种写法（Windows 上是 `application/x-zip-compressed`），核心照内容认
      const put = ref.path
        ? await request('blob.put', { path: ref.path })
        : await upload(request, { name: ref.name, size: ref.size }, null, (offset, length) => this.files.read(ref, offset, length),
          { chunk: res.layout.import_chunk_bytes, tries: res.layout.import_resume_tries });
      const done = importDone(await request('session.import', { blob: put.blob }));
      if (!done.open) return t('sessions_page.import_failed.other', { reason: 'session.import' });
      this.open(done.open, true);
      if (done.present) this.composer.say(t('sessions_page.import_present'));
      return null;
    } catch (err) {
      const why = importRefusal(err);
      // 已有同编号、内容不一样的会话：没导进来，打开原来那一个（会话表里有的才开得了）
      if (why.key === 'session_exists' && why.session && this.store.index.get(why.session)) {
        this.open(why.session, true);
        this.composer.say(t('sessions_page.import_failed.session_exists_opened'));
        return null;
      }
      return why.key === 'other' ? t('sessions_page.import_failed.other', { reason: why.reason ?? '' }) : t(`sessions_page.import_failed.${why.key}`);
    }
  }

  /**
   * 导出会话（蓝图 `web.md`「导出会话」，核心 SE-1 中（f8f8a9bae）`session.export`，设计 58，W-1098）：开导出框。Markdown 照页面的语言写
   * （`locale`），存成文件、复制走宿主；原始包经宿主请网页软件导（`files.bundle`，走桥的没有，框里不列）。
   * @param {string} id
   */
  exportSession(id) {
    openExport({
      session: id,
      title: this.titleOf(id),
      locale: localeOf(this.ctx.language?.current?.code ?? document.documentElement.lang),
      request: (method, params) => this.store.conn.request(method, params),
      save: this.files?.save ?? null,
      bundle: this.files?.bundle ?? null,
    });
  }

  /** 会话表里本机的每一项（打开页面和删了正在看的切到哪个照它挑最近活动的，`byActivity`）：软件包列出的场所会话只能看，不挑（核心 VL-1）。 */
  summaries() {
    return ownRows(this.store.order.map((id) => this.store.summary(id)));
  }

  /**
   * 这一次画不画正文以外顺带的那些（`render`）：没有会话在回答、换了会话、离上一次过了 `COOL_MS` 的画；不到时候的记一个定时，到点再画一次，
   * 最后的样子一定画上。 @param {boolean} busy 有会话在回答
   */
  coolDue(busy) {
    const now = performance.now();
    if (!busy || this.coolFor !== this.current || now - (this.coolAt ?? 0) >= COOL_MS) {
      this.coolAt = now;
      this.coolFor = this.current;
      clearTimeout(this.coolTimer);
      this.coolTimer = 0;
      return true;
    }
    if (!this.coolTimer) {
      this.coolTimer = setTimeout(() => {
        this.coolTimer = 0;
        this.coolAt = 0;
        this.schedule();
      }, COOL_MS - (now - this.coolAt));
    }
    return false;
  }

  /** 下一帧画一次；上一次画得久的（大回复涌进来，施工 YC-11）先歇一会儿，中间来的合在一起画（`model/pace.js`）。 */
  schedule() {
    if (this.frame || this.resting) return;
    const rest = restBefore(this.drawMs, performance.now() - this.drawnAt);
    if (rest > 0) {
      this.resting = setTimeout(() => { this.resting = 0; this.schedule(); }, rest);
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const from = performance.now();
      this.render();
      this.drawnAt = performance.now();
      this.drawMs = this.drawnAt - from;
    });
  }

  /**
   * 看一个会话；`null` 是一个还没开的新会话（蓝图「连核心」第 5 条），它不带着上一个新会话的演示待办。
   * 窄屏上顺手收起左栏。
   */
  open(id, listed = false, opts = {}) {
    // 换到别的会话：样张收掉（蓝图 web.md「皮肤」第 7 条）
    if (this.current && isGallery(this.current) && id !== this.current) this.store.drop(this.current);
    // 进整理会话：记下「← 返回」回哪（打开前正在看的会话；记忆页另给去处），整理会话之间来回的照旧；进别的会话忘掉
    // （蓝图「记忆页」第 13a 条第 2 条；2026-10-22 项目主人：进了整理会话没有返回的箭头）
    if (id && this.dreamOf(id)) {
      if (!this.dreamOf(this.current)) {
        const from = this.current;
        const extra = /** @type {{back?: {title: string, run: () => void}}} */ (opts).back ?? null;
        this.dreamBack = { title: extra?.title ?? (from ? this.titleOf(from) : null), run: () => { this.open(from); extra?.run(); } };
      }
    } else this.dreamBack = null;
    this.pendingLevel = null;
    this.pendingModel = null;
    this.draft = { persona: null, preset: null, cwd: null, project: null };
    // 回到新会话再问一次预览（技能、工具可能变了）
    this.preview = null;
    const other = id !== this.current;
    // 输入框跟着会话走（W-1137，2026-11-10 项目主人：没发的字切会话时带了过去）：现在这一份记在原来那个名下，换上新的那个自己的
    if (other) this.desks.swap(this.current, id, () => this.composer.takeDesk(), (desk) => this.composer.putDesk(desk));
    this.current = id;
    this.sessionsPage?.close();
    // 没读过的会话第一次打开时才读、订阅：子代理的不进会话表的顶层；全部会话那一页开的老会话进（`listed`）
    if (id) this.store.ensure(id, listed).catch((err) => this.composer.say(refusalText(err)));
    else this.loadDefaultLevel().catch(() => {});
    this.chat.reset({ animate: other });
    // 换会话换一条小提示（蓝图「输入框」写字的地方）
    this.composer.newTip();
    // 换会话当场摆好输入框，不播从中间滑下去的动画（2026-10-10 项目主人：切换会话每次都动一下）
    this.centerIfEmpty(!id, false);
    this.syncLook();
    this.store.view(id);
    this.drawer(false);
    this.render();
    // 软件包跟着正在看的会话走（待办这类）
    this.ctx.emit('session.opened', id);
  }

  /**
   * 说一句话：新会话第一句话发出去时才开会话。`extra` 是跟着发的（附件）。交回核心收没收。
   * 核心拒绝的，在输入框上面提示核心给的那一句。
   */
  /**
   * 正在看的会话在哪个目录里干活：会话状态里的工作区（核心 9-7，订阅回应的、之后换了的）；还没开的新会话是选的工作区，
   * 没选的是账号的工作区。
   */
  workdir() {
    if (!this.current) return this.draft.cwd ?? this.cwd;
    const s = this.store.sessions.get(this.current);
    return s?.view.status?.workspace?.cwd ?? s?.base?.workspace?.cwd ?? this.cwd;
  }

  /**
   * 一个会话自己的默认工作区（核心 5-14 中的 `default_workspace`：订阅回应的，没有的照会话列表那一项）；旧核心没给的是 `null`。
   * @param {string|null} id
   */
  defaultWorkdirOf(id) {
    if (!id) return null;
    const own = this.store.sessions.get(id)?.base?.defaultWorkspace;
    if (own) return own;
    const listed = /** @type {any} */ (this.store.index.get(id))?.default_workspace;
    return typeof listed === 'string' ? listed : null;
  }

  /** 开到第几轮（换模型照它认选的生效没有）：照最后一条的回合。 @param {any} s */
  turnsOf(s) {
    return s ? lastTurn(s.view.list) : 0;
  }

  /** 一个会话里在跑的后台任务一共几个（连子孙）：照会话状态的（核心算好的整棵树）。 @param {string} id */
  jobsDeep(id) {
    return runningDeepStatus(id, (sid) => this.store.sessions.get(sid)?.view.status ?? null);
  }

  /** 正在看的会话现在的权限级别：照会话状态的。 @param {string} session */
  levelNow(session) {
    const s = this.store.sessions.get(session);
    return levelOf(s?.view.status?.permission ?? s?.base?.permission);
  }

  /**
   * 皮肤样张（蓝图 `web.md`「皮肤」第 7 条，`resources/gallery.json`）：一个只在这一页、不连核心的会话，照写好的条目用真的对话区画出每一种东西。
   * 放进会话仓库（不订阅、左栏不列），点开工具那一步的结果照条目里写好的交；发不出去；换到别的会话就收掉。
   */
  async openGallery() {
    this.gallery ??= await fetch(new URL('resources/gallery.json', document.baseURI)).then((r) => r.json());
    const id = GALLERY;
    if (!this.store.sessions.has(id)) {
      const s = emptySession(id);
      s.view.reset({ entries: this.gallery.entries, status: this.gallery.status });
      this.store.sessions.set(id, s);
    }
    this.open(id);
  }

  /**
   * 一次编辑、写入改了什么（`view.detail`，核心 9-6 三补）：完整的差异带行号。问不到的（旧核心、没有这次调用）交 `null`，
   * 那一步照参数比的照旧。
   * @param {string} session @param {string} call
   */
  callDetail(session, call) {
    if (isGallery(session)) return Promise.resolve(this.gallery?.details?.[call] ?? null);
    const key = `${session} ${call}`;
    if (!this.details.has(key)) this.details.set(key, this.store.conn.request('view.detail', { session, call }).catch(() => null));
    return /** @type {Promise<any>} */ (this.details.get(key));
  }

  /**
   * 她展示过的文件还读不读得到（核心 SW-1，W-1172：`session.shown` 写 `length: 0` 只问大小，核心照展示时的大小和修改时间核对）：读得到、
   * 问不到的（旧核心、没这一步）交 `null`，照常画；`file_changed`、`file_gone` 交原因，画成「文件已更改。」「文件已不存在。」。照「会话 调用 修改时间」记着
   * 只问一次。
   * @param {string|null} session @param {import('../model/artifacts.js').Shown} s
   * @returns {Promise<string|null>}
   */
  shownState(session, s) {
    if (!session || !s.call || isGallery(session)) return Promise.resolve(null);
    const key = `${session} ${s.call} ${s.modified ?? ''}`;
    if (!this.shownStates.has(key)) {
      const asked = this.store.conn.request('session.shown', { session, call: s.call, length: 0 })
        .then(() => null, (/** @type {any} */ err) => (err?.reason === 'file_changed' || err?.reason === 'file_gone' ? err.reason : null));
      this.shownStates.set(key, asked);
    }
    return /** @type {Promise<string|null>} */ (this.shownStates.get(key));
  }

  /**
   * 脚本里调的工具（`view.detail` 的 `nested`，核心 M-5 上）：`which` 是 `{call}`（前台那次命令）或 `{job}`（后台命令）；`after` 是已经有的最大序号，
   * 只要它以后的（加上以前还在跑的）。在跑的会变，不记着。问不到的（旧核心、没有）交 `null`。
   * @param {string} session @param {{call?: string, job?: string}} which @param {number|null} after
   */
  nestedDetail(session, which, after) {
    if (isGallery(session)) return Promise.resolve(this.gallery?.nested?.[which.call ?? which.job ?? ''] ?? null);
    const params = { session, ...which, ...(after != null ? { nested_after: after } : {}) };
    return this.store.conn.request('view.detail', params).then((r) => (Array.isArray(r?.nested) ? r.nested : null), () => null);
  }

  /**
   * 一次压缩的摘要原文（`view.detail {session, compaction: <序号>}`，核心交 `summary`）：压好的不会变，照「会话 c序号」记着只问一次。
   * 问不到的（旧核心、没有这次压缩）交 `null`。
   * @param {string} session @param {number} upto
   */
  compactionSummary(session, upto) {
    if (isGallery(session)) return Promise.resolve(Object.values(this.gallery?.summaries ?? {})[0] ?? null);
    const key = `${session} c${upto}`;
    if (!this.details.has(key)) this.details.set(key, this.store.conn.request('view.detail', { session, compaction: upto }).then((r) => (typeof r?.summary === 'string' ? r.summary : null), () => null));
    return /** @type {Promise<string|null>} */ (this.details.get(key));
  }

  /**
   * 照正在看的会话问核心认哪些斜杠命令（`command.catalog`，核心 O-6 补）：列出来的打了不会被拒。空会话里照不带会话的那一份列（核心认的
   * 全部，连几种写法；2026-10-17 项目主人：人最常在新会话里打命令），记上要等会话（`later`）：选了、打了照回车的规矩（开会话的先开，
   * 别的提示开了会话才能用），会话一造出来换成带会话的那一份。问回来时会话已经换了的不要；命令列表开着的照新的重筛。
   */
  async refreshCommands() {
    const session = this.current;
    if (!session) {
      // 空会话里照不带会话的那一份列，记上要等会话；名字、别名也记下（列表里和网页撞名没列出来的照样认得出来）。已经是这一份的不先清掉
      if (!this.commands.core.every((c) => c.later)) this.commands.setCore([]);
      const all = await this.store.conn.request('command.catalog', {}).catch(() => null);
      if (this.current !== null || !all) return;
      this.setSkills(all.skills, null);
      this.commands.setCore(coreSpecs(all.commands ?? []).map((s) => ({ ...s, later: true })));
      this.commands.setLater(new Set((all.commands ?? []).flatMap((c) => [c.name, ...(c.aliases ?? [])].map((n) => String(n).toLowerCase()))));
      // 照框里现在的字重筛：问的时候列表可能因为一条都对不上关了（打得快，`/go` 时核心的还没回来）
      this.composer.menu.update(this.composer.input.value);
      return;
    }
    this.commands.setLater(new Set());
    // 平台会话（软件包列出的场所会话）：网页自己碰会话的命令照核心给它的目录筛；问回来以前先照空的筛，不先露出用不了的
    const venue = !!this.store.summary(session)?.listed_by;
    if (venue !== this.commands.venue) this.commands.setCore([], venue);
    const got = await this.store.conn.request('command.catalog', { session }).catch(() => null);
    if (this.current !== session || !got) return;
    this.setSkills(got.skills, session);
    this.commands.setCore(coreSpecs(got.commands ?? []), venue);
    this.composer.menu.update(this.composer.input.value);
  }

  /**
   * 记下能点名的技能（核心 SK-1：`command.catalog` 顶层的 `skills`；旧核心没有这一格，技能照旧在斜杠命令里），交给输入框；名字变了的
   * 对话区重画（气泡里的 `$名字` 照它着色，蓝图「`$` 点名技能」第 4 条）。
   * @param {any} list @param {string|null} session
   */
  setSkills(list, session) {
    this.skills = readSkills(list);
    this.skillsFor = session;
    this.composer.setSkills(this.skills);
    const names = new Set(this.skills.map((s) => s.name));
    if ([...names].join('\n') === [...this.skillNames].join('\n')) return;
    this.skillNames = names;
    this.chat.redraw();
  }

  /** 还没开的新会话改人格、预设、工作区（软件包 `setup`）：告诉软件包（`draft.changed`），重画（`@` 照它列文件）。 @param {Partial<{persona: string|false|null, preset: string|false|null, cwd: string|null}>} patch */
  /**
   * 正在看的会话的人格画成什么样，交给对话区（她那一轮的头）。`looker` 交 `undefined` 的是还不知道（人格列表没读完），
   * 照旧不动；`null` 是无人格（2026-10-10 项目主人：无人格的会话不应该显示头像和 AI 名称）。
   */
  syncLook() {
    // 软件包 setup 还没交画法的：当还不知道，照旧不动（左栏一开始只写名字、不画头像）。原来先照出厂的那一份画了带头像的一帧，人格包交来、
    // 算出是无人格才换掉（2026-10-19 项目主人：上一个会话是无人格，打开页面那一瞬间闪一下默认人格的头像；终端同一个毛病）
    const look = this.looker ? this.looker(this.current) : undefined;
    if (look === undefined) return;
    const sig = JSON.stringify(look);
    if (sig === this.lookSig) return;
    this.lookSig = sig;
    this.chat.setLook(look);
    this.sidebar.setLook(look);
    // 软件包跟着它变（跟着人格的主题色，`theme-persona`）：状态事件，晚起来的包先拿到最后一份；`null` 是无人格
    this.ctx.publish('look.changed', look);
    this.schedule();
  }

  /** @param {(session: string|null) => import('./chat.js').Look|null|undefined} fn */
  setLooker(fn) {
    this.looker = fn;
    this.syncLook();
  }

  /** 新会话预览上下文带的人格、预设（同开会话时带的：人格是 `false` 的明着不用，发 `null`） */
  previewParams() {
    const { persona, preset } = this.draft;
    return { ...(persona === false ? { persona: null } : persona ? { persona } : {}), ...(preset === false ? { preset: null } : preset ? { preset } : {}) };
  }

  /**
   * 新会话的上下文预览（`session.context` 不写 `session`，核心 CX-1 下）：人格、预设变了再问一次，问到了重画；交回这时有的（没问到、
   * 旧核心不支持的是 `null`）。
   */
  loadPreview() {
    const params = this.previewParams();
    const sig = JSON.stringify(params);
    if (this.preview?.sig !== sig) {
      const mine = { sig, data: /** @type {any} */ (null) };
      this.preview = mine;
      this.store.conn.request('session.context', params).then((got) => {
        if (this.preview !== mine) return;
        mine.data = got;
        this.schedule();
      }, (/** @type {any} */ err) => {
        // 连上之前问的（不是核心拒的：旧核心不认、参数不对）过一会儿再问
        if (err?.code === -32601 || err?.code === -32602) return;
        setTimeout(() => { if (this.preview === mine) { this.preview = null; this.schedule(); } }, 3000);
      });
    }
    return this.preview.data;
  }

  setDraft(patch) {
    this.draft = { ...this.draft, ...patch };
    if ('cwd' in patch) this.loadDefaultLevel().catch(() => {});
    this.ctx.emit('draft.changed', { ...this.draft });
    this.schedule();
  }

  /**
   * 换这个会话在哪干活（`/workspace`、网页里选，核心 9-7 的 `session.set_workspace`）：会话记着、别的头照推送跟着换；画照推来的
   * `session.workspace_changed`。太宽的核心退回账号的工作区、回应写实际的：告诉软件包（`workdir.adjusted`）。还没开的新会话改选的工作区。
   * 交回实际的目录；核心拒了的（不在、不是目录、在数据根里）抛出来。
   * @param {string|null} session @param {string} cwd
   */
  async setWorkdir(session, cwd) {
    if (!session) {
      this.setDraft({ cwd });
      return cwd;
    }
    const got = await this.store.conn.request('session.set_workspace', { session, cwd });
    if (typeof got?.cwd === 'string' && got.cwd !== cwd) this.ctx.emit('workdir.adjusted', { session, asked: cwd, cwd: got.cwd });
    // 太宽、照人设的用着（核心 9-7 补）：提醒一句，不改
    if (got?.wide === true) this.ctx.emit('workdir.wide', { session, cwd: got.cwd ?? cwd });
    this.schedule();
    return got?.cwd ?? cwd;
  }

  async send(text, extra = {}) {
    if (this.current && isGallery(this.current)) {
      this.composer.say(t('gallery.no_send'));
      return false;
    }
    const current = this.current ? this.store.sessions.get(this.current) : null;
    const running = !!this.current && this.store.summary(this.current).running;
    const echo = echoFor(text, this.current, running, current ? itemsOf(current.view.list ?? [], current.view.status ?? null, {}).items : []);
    if (echo) {
      this.echo = echo;
      this.schedule();
    }
    const drop = () => {
      if (this.echo !== echo || !echo) return;
      this.echo = null;
      this.schedule();
    };
    try {
      await this.ensureSession();
      if (echo && this.echo === echo) echo.session = this.current;
      // 工作区是会话的属性（核心 9-7）：说话不再带 `cwd`
      await this.store.send(/** @type {string} */ (this.current), text, extra);
      // 说了一句（软件包照它办：整理记忆时人一说话就把她叫醒，整理转到后台）
      this.ctx.emit('message.sent', { session: this.current });
      return true;
    } catch (err) {
      // 没发成：先画出来的那一句拿掉（字照旧放回框里）
      drop();
      // 前缀要变、问了以后取消的（核心 OV-1 下）：不发，话留在框里（同被拒），不另说
      if (/** @type {any} */ (err)?.reason === 'prefix_cancelled') return false;
      // 一行超过 1 MiB、连接没发的（施工 YC-11）：照人的语言说，字照旧放回框里
      if (/** @type {any} */ (err)?.reason === 'too_large') {
        this.composer.say(t('too_long'));
        return false;
      }
      // 说话时才知道日志坏了一行的（核心 YC-6）：照只读的再读一遍，框锁上（W-1138）
      if (/** @type {any} */ (err)?.reason === 'session_read_only' && this.current) this.store.markReadOnly(this.current, err);
      const why = refusalText(err);
      this.composer.say(why === err.message ? t('refused', { message: why }) : why);
      return false;
    }
  }

  /**
   * 还没开的新会话先开出来（说第一句话、空会话里打 `/loop <话>` 时）。还在开的时候又来一次：等同一个会话开好，不另开一个
   * （2026-10-11 实测：核心开会话慢的那几秒里连按回车，开出了好几个会话）。
   */
  async ensureSession() {
    if (this.current) return;
    if (!this.creating) this.creating = this.createSession().finally(() => { this.creating = null; });
    await this.creating;
  }

  /** 开会话（新会话说第一句话时）：带上选的目录、模型、人格、预设，开好了看它、把还没开时点过的权限级别这类发过去。 */
  async createSession() {
    const asked = this.draft.cwd;
    // 在项目里新建的：项目刚删掉了的不带（照不在项目里开）
    const project = this.store.projects.get(this.draft.project) ? this.draft.project : null;
    this.current = await this.store.create(asked ?? this.cwd, this.pendingModel, this.draft.persona, this.draft.preset, project);
    if (this.store.createdWide === this.current) this.ctx.emit('workdir.wide', { session: this.current, cwd: asked });
    // 选的目录太宽、核心改用了别处（核心 WN-1，同 miyu ask 那一句「工作目录 ~ 范围过大，改用 …」）：照实际的提示；没选目录的不说
    const moved = movedFrom(asked, this.store.createdCwd, this.home);
    if (moved) this.ctx.emit('workdir.adjusted', { session: this.current, asked, cwd: moved });
    this.pendingModel = null;
    this.draft = { persona: null, preset: null, cwd: null, project: null };
    this.store.view(this.current);
    // 还是这一段对话：跟着新会话走的软件包（演示待办）跟过去
    this.ctx.emit('session.created', { from: null, to: this.current });
    await this.applyPending();
  }

  /**
   * 打断（两下 `Esc`、在回答时空着的发送按钮）：排着的一起发出去、接着开下一轮（`queued: send`，蓝图「连核心」第 6 条）。
   * 拒绝的写一句提示。
   */
  async interrupt() {
    if (!this.current) return;
    const session = this.current;
    // 她还没开始做事（没写正文、没调工具）、又没有排着的话：记下这一轮，结束了撤掉、把话放回框里（2026-10-07 项目主人定，终端同一条）
    const s = this.store.sessions.get(session);
    const turn = this.queuedNow?.length || !s ? null : untouchedTurnOf(s.view.list, s.view.status);
    try {
      await this.store.conn.request('session.interrupt', { session, queued: 'send' });
      if (turn != null) {
        this.takeBack = { session, turn };
        this.takeBackIfEnded();
      }
    } catch (err) {
      this.composer.say(refusalText(err));
    }
  }

  /**
   * Ctrl+Enter 在回答时（`composer.js`）：这一下发出去了一句、或者自己还有排着的话，当场打断、排着的马上发（`queued: send`）；
   * 不撤这一轮、不提示（照 TUI）。拒绝的写一句提示。
   * @param {boolean} sent
   */
  async interject(sent) {
    if (!this.current || !interjects(sent, this.queuedNow ?? [])) return;
    try {
      await this.store.conn.request('session.interrupt', { session: this.current, queued: 'send' });
    } catch (err) {
      this.composer.say(refusalText(err));
    }
  }

  /** 记着要撤的那一轮结束了（这一轮有了收尾那一条）：撤掉、把话放回框里；撤不成的什么都不做。 */
  takeBackIfEnded() {
    const pending = this.takeBack;
    if (!pending) return;
    const s = this.store.sessions.get(pending.session);
    if (!s || !turnEnded(s.view.list, pending.turn)) return;
    this.takeBack = null;
    revertLatest(this, pending.session).catch(() => {});
  }

  /**
   * 一个会话下面的子代理：照它会话状态里的任务表（`lib/jobs.js`）。标题照派它时的，子会话自己改过标题的照会话表（蓝图「左栏」的
   * 「子代理的会话」）。
   */
  kids(id) {
    const own = this.store.sessions.get(id);
    // 没起名字的写「子代理 N」（共用的名字规则，同右栏、子代理图；2026-12-07 网页验收：原来左栏那一行是空白，只有图标）
    return childrenFromStatus(own?.view.status?.jobs).map((k) => ({
      ...k, title: agentLabel({ ...k, title: realTitle(this.store.index.get(k.session)?.title, k.job, k.session) || k.title }),
      waiting: this.store.summary(k.session).waiting,
      // 软件包列出的场所会话派出去的子代理（核心 VL-1）照派它的那个：只能看的左栏菜单照它收
      listed_by: this.store.summary(k.session).listed_by ?? this.store.summary(id).listed_by,
      operable: this.store.summary(k.session).operable || this.store.summary(id).operable,
    }));
  }

  /**
   * 该读进来的子代理的会话读进来（蓝图「左栏」的「子代理的会话」）：在跑的子代理（才知道它又派了谁、停没停在半路）、正在看的会话
   * 和它上面几层的子代理。读过的不再读。
   */
  followKids() {
    const want = new Set();
    for (const [id] of this.store.sessions) for (const c of this.kids(id)) if (c.running) want.add(c.session);
    for (const c of this.current ? this.kids(this.current) : []) want.add(c.session);
    // 场所会话的子代理/支线刷新后只带着 `status.parent`、父会话不在会话表里也没读进来：沿路径往上读进来，左上角路径才拿得到父标题。
    if (this.current) {
      for (const id of pathOf(this.current, (x) => this.parentOf(x))) {
        if (id !== this.current && !this.store.index.get(id)) want.add(id);
      }
    }
    for (const id of want) if (!this.store.sessions.has(id)) this.store.ensure(id).catch(() => {});
  }

  /** 派这个会话的会话：先照会话表的 `parent`，不在会话表里的场所子会话照 `status.parent` 与反向父会话索引（O(1)）。 @param {string} id */
  parentOf(id) {
    return resolveParent(id, this.store.index, this.store.sessions, this.store.childParents);
  }

  /**
   * 一个会话的标题，和左栏写的一样：子代理的照派它时的标题（子会话自己改过标题的照它）；别的照左栏那一项。都没有的是 `null`。
   * @param {string} id
   */
  titleOf(id) {
    if (isGallery(id)) return this.gallery?.title ?? null;
    // 整理会话：核心不起标题，写「整理记忆 · 人格名」（会话那一间的写那个会话的标题；蓝图「记忆页」第 13a 条第 2 条）
    const dream = this.dreamOf(id);
    if (dream) {
      const name = dream.session ? this.titleOf(dream.session) : dream.persona && dream.persona !== '_none' ? this.chat.lookFor?.(dream.persona)?.name ?? dream.persona : null;
      return name ? t('dream_title', { name }) : t('dream_title_bare');
    }
    const parent = this.parentOf(id);
    const kid = parent ? this.kids(parent).find((k) => k.session === id) : null;
    if (kid) return kid.title;
    return this.store.summary(id).title;
  }

  /** 整理会话的 `dream`（`{persona | session, manual, from?}`，核心 D-1 下；会话表里另放的那一份）；别的会话是 `null` @param {string|null} id */
  dreamOf(id) {
    return id ? this.store.index.dreams?.get(id)?.dream ?? null : null;
  }

  /** 挂在一个会话下面的子代理的会话，一层层往下（照派它的会话的事件，`lib/jobs.js`）；同一个不算两遍。 */
  descendants(id, seen = new Set()) {
    const out = [];
    for (const c of this.kids(id)) {
      if (seen.has(c.session)) continue;
      seen.add(c.session);
      out.push(c.session, ...this.descendants(c.session, seen));
    }
    return out;
  }

  /**
   * 空会话（还没开的新会话）：输入框在对话区正中；发出第一句话、会话开了，输入框从中间滑到底下（蓝图「对话区」的「空会话」）。开着的会话
   * 不管读没读进来都在底下（原来照有没有条目算，没读过的会话读的那一下是空的，切过去先居中再滑下来，2026-10-10 项目主人）。
   * 位置照 `offsetTop`（对话区自己的像素，整页放大不影响）。
   * @param {boolean} empty @param {boolean} [animate] 换会话的不播
   */
  centerIfEmpty(empty, animate = true) {
    const stage = /** @type {HTMLElement} */ (this.root.querySelector('.stage'));
    if (stage.classList.contains('is-empty') === empty) return;
    const dock = this.composer.el;
    const before = dock.offsetTop;
    stage.classList.toggle('is-empty', empty);
    const moved = before - dock.offsetTop;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate && moved && !reduced && stage.isConnected) {
      dock.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: res.layout.center_move_ms, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' });
    }
  }

  /** 收起、展开左栏（桌面）；`remember` 为真的记下来（人点的；右栏挤得自动收起的不记）。 */
  collapse(yes, remember = true) {
    clearTimeout(this.peekTimer);
    this.root.classList.remove('is-sidebar-peek');
    this.root.classList.toggle('is-sidebar-collapsed', yes);
    if (remember) this.ctx.storage.set(COLLAPSED, yes);
    // 右边窄栏拖宽过的：左栏放回来以后照放得下的重新夹
    this.side?.fitWidth();
    this.titleToggle();
  }

  /**
   * 右栏开着、对话那一列剩得不够（`artifacts.json` 的 `chat_min`）时自动收起左栏，右栏关上时放回来（2026-10-17 项目主人：空间不够时
   * 应该自动收起侧栏）。只放回自动收起的那一次：本来就收着的、中途人自己点过左栏开关的不动。窄屏（左栏是抽屉、右栏盖在上面）、
   * 右栏最大化的不管。右栏开关、拖宽度、窗口变大小时叫。
   */
  fitArtifacts() {
    const a = this.artifacts;
    this.side?.fitWidth();
    const collapsed = this.root.classList.contains('is-sidebar-collapsed');
    // 右边那一栏推着正文的（预览工作区，或者服务 `side` 的窄栏、宽栏）多宽
    const sideMode = this.side?.mode;
    const pushing = a.open || sideMode === 'narrow' || sideMode === 'wide';
    if (!pushing) {
      if (this.autoCollapsed && collapsed) this.collapse(false, false);
      this.autoCollapsed = false;
      return;
    }
    if (a.maximized || innerWidth <= res.layout.narrow_below) return;
    const scale = parseFloat(getComputedStyle(this.root).zoom) || 1;
    const width = innerWidth / scale;
    // 量出来的是屏幕上的像素，换成自己的 CSS 像素（原来没换：放大 1.1 时左栏多算 25px，正好放得下的也自动收起）。收起着的左栏只是滑出去，宽不变
    const sidebar = (this.sidebar.el.getBoundingClientRect().width / scale) || 252;
    const right = a.open || sideMode === 'wide' ? a.ratio * width : this.side.narrowWidth();
    const fits = width - sidebar - right >= res.artifacts.chat_min;
    // 自动收起的：右边还推着、但地方又够了（拉宽了窗口、从工作区回到窄栏）就放回来（2026-11-30 检查：原来只有右栏整个关上才放回）
    if (collapsed) {
      if (this.autoCollapsed && fits) {
        this.collapse(false, false);
        this.autoCollapsed = false;
      }
      return;
    }
    if (fits) return;
    this.autoCollapsed = true;
    this.collapse(true, false);
  }

  /** 开关的悬停字：收起着写「展开侧栏」，展开着写「收起侧栏」。 */
  titleToggle() {
    const label = t(this.root.classList.contains('is-sidebar-collapsed') ? 'sidebar.expand' : 'sidebar.collapse');
    this.toggle.title = label;
    this.toggle.setAttribute('aria-label', label);
  }

  /**
   * 收起着时指针进出最左边那一条、展开按钮、浮出来的左栏：进来停一小会儿浮出来，出去过一小会儿滑回去
   * （`layout.json` 的 `sidebar_peek`）；在它们之间挪动不算出去。没收起的不管。
   */
  peek(inside) {
    clearTimeout(this.peekTimer);
    // 窄屏（左上角是菜单按钮的时候）：抽屉关着就浮出；宽屏：收起着才浮出。抽屉开着（点过菜单按钮）不管
    const narrow = getComputedStyle(this.menuButton).display !== 'none';
    if (this.root.classList.contains('is-drawer-open')) return;
    if (!narrow && !this.root.classList.contains('is-sidebar-collapsed')) return;
    const { open_ms: open, close_ms: close } = res.layout.sidebar_peek;
    this.peekTimer = window.setTimeout(() => this.root.classList.toggle('is-sidebar-peek', inside), inside ? open : close);
  }

  /** 问一次 `model.list`，记下来（新会话框下面照它写默认的那一个）。 */
  async loadModels() {
    this.models = await this.store.conn.request('model.list', {});
    // 框下面那一截照列表写显示名：列表来了重画一次
    this.schedule();
    return this.models;
  }

  /**
   * 现在的模型引用（菜单打勾、框下面写的）：新会话照选过的、没选过的照默认（`uses.chat`）；开着的会话照选过还没生效的，
   * 开了新的一轮就照核心记着的（`subscribe` 回应、`model.changed`）。
   */
  modelRef() {
    if (!this.current) return this.pendingModel ?? this.models?.uses?.chat ?? null;
    const s = this.store.sessions.get(this.current);
    const picked = this.picked.get(this.current);
    const turns = this.turnsOf(s);
    if (picked && turns > picked.turns) this.picked.delete(this.current);
    return this.picked.get(this.current)?.ref ?? s?.model?.ref ?? null;
  }

  /**
   * 换模型（蓝图「换模型的菜单」第 5 条）：开着的会话发 `session.configure`（核心施工 8-10），下一轮生效，框下面当场照选的写；
   * 还没开的新会话先记着，开会话时带上。拒了的照原因码写一句，框下面放回去。换成了的同时记成新会话的默认（`rememberModel`）。
   * @param {string} ref 模型或 `@池`
   */
  async setModel(ref) {
    const session = this.current;
    if (!session) {
      this.pendingModel = ref;
      this.render();
      await this.rememberModel(ref);
      return;
    }
    const turns = this.turnsOf(this.store.sessions.get(session));
    // 拒了的放回原来的（上一次选过还没生效的照旧）
    const before = this.picked.get(session);
    this.picked.set(session, { ref, turns });
    this.render();
    try {
      await this.store.conn.request('session.configure', { session, model: ref });
    } catch (err) {
      if (before) this.picked.set(session, before);
      else this.picked.delete(session);
      this.render();
      this.composer.say(refusalText(err));
      return;
    }
    await this.rememberModel(ref);
  }

  /** 手动选的模型记成新会话的默认（配置的 `models.chat`），写好了重问 `model.list`；记不下的写一句，这个会话照样换了。 */
  async rememberModel(ref) {
    try {
      await this.store.conn.request('config.set', defaultModelChange(ref));
      await this.loadModels().catch(() => {});
    } catch (err) {
      this.composer.say(refusalText(err));
    }
  }

  /** `/status` 要写的几行（`model/status.js`）；还没开会话的是 `null`。 */
  statusRows() {
    const id = this.current;
    const s = id ? this.store.sessions.get(id) : null;
    if (!id || !s) return null;
    const status = s.view.status ?? null;
    const persona = status?.persona ?? this.store.index.get(id)?.persona ?? null;
    const preset = status?.preset ?? this.store.index.get(id)?.preset ?? null;
    const level = status?.permission ? levelOf(status.permission) : null;
    const effort = this.effortLevel();
    return statusRows({
      id,
      title: this.store.summary(id).title || null,
      persona: persona ? this.ctx.personas?.personaName?.(persona) ?? persona : t('status_box.no_persona'),
      preset: preset ? this.ctx.personas?.presetName?.(preset) ?? preset : null,
      level: level ? res.text.levels[level] ?? level : null,
      cwd: this.workdir(),
      effort: effort ? effortLabel(effort) : null,
      status,
      limits: s.limits ?? {},
    }, (key, fields) => t(`status_box.${key}`, fields));
  }

  /**
   * 现在这个模型的思考强度（`null` 是默认）：选了还没写好的照选的；会话自己记了一档的（核心 SM-1：终端里 `/effort` 过，`model.effort.from`
   * 是 `session`）照会话的，配置那一档对它不起作用；别的照 `model.list` 的 `facts.effort`（配置里写了的照写，系统配置的、没写的是默认）。
   */
  effortLevel() {
    const ref = this.modelRef();
    if (!ref || ref.startsWith('@')) return null;
    if (this.pickedEffort.has(ref)) return this.pickedEffort.get(ref) ?? null;
    const live = this.current ? this.store.sessions.get(this.current)?.model : null;
    if (live?.ref === ref && live.effort?.from === 'session') return live.effort.level ?? null;
    return effortOf(this.models, ref).level;
  }

  /**
   * 换思考强度（蓝图「换模型的菜单」第 2 条，2026-10-02 项目主人改定）：写进配置（`config.set`，键名照抄 `facts.effort.key`），
   * 所有会话下一轮都照它；选默认的删掉个人这一项。框下面当场照选的写，写好了重问 `model.list`；拒了的放回去、写一句。
   * @param {string|null} level `null` 是默认
   */
  async setEffort(level) {
    const model = this.modelRef();
    const key = model ? effortOf(this.models, model).key : null;
    if (!model || !key) return;
    this.pickedEffort.set(model, level);
    this.render();
    try {
      await this.store.conn.request('config.set', effortChange(key, level));
      await this.loadModels().catch(() => {});
    } catch (err) {
      this.composer.say(refusalText(err));
    }
    this.pickedEffort.delete(model);
    this.render();
  }

  /** 还没开的新会话当前显示的权限级别：人点过的优先，不然照配置 `permission.start_read_only`。 */
  newSessionLevel() {
    return this.pendingLevel ?? this.defaultLevel ?? statusFooter(null).left.level;
  }

  /** 问一次新会话默认权限级别（`permission.start_read_only`）：带当前工作区（项目配置也能收紧成只读）；无权传路径时退回不带路径。 */
  /**
   * 时间线的样式（`model/timeline-style.js`，核心配置里的 `web.timeline_*`）：起来时读一次、改了重读，盖到 `res.timeline` 上，整页重画。
   * 读不到的（旧核心、清单里还没有这几项）照 `timeline.json` 的出厂值。
   */
  async loadTimelineStyle() {
    const got = await this.store.conn.request('config.get', { keys: STYLE_KEYS }).catch(() => null);
    const next = timelineStyle(this.timelineBase, got);
    const changed = Object.entries(next).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(/** @type {any} */ (res.timeline)[k]));
    Object.assign(res.timeline, next);
    if (changed) this.chat.restyle();
  }

  async loadDefaultLevel() {
    const seq = ++this.defaultLevelSeq;
    const cwd = !this.current ? (this.draft.cwd ?? this.cwd) : this.cwd;
    let got;
    try {
      got = await this.store.conn.request('config.get', cwd ? { keys: ['permission.start_read_only'], cwd } : { keys: ['permission.start_read_only'] });
    } catch {
      if (!cwd) return;
      got = await this.store.conn.request('config.get', { keys: ['permission.start_read_only'] });
    }
    if (seq !== this.defaultLevelSeq) return;
    const level = defaultLevelFromConfig(got);
    if (!level || level === this.defaultLevel) return;
    this.defaultLevel = level;
    if (!this.current && !this.pendingLevel) this.schedule();
  }

  /** 点权限级别：换到下一级。开着的会话发给核心，画等 `session.policy_changed`；还没开的新会话先记着（见开头）。 */
  async cycleLevel() {
    if (this.switching) return;
    const session = this.current;
    if (!session) {
      this.pendingLevel = nextLevel(this.newSessionLevel());
      this.render();
      return;
    }
    await this.setLevel(session, nextLevel(this.levelNow(session)));
  }

  /** 新会话刚开：点过的级别和核心开出来的不一样的，说第一句话之前发给核心。 */
  async applyPending() {
    const want = this.pendingLevel;
    this.pendingLevel = null;
    const session = this.current;
    if (!want || !session) return;
    if (this.levelNow(session) !== want) await this.setLevel(session, want);
  }

  /** 发 `session.set_permission_level`；拒绝的写一句提示。 */
  async setLevel(session, level) {
    this.switching = true;
    try {
      await this.store.conn.request('session.set_permission_level', { session, ...levelParams(level) });
    } catch (err) {
      this.composer.say(refusalText(err));
    } finally {
      this.switching = false;
    }
  }

  /** 窄屏上左栏是滑出来的一层：开、关。点开的就不是临时浮出的了。 */
  drawer(open) {
    clearTimeout(this.peekTimer);
    if (open) this.root.classList.remove('is-sidebar-peek');
    this.root.classList.toggle('is-drawer-open', open);
  }

  render() {
    const s = this.current ? this.store.sessions.get(this.current) : null;
    const summaries = this.store.order.map((id) => this.store.summary(id));
    // 有会话在回答时，正文以外顺带跟着变的（左栏、全部会话、框下面那一行、标题路径、预览工作区、广播给包的 `view.changed`）
    // 最多每 `COOL_MS` 画一次，最后一次一定补上；正文、发送按钮照旧每帧画（2026-11-30 量出来：回答时这些每来一段字就整个重画，
    // 浏览器吃掉一半的 CPU；主人：「别影响效果就行」）
    const cool = this.coolDue(summaries.some((x) => x.running));
    if (cool) {
      this.sidebar.render(rank(summaries), this.current);
      this.sessionsPage?.refresh();
      this.composer?.sessionList.refresh();
      const path = this.current ? pathOf(this.current, (id) => this.parentOf(id)).map((id) => ({ session: id, title: this.titleOf(id) })) : [];
      this.crumbs.draw(path);
      this.back?.draw(path.length > 1 ? path[path.length - 2] : this.dreamOf(this.current) && this.dreamBack ? { session: '', ...this.dreamBack } : null);
    }
    // 回答里的本机地址、结果里的图照这个会话取（工作目录照 `session.created`）
    this.chat.setWhere(this.current, this.current ? this.workdir() : null, this.defaultWorkdirOf(this.current));
    // 子会话的父会话照会话表（按页读时 `session.created` 可能还在没读的页里）
    const parent = this.current ? this.parentOf(this.current) : null;
    const again = this.recapsAgain.get(this.current ?? '') ?? [];
    // 跟着最新看、手里的轮数多过上限：最老的一批放掉，往上翻时照分页读回来（内存审计 W-1：长会话一直开着，每一轮都留在页面里，
    // 400 轮约 650 MB、每轮出字越来越慢）。往上翻着看、正在读更早一页的不放
    if (s && !s.older && this.chat.scroll.follow && s.view.trim(res.layout.keep_turns, res.layout.keep_slack)) {
      s.first = s.view.first;
      s.more = s.view.more;
    }
    // 条目、会话状态换成正文（核心 9-8，蓝图「照条目画」）
    const view = withLocalRecaps(itemsOf(s?.view.list ?? [], s?.view.status ?? null, { parent, dream: !!this.dreamOf(this.current) }), again);
    // 导进来的只读存档（核心 SE-1 下，设计 58 第三节第 3 条，W-1094）：输入框换成一行「这是存档」，编辑、重做不出；换到别的会话就解开。
    // 照会话表每画一次交一次：刚导进来、会话表那一项后到的，到了就锁上
    const archived = this.archivedOf(this.current);
    // 日志中间坏了一行（核心 YC-6 的 `session_read_only`）：坏行以前的照 `view.page` 只读地看，框锁住写核心那一句，发送按钮那里换成「新开会话」；
    // 这一刻读不了（核心 YC-2 的 `session_unavailable`）：一时的错，框锁住写那一句，过一会儿自己再订阅（`store.js`），不当成坏了（W-1138）
    const broken = s?.broken ?? null;
    const away = !broken && s?.unavailable ? s.unavailable : null;
    // 通讯平台上的群、私聊（W-1168）：输入框连框下面那一行一起收起，换成一行「只能看」；编辑、重做不出
    const watching = this.watchOnlyOf(this.current);
    this.composer.watch(watching ? t('venue_readonly') : null);
    const sealed = watching ? t('venue_readonly') : archived ? t('archived_readonly')
      : broken ? broken.message || t('session_read_only', { line: broken.line ?? '?' })
        : away ? away.message || t('session_unavailable') : null;
    this.composer.seal(sealed, broken && !archived ? { label: t('new_session'), run: () => this.newSession() } : null);
    this.chat.setReadonly(archived || watching || !!broken);
    this.chat.setCompacting(s ? compactingOf(s.view.list, s.view.status) : null, this.current);
    // 先照空不空摆好输入框（居中时对话区没有高度），再画对话：不然第一句话照 0 高算停在哪，被顶到视口上面
    // 刚按了发送、核心还没交回来的那一句（`model/echo.js`）：先接在正文末尾；交回来了（你说的这句多了一条）就不再接
    const { items: shown, done } = withEcho(view.items, this.echo, this.current);
    if (done) this.echo = null;
    this.centerIfEmpty(!this.current && shown.length === 0);
    // 全部会话、项目那一页盖着时不画底下的正文（关的时候 `page` 叫一次 `schedule` 补画）
    if (!this.root.classList.contains('is-paged')) this.chat.render(shown);
    // 更早的一页刚接在前面：正在看的那一句不跳（照离底边的距离放回去）；最上面那一行照读到哪写
    if (this.keepFromBottom != null && !s?.older) {
      this.chat.el.scrollTop = this.chat.el.scrollHeight - this.keepFromBottom;
      this.keepFromBottom = null;
    }
    this.chat.setOlder(s?.older ? 'loading' : s?.paged && !s.more ? 'start' : null);
    // 一页不满一屏（滚不动、到不了顶）的接着读
    if (s?.more && !s.older) requestAnimationFrame(() => this.maybeOlder());
    // 跳到底部的按钮：离底部多远要量，等下一帧再量（刚改完正文当场量会逼浏览器排一次版；2026-11-30 量出来回答时每画一次就量一次）
    if (!this.jumpFrame) this.jumpFrame = requestAnimationFrame(() => { this.jumpFrame = 0; this.syncJump?.(); });
    this.composer.setRunning(!!view.running);
    this.chat.setRunning(!!view.running);
    // 换了会话：重问核心这个会话里认哪些命令
    if (this.commandsFor !== this.current) {
      this.commandsFor = this.current;
      this.refreshCommands();
    }
    // 排着的话（打断时有排着的不撤那一轮）
    this.queuedNow = view.queued ?? [];
    if (!cool) return;
    // 对话区画了一次：照它画的软件包（运行状态行这类）听这个事件；是状态事件，晚起来的包先拿到最后一份。
    // 带条目和会话状态（`entries`、`status`）：包照它们画（蓝图「照条目画」第 3 条）
    this.ctx.publish('view.changed', { session: s?.id ?? null, running: view.running, queued: view.queued, todos: s?.todos ?? [],
      entries: s?.view.list ?? [], status: s?.view.status ?? null, compacting: !!(s && compactingOf(s.view.list, s.view.status)) });
    // 条目一并交进去：认「上下文压缩失败」（蓝图「框下面那一行的数」的「用量那一格」）
    const f = { ...statusFooter(s?.view.status ?? null, s?.limits ?? {}, s?.view.list ?? []), status: s?.view.status ?? null };
    // 还没开的新会话：环照核心的预览画（蓝图「上下文明细、累计按用途」第 1 条）
    if (!this.current) f.ring = previewRing(this.loadPreview()) ?? f.ring;
    // 刚开的会话第一轮还没报上下文：照开之前那份预览画，环不在中途消失（2026-11-30 检查）
    else if (!f.ring && !(s?.view.status?.context?.used > 0)) f.ring = previewRing(this.preview?.data) ?? null;
    // 框下面的模型（蓝图「换模型的菜单」第 1 条）：新会话、选过还没生效的、用着池的照引用写；别的照核心报的模型、端点
    const ref = this.modelRef();
    const picked = this.current ? this.picked.get(this.current) : null;
    if (ref && (!this.current || picked || ref.startsWith('@'))) f.left = { ...f.left, ...footerOf(ref) };
    // 框里模型按钮前面的供应商图标：照供应商编号找（下一步编号换成显示名）
    const logo = modelLogo({ model: f.left.model ?? null, endpoint: f.left.endpoint ?? null }, this.models);
    // 写给人看的：显示名、供应商的显示名（重名的、找不到的照模型名）
    f.left = { ...f.left, logo, ...footerLabel({ model: f.left.model ?? null, endpoint: f.left.endpoint ?? null }, this.models) };
    // 思考强度：默认的不写（蓝图「换模型的菜单」第 1 条）
    const effort = this.effortLevel();
    f.left = { ...f.left, effort: effort === null ? null : effortLabel(effort) };
    const level = this.current ? null : this.newSessionLevel();
    if (level) f.left = { ...f.left, level, label: levelLabel(level) };
    this.composer.drawFooter(f);
    // 预览工作区照正在看的会话；右侧边栏要了它的（仪表盘）照这一串最上面那个会话（2026-10-24 项目主人：展示文件卡跟着主会话，同另外三张卡）
    const top = this.artifacts.claimed && this.current ? pathOf(this.current, (id) => this.parentOf(id))[0] : this.current;
    // 那个会话还没读进来（直接从左栏点开的子代理）的照正在看的
    const root = top && top !== this.current ? this.store.sessions.get(top) ?? null : null;
    const shownFrom = root ?? s;
    const where = root ? { ...this.chat.where, session: top } : this.chat.where;
    this.artifacts.update(shownFrom ? shownFrom.view.list : [], where, !shownFrom || shownFrom.base !== null);
    this.followKids();
  }
}

/**
 * 回顾没有新内容（`cached`）的：照回应再画一次，排在要的那一刻最后一条条目后面。
 * @param {{items: any[]}} view @param {{after: any, text: string}[]} again
 */
function withLocalRecaps(view, again) {
  if (!again.length) return view;
  const items = [...view.items];
  again.forEach((r, i) => {
    const note = { type: 'note', key: `r-${r.after}-${i}`, seq: 0, turn: null, tone: 'dim', mark: null, text: '', recap: r.text, detail: null };
    const at = items.findIndex((it) => it.key === r.after);
    items.splice(at < 0 ? items.length : at + 1, 0, note);
  });
  return { ...view, items };
}

