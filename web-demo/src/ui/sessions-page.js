// @ts-check
//! 全部会话（蓝图 `web.md`「全部会话」「会话整理和项目」第 6、7 条，照 Claude 网页端的 Chats 页）：左栏「查看全部」、`/sessions` 打开，占对话区
//! 那一块（左栏照旧在）。核心有项目的，顶上切「会话」「项目」两页（分段切换，照模型菜单的），点一张项目卡片进那个项目的页（`projects-page.js`）。
//!
//! 「会话」那一页：大标题、搜索、多选、新会话；下面一排筛选（全部、在跑、没看过），右边「按最近活动 ▾」点了换「按创建时间」；列表照左栏的时间分组
//! （最近、近 7 天、近 30 天、30 天前），组头滚的时候贴在顶上。只列不在项目里的（2026-10-19 项目主人：项目的会话去项目那一页看，不要项目的筛选、
//! 小标签）。一个顶层会话一行：标题、派过几个子代理（在跑的写「N 个子代理在跑」）、有后台任务在跑的写几个、什么时候。全部照会话表取（核心 9-5），不读每个会话的日志；读过的会话标题、在不在跑
//! 照读到的。会话表、在跑、后台任务变了才重画（`refresh`）。多选照左栏：勾选框、`Shift` 连选、全选、删除（不问）、退出。`Esc` 关上（项目页先回
//! 「项目」那一页）。
//!
//! 存档（导进来的只读存档，核心 SE-1 下，设计 58 第三节第 4 条，W-1094）：两种排法都单成最后一段「存档」，段里照排法的时刻新的在前。
//! 顶上那一排多一个「导入会话…」：选一个 `.zip`，传上去导进来（`App.importSession`），传、导的时候按钮转圈、点不了；没成的在大标题下面写一句。

import { h, icon, replace } from './dom.js';
import { show, hide, leave } from '../lib/motion.js';
import { t } from '../util/res.js';
import { toggle, range } from '../model/select.js';
import { ago } from '../model/ago.js';
import { short, contextPercent } from '../lib/format.js';
import { filterRows, groupRows, timeOf } from '../model/session-filter.js';
import { ARCHIVE_GROUP } from '../model/session.js';
import { lockedListed } from '../model/listed.js';
import { projectCards, projectView } from './projects-page.js';
import { focusOnOpen } from '../lib/touch.js';

/**
 * @typedef {import('../model/session-filter.js').Row} Row
 * @typedef {{list: () => {session: string, title?: string, parent?: string|null, oneshot?: boolean, project?: string, last_active?: string}[],
 *   titleOf: (id: string) => string|null, active: (id: string) => number|null, running: (id: string) => boolean, unread: (id: string) => boolean,
 *   jobs: (id: string) => number, agents: (id: string) => number, agentsRunning: (id: string) => number,
 *   context?: (id: string) => {used: number, window: number|null}|null,
 *   open: (id: string) => void, newSession: () => void, newIn: (id: string) => void, editProject: (id: string|null) => void,
 *   projects: () => {supported: boolean, list: import('../core/projects.js').Project[]}, color: (c: string|undefined) => string|null,
 *   personaName: (id: string) => string, presetName: (id: string) => string, defaultWorkdir: () => string,
 *   removeMany: (ids: string[]) => Promise<string[]>, dropped: (id: string) => void, page?: (view: 'sessions'|'projects'|null) => void,
 *   pickBundle?: () => Promise<any|null>, importBundle?: (ref: any) => Promise<string|null>, notice?: (text: string) => void}} PageActions
 *   `pickBundle`：弹系统的选文件框（只收 `.zip`），取消的交 `null`；`importBundle`：传上去导进来，成了的（打开了会话）交 `null`，没成的交要说的那一句；
 *   `notice`：这一页已经关上了的时候，没成的那一句照输入框上面的提示说
 */

export class SessionsPage {
  /** @param {PageActions} on */
  constructor(on) {
    this.on = on;
    /** 哪一页：会话、项目、一个项目的页（`projectId`） @type {'sessions'|'projects'|'project'} */
    this.view = 'sessions';
    this.projectId = /** @type {string|null} */ (null);
    this.query = '';
    /** @type {import('../model/session-filter.js').Filter} */
    this.filter = 'all';
    /** @type {import('../model/session-filter.js').Sort} */
    this.sort = 'active';
    this.selecting = false;
    this.selected = /** @type {Set<string>} */ (new Set());
    /** 上一次画的（会话表、在不在跑、后台任务、项目）：变了才重画 */
    this.live = '';
    this.anchor = /** @type {string|null} */ (null);
    /** 收起开着的排法菜单（`sortMenu`）；没开的是 `null` @type {(() => void)|null} */
    this.closeSort = null;
    this.search = /** @type {HTMLInputElement} */ (h('input.sessions-search', { type: 'search', placeholder: t('sessions_page.search'), 'aria-label': t('sessions_page.search') }));
    // 边打边筛：输入法在选字时不筛，选定了（`compositionend`）再筛
    const filter = () => {
      this.query = this.search.value.trim().toLowerCase();
      this.draw();
    };
    this.search.addEventListener('input', (e) => { if (!/** @type {InputEvent} */ (e).isComposing) filter(); });
    this.search.addEventListener('compositionend', filter);
    this.tools = h('div.sessions-tools');
    this.title = h('h1.sessions-title', t('sessions_page.title'));
    this.head = h('header.sessions-head', this.title, this.tools);
    /** 导入会话（W-1094）：画一次留着（那一排不重建），传、导的时候转圈、点不了 */
    this.importing = false;
    this.importButton = /** @type {HTMLButtonElement} */ (h('button.sessions-button', { type: 'button', onclick: () => this.importBundle() }, icon('upload'), h('span', t('sessions_page.import'))));
    /** 大标题下面那一句：导入没成的原因；打开这一页、再导一次时收掉 */
    this.note = h('p.sessions-note', { role: 'status', hidden: true });
    this.switcher = h('div.sessions-switch', { role: 'tablist' });
    this.bar = h('div.sessions-bar');
    this.list = h('div.sessions-list');
    this.inner = h('div.sessions-inner', this.head, this.note, this.switcher, this.bar, this.list);
    this.el = h('section.sessions-page', { hidden: true, 'aria-label': t('sessions_page.title') }, this.inner);
    this.onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.setup-float-scrim')) return;
      if (this.selecting) this.select(false);
      else if (this.view === 'project') this.go('projects');
      else this.close();
    };
  }

  isOpen() {
    return !this.el.hidden && !this.el.classList.contains('is-leaving');
  }

  /** 打开（`projects` 是「项目」那一页）：画出来，「会话」那一页焦点给搜索框。 @param {'sessions'|'projects'} [view] */
  open(view = 'sessions') {
    this.select(false, false);
    this.search.value = '';
    this.query = '';
    this.filter = 'all';
    this.say(null);
    // 打开时那一排重画一次（界面语言换过的照新的）
    this.toolsMode = null;
    this.view = view === 'projects' && this.on.projects().supported ? 'projects' : 'sessions';
    this.projectId = null;
    show(this.el);
    // 左上角那一条照它藏（`styles/chat.css`）：不用 `.stage:has(> .sessions-page…)`，每插一个节点都要重算（内存审计 W-2）
    this.el.parentElement?.classList.add('is-sessions');
    document.addEventListener('keydown', this.onKey);
    this.draw();
    this.el.scrollTop = 0;
    if (this.view === 'sessions') focusOnOpen(this.search);
  }

  /** 进一个项目的页（左栏项目的菜单「打开项目」、对话区顶上那一段项目名）。 @param {string} id */
  openProject(id) {
    if (!this.isOpen()) this.open('projects');
    this.go('project', id);
  }

  /** 换一页。 @param {'sessions'|'projects'|'project'} view @param {string|null} [id] */
  go(view, id = null) {
    this.view = view;
    this.projectId = id;
    this.select(false, false);
    this.toolsMode = null;
    this.draw();
    this.el.scrollTop = 0;
  }

  close() {
    document.removeEventListener('keydown', this.onKey);
    if (this.isOpen()) hide(this.el);
    this.el.parentElement?.classList.remove('is-sessions');
    this.on.page?.(null);
  }

  /** 进、出多选。 @param {boolean} on @param {boolean} [redraw] */
  select(on, redraw = true) {
    this.selecting = on;
    this.selected = new Set();
    this.anchor = null;
    this.toolsMode = null;
    if (redraw) this.draw();
  }

  /** 全部顶层会话（不是一次性的、不是子会话），带上在跑、没看过、项目。 @returns {Row[]} */
  rows() {
    return this.on.list().filter((s) => !s.oneshot && !s.parent).map((s) => ({
      session: s.session, title: s.title ?? this.on.titleOf(s.session), project: s.project ?? null,
      active: s.last_active ? Date.parse(s.last_active) : this.on.active(s.session),
      running: this.on.running(s.session), unread: this.on.unread(s.session),
      // 连同它派出去的子会话一共用了多少 token（核心 d98f5e03 的 `tokens`，0 的不写；2026-10-19 项目主人要每一行写上）
      tokens: typeof s.tokens === 'number' && s.tokens > 0 ? s.tokens : 0,
      // 上下文窗口用了多少（核心在会话表里给了的照它，还没给的照读进来的会话状态算，同框下面那一行；都没有的是 `null`）
      context: contextOf(s) ?? this.on.context?.(s.session) ?? null,
      // 导进来的只读存档（核心 SE-1 下）：排在最后一段
      archived: /** @type {any} */ (s).archived === true,
      // 软件包列出的、只能看的场所会话（核心 VL-1，没有 `operable`）：多选不勾、删不了
      listed: lockedListed(s),
    }));
  }

  /** 现在有的项目（核心没有项目的是空的） */
  projects() {
    const p = this.on.projects();
    return p.supported ? p.list : [];
  }

  /** 右上那一排：「会话」那一页平常搜索、多选、新会话，多选时「已选 N 个」和全选、删除、退出（位置不动）；「项目」那一页只有搜索。 */
  drawTools() {
    // 平常那一排画一次就留着：每打一个字重建会把搜索框拿下来再放回去，输入法选字就断了（中文只进得去一个字）
    const mode = this.view === 'project' ? 'project' : this.selecting ? 'select' : this.view;
    if (mode === this.toolsMode && mode !== 'select') return;
    this.toolsMode = mode;
    const icon_ = (name, label, run, cls = '', disabled = false) =>
      h(`button.icon-button.sessions-icon${cls}`, { type: 'button', title: label, 'aria-label': label, disabled, onclick: run }, icon(name));
    const search = h('label.sessions-search-box', icon('search'), this.search);
    replace(this.tools, mode === 'project' ? []
      : mode === 'select'
        ? [h('span.sessions-count', t('sidebar.selected', { count: this.selected.size })),
          icon_('check-check', t('sidebar.select_all'), () => { this.selected = new Set(this.shown().filter((r) => !r.listed).map((r) => r.session)); this.draw(); }),
          icon_('trash-2', t('sidebar.delete'), () => this.remove([...this.selected]), '.is-danger', this.selected.size === 0),
          icon_('x', t('sidebar.select_exit'), () => this.select(false))]
        : mode === 'projects'
          ? [search, h('button.sessions-button.is-primary', { type: 'button', onclick: () => this.on.editProject(null) }, icon('plus'), t('sidebar.new_project'))]
          : [search,
            // 宿主选得了文件的才有（W-1094）
            this.on.importBundle && this.on.pickBundle ? this.importButton : null,
            h('button.sessions-button', { type: 'button', onclick: () => this.select(true) }, t('sessions_page.select')),
            h('button.sessions-button.is-primary', { type: 'button', onclick: () => { this.close(); this.on.newSession(); } }, icon('plus'), t('sessions_page.new'))]);
  }

  /** 「会话」「项目」两页的切换（核心有项目才有；项目页里不画）。 */
  drawSwitch() {
    const on = this.on.projects().supported && this.view !== 'project';
    this.switcher.hidden = !on;
    if (!on) return;
    const tab = (/** @type {'sessions'|'projects'} */ v) => h('button.sessions-tab', {
      type: 'button', role: 'tab', 'aria-selected': String(this.view === v), onclick: () => { if (this.view !== v) this.go(v); },
    }, t(`sessions_page.tab_${v}`));
    this.switcher.classList.toggle('on-projects', this.view === 'projects');
    replace(this.switcher, h('i.sessions-switch-thumb'), tab('sessions'), tab('projects'));
  }

  /** 「会话」那一页列的：不在项目里的，照筛选、搜索留下的 */
  loose() {
    const known = new Set(this.projects().map((p) => p.project));
    return filterRows(filterRows(this.rows(), 'loose', '', known), this.filter, this.query, known);
  }

  /** 「会话」那一页筛完搜完的（照列出来的先后） */
  shown() {
    return groupRows(this.loose(), this.sort, Date.now()).flatMap((g) => g.rows);
  }

  /** 开着时会话表、在跑、后台任务、项目变了：重画（没变的不动，对话区每来一段字都会叫一次）。 */
  refresh() {
    if (!this.isOpen()) return;
    if (this.liveSig() !== this.live) this.draw();
  }

  /** 画的东西拼成一串比 */
  liveSig() {
    const rows = this.rows().map((r) => [r.session, r.title, r.project, r.active, r.running, r.unread, r.tokens, r.context, r.archived, this.on.jobs(r.session), this.on.agents(r.session), this.on.agentsRunning(r.session)]);
    return JSON.stringify([rows, this.on.projects()]);
  }

  draw() {
    this.live = this.liveSig();
    // 左栏头上交互区亮哪一行：项目页、「项目」那一页亮「项目」
    if (this.isOpen()) this.on.page?.(this.view === 'sessions' ? 'sessions' : 'projects');
    // 「项目」那一页不多选（项目页的多选画在它自己那一排，`projects-page.js`）；要的项目没了（别处删了）回「项目」那一页
    if (this.view === 'project' && !this.projects().some((p) => p.project === this.projectId)) this.view = 'projects';
    if (this.view === 'projects' && !this.on.projects().supported) this.view = 'sessions';
    this.head.hidden = this.view === 'project';
    // 「项目」那一页的大标题、找的框照项目写（2026-11-30 检查：原来还写「全部会话」「搜索会话」）
    const projects = this.view === 'projects';
    this.title.textContent = t(projects ? 'sessions_page.title_projects' : 'sessions_page.title');
    this.el.setAttribute('aria-label', this.title.textContent);
    const find = t(projects ? 'sessions_page.search_projects' : 'sessions_page.search');
    this.search.placeholder = find;
    this.search.setAttribute('aria-label', find);
    this.drawTools();
    this.drawSwitch();
    if (this.view === 'projects') {
      replace(this.bar);
      replace(this.list, projectCards(this, this.rows()));
      return;
    }
    if (this.view === 'project') {
      const p = /** @type {import('../core/projects.js').Project} */ (this.projects().find((x) => x.project === this.projectId));
      const rows = this.rows().filter((r) => r.project === p.project);
      replace(this.bar, projectView(this, p));
      replace(this.list, this.groups(rows));
      return;
    }
    // 有会话在跑时这一排常重画：排法的菜单开着的接着开着（不跟着重画一下子没了）
    const menuOpen = !!this.bar.querySelector('.sessions-sort-menu');
    this.closeSort?.();
    replace(this.bar, this.filters());
    if (menuOpen) this.sortMenu(/** @type {HTMLElement} */ (this.bar.querySelector('.sessions-sort')), false);
    replace(this.list, this.groups(this.loose()));
  }

  /** 一排筛选、右边的排法。 */
  filters() {
    const chip = (/** @type {import('../model/session-filter.js').Filter} */ f, /** @type {Node[]|string} */ label, /** @type {string|null} */ color = null) =>
      h(`button.sessions-chip${this.filter === f ? '.is-on' : ''}`, {
        type: 'button', 'aria-pressed': String(this.filter === f), style: color ? `--project-color: ${color}` : null,
        onclick: () => { this.filter = f; this.draw(); },
      }, label);
    return h('div.sessions-filters',
      h('div.sessions-chips',
        chip('all', t('sessions_page.filter_all')),
        chip('running', t('sessions_page.filter_running')),
        chip('unread', t('sessions_page.filter_unread'))),
      h('div.sessions-sort-wrap', h('button.sessions-sort', { type: 'button', 'aria-haspopup': 'menu', onclick: (/** @type {MouseEvent} */ e) => this.sortMenu(/** @type {HTMLElement} */ (e.currentTarget)) },
        h('span', t(`sessions_page.sort_${this.sort}`)), icon('chevron-down'))));
  }

  /**
   * 排法的菜单（2026-12-01 主人照推荐定：原来带着向下的箭头，点了却不出菜单、直接换成另一种）：按钮下面一小块，「按最近活动」「按创建时间」
   * 两项，现在这种打勾；点一项换、收起，点外面、按 `Esc` 收起（`Esc` 先收菜单，不关这一页）。
   * @param {HTMLElement} button @param {boolean} [focus] 打开时把焦点放到现在这一项上（重画以后接着开的不抢焦点）
   */
  sortMenu(button, focus = true) {
    const wrap = /** @type {HTMLElement} */ (button.parentElement);
    if (wrap.querySelector('.sessions-sort-menu')) return this.closeSort?.();
    /** @type {import('../model/session-filter.js').Sort[]} */
    const sorts = ['active', 'created'];
    const close = () => {
      menu.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      if (this.closeSort === close) this.closeSort = null;
    };
    this.closeSort = close;
    const outside = (/** @type {Event} */ e) => { if (!wrap.contains(/** @type {Node} */ (e.target))) close(); };
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
      button.focus();
    };
    const menu = h('div.sessions-sort-menu', { role: 'menu' }, sorts.map((s) => h(`button.sessions-sort-item${s === this.sort ? '.is-on' : ''}`, {
      type: 'button', role: 'menuitemradio', 'aria-checked': String(s === this.sort),
      onclick: () => {
        close();
        if (this.sort === s) return;
        this.sort = s;
        this.draw();
      },
    }, h('span', t(`sessions_page.sort_${s}`)), s === this.sort ? icon('check') : null)));
    wrap.append(menu);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    if (focus) /** @type {HTMLElement|null} */ (menu.querySelector('.is-on'))?.focus();
  }

  /**
   * 列表：按创建时间的照时间分组，一组一个头（滚的时候贴在顶上），组里一个会话一行；按最近活动的不分组。存档两种排法都单成最后一段，带头。
   * @param {Row[]} rows
   */
  groups(rows) {
    const now = Date.now();
    const groups = groupRows(rows, this.sort, now);
    const order = groups.flatMap((g) => g.rows.filter((r) => !r.listed).map((r) => r.session));
    if (!groups.length) return [h('div.sessions-empty', t(this.query || this.filter !== 'all' ? 'sessions_page.no_match' : 'sessions_page.empty'))];
    // 按最近活动的不分组，一条平的列表（2026-10-22 项目主人：已经照最近活动排了，不用再分「最近 / 近 7 天」）；存档那一段照样有头
    if (this.sort === 'active') {
      return groups.flatMap((g) => [g.group === ARCHIVE_GROUP ? h('div.sessions-group', t(`sidebar.groups.${g.group}`)) : null, ...g.rows.map((r) => this.row(r, order, now))]);
    }
    return groups.flatMap((g) => [
      h('div.sessions-group', t(`sidebar.groups.${g.group}`)),
      ...g.rows.map((r) => this.row(r, order, now)),
    ]);
  }

  /**
   * 一行：标题、子代理、后台任务、什么时候；多选时前面一个勾选框。
   * @param {Row} r @param {string[]} order @param {number} now
   */
  row(r, order, now) {
    const on = this.selected.has(r.session);
    const click = (/** @type {MouseEvent} */ e) => {
      if (this.selecting) {
        if (r.listed) return;
        this.selected = e.shiftKey ? range(this.selected, order, this.anchor, r.session) : toggle(this.selected, r.session);
        this.anchor = r.session;
        this.draw();
        return;
      }
      this.close();
      this.on.open(r.session);
    };
    return h(`button.sessions-row${on ? '.is-selected' : ''}`, { type: 'button', dataset: { session: r.session }, onclick: click },
      this.selecting ? h('span.sessions-check', r.listed ? null : icon(on ? 'square-check' : 'square')) : null,
      r.running ? h('span.session-run-spinner.sessions-run') : r.unread ? h('i.session-unread-dot.sessions-unread') : null,
      h(`span.sessions-name${r.title ? '' : '.is-untitled'}`, r.title ?? t('sessions_page.untitled')),
      agents(this.on.agents(r.session), this.on.agentsRunning(r.session)),
      jobs(this.on.jobs(r.session)),
      usage(r),
      h('span.sessions-when', ago(timeOf(r, this.sort), now)));
  }

  /**
   * 「导入会话…」（W-1094）：弹系统的选文件框，选了才转圈（取消了、浏览器没报取消的都不会卡在转圈上）；传、导完之前再点不算。成了的
   * 由 `App` 打开那个会话（这一页跟着关上）；没成的那一句写在大标题下面，这一页已经关了的照输入框上面的提示说。
   */
  async importBundle() {
    if (this.importing || !this.on.pickBundle || !this.on.importBundle) return;
    const ref = await this.on.pickBundle();
    if (!ref || this.importing) return;
    this.importing = true;
    this.busy(true);
    this.say(null);
    try {
      const why = await this.on.importBundle(ref);
      if (!why) return;
      if (this.isOpen()) this.say(why);
      else this.on.notice?.(why);
    } finally {
      this.importing = false;
      this.busy(false);
    }
  }

  /** 导入的按钮转不转圈：转的时候图标换成转圈、字换成「正在导入…」、点不了。 @param {boolean} on */
  busy(on) {
    this.importButton.disabled = on;
    this.importButton.classList.toggle('is-busy', on);
    this.importButton.setAttribute('aria-busy', String(on));
    replace(this.importButton, icon(on ? 'loader-circle' : 'upload'), h('span', t(on ? 'sessions_page.importing' : 'sessions_page.import')));
  }

  /** 大标题下面那一句：`null` 收掉。 @param {string|null} text */
  say(text) {
    this.note.hidden = !text;
    this.note.textContent = text ?? '';
  }

  /** 删（多选时点删除）：不问，多选当场退出，这几行一起收掉；删成的从表里拿掉，没删成的留着。 */
  async remove(ids) {
    if (!ids.length) return;
    this.selecting = false;
    this.draw();
    const gone = Promise.all(ids.map((id) => new Promise((resolve) => {
      const el = this.list.querySelector(`[data-session="${CSS.escape(id)}"]`);
      if (el instanceof HTMLElement) {
        el.style.setProperty('--h', `${el.offsetHeight}px`);
        leave(el, () => { el.remove(); resolve(undefined); });
      } else resolve(undefined);
    })));
    const done = await this.on.removeMany(ids);
    await gone;
    for (const id of done) this.on.dropped(id);
    this.selected = new Set();
    this.draw();
  }
}

/**
 * 会话表那一项里核心给的上下文用量（`context: {used, window?}`，核心 f3f30d85：最近一次主请求的输入；没说过话的、刚压完的不写，窗口查不到的不写）。 @param {any} s
 * @returns {{used: number, window: number|null}|null}
 */
function contextOf(s) {
  const c = s?.context;
  return c && typeof c.used === 'number' ? { used: c.used, window: typeof c.window === 'number' ? c.window : null } : null;
}

/**
 * 用量（2026-10-20 项目主人：写「5% · 累计 3.9k」，原来「上下文消耗 xx/xxx · 总计消耗 xk」看着乱）：前一段是上下文占窗口几成（不到 1% 的写「<1%」，
 * 窗口不知道的写用了多少），后一段累计（连同子代理）；没有的那一段不写，都没有的不画。悬停写准确的数。
 * @param {Row & {context?: {used: number, window: number|null}|null}} r
 */
function usage(r) {
  const parts = [];
  const exact = [];
  const c = r.context;
  if (c && c.used > 0) {
    parts.push(c.window ? contextPercent(c.used, c.window) : short(c.used));
    exact.push(c.window ? t('sessions_page.context', { used: c.used.toLocaleString(), window: c.window.toLocaleString() }) : t('sessions_page.context_bare', { used: c.used.toLocaleString() }));
  }
  if (r.tokens) {
    parts.push(t('sessions_page.total_short', { tokens: short(r.tokens) }));
    exact.push(t('sessions_page.total', { tokens: r.tokens.toLocaleString() }));
  }
  return parts.length ? h('span.sessions-tokens', { title: exact.join(' · ') }, parts.join(' · ')) : null;
}

/** 派过子代理的：机器人加「N 个子代理」（一层层往下都算，跑完了的也算）；有在跑的写「N 个子代理在跑」（gold）；没有的不写。 */
function agents(count, running) {
  if (running) return h('span.sessions-agents.is-running', icon('bot'), t('sessions_page.agents_running', { count: running }));
  return count ? h('span.sessions-agents', icon('bot'), t('sessions_page.agents', { count })) : null;
}

/** 后台任务在跑的：一个呼吸的点加「N 个后台任务」（和框下面那一行一样）；没有的不写。 */
function jobs(count) {
  return count ? h('span.sessions-jobs', h('i.sessions-jobs-dot'), t('sessions_page.jobs', { count })) : null;
}
