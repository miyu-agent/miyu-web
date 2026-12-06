// @ts-check
//! 输入框这一块（蓝图 `web.md`「输入框」「输入框下面那一行」「提示」「按键」「斜杠命令」）：圆角照 Claude 网页端的输入框，
//! 下面一行照 TUI 的「框下面那一行」，提示照 TUI 的「提示」。
//!
//! 按键照 `tui.md`「按键」：`Enter` 发，`Shift+Enter` 换行，输入法在选字时不算；两下 `Esc` 清空（1.5 秒内）。
//! 框里是斜杠命令的，回车执行它，不发给她（`model/commands.js` 的 `read`）；命令列表开着时 `↑` `↓` `Tab` `Enter` `Esc`
//! 先归列表（`ui/commands.js`）。焦点不在哪个输入框里时按 `/`，只把焦点放回这里，不打进这个 `/`。
//! `↑` `↓` 翻输入历史、`Ctrl+R` 开输入历史列表（蓝图「输入历史」：怎么翻是 `model/history.js` 的 `Recall`，列表在
//! `ui/history.js`）；发出去的话、执行的命令记进去，两下 `Esc` 清掉的那句单独留一份，空着按 `↑` 先拿回它。
//! 光标前面是 `@` 词时开 `@` 选文件的列表（蓝图「`@` 选文件」：词怎么认、写进去的路径在 `model/mention.js`，列表在
//! `ui/mention.js`，列、找由桥做）；选定的图片这些交给跟着话一起发的（附件）收，别的在框里写成一块 `[文件名]`（`model/blocks.js`：
//! 框底下垫一层同样排版的字给块铺底，退格、`Delete` 整块删，发出去换回路径）。光标前面是 `$` 词时开点名技能的列表（蓝图「`$` 点名技能」，
//! W-1124：词怎么认、一句话点了哪几个在 `model/skills.js`，列表在 `ui/skill-list.js`），发的时候点了的技能名交 `skills`。
//!
//! 框（`box`）上面浮着的几样挂在框上：提示、命令列表、运行状态行（`ui/pulse.js`，整页挂）；待办在框上面的流里
//! （`ui/todo.js`，整页挂）。在回答时整块带 `is-running`：提示浮到运行状态行上面，待办下面给它空出地方（`styles/dock.css`）。
//!
//! 框里写字的地方上面一排（`head`）、下面一排左边（`tools`）由整页挂软件包画的东西（附件，挂载位 `composer.head`、
//! `composer.bar`）；跟着话一起发的（`payload`，挂载位 `composer.payload`）发的时候交出来，拒了放回去（蓝图「附件」第 4 条）。
//! 框下面那一行的中间（`middle`，挂载位 `composer.footer`：后台任务的按钮）、浮在框上面的（`float`，挂载位 `composer.float`：
//! 后台任务的浮层，和命令列表同一个位置）也由整页挂。

import { h, icon, replace } from './dom.js';
import { res, t } from '../util/res.js';
import { fit, ringTip } from '../model/footer.js';
import { noStop } from '../lib/format.js';
import { read, noticeShape } from '../model/commands.js';
import { CommandList } from './commands.js';
import { Picker } from './picker.js';
import { HelpPanel, StatusPanel } from './help.js';
import { SessionList } from './session-list.js';
import { ModelMenu } from './model-menu.js';
import { ContextPop } from './context-pop.js';
import { HistoryList } from './history.js';
import { MentionList } from './mention.js';
import { SkillList } from './skill-list.js';
import { skillWordAt, filterSkills, skillsIn } from '../model/skills.js';
import { wordAt, plan, pathText, dirWord, splice, failure } from '../model/mention.js';
import { blockLabel, expand, used, erase, backdropPlan } from '../model/blocks.js';
import { keepsHeight } from '../model/grow.js';
import { Recall } from '../model/history.js';
import { show, hide, span } from '../lib/motion.js';
import { isNewline, insertNewline } from '../lib/newline.js';
import { stash } from '../model/stash.js';
import { emptyDesk } from '../model/desk.js';
import { tipsFor, pickTip } from '../model/tips.js';
import { sendTooLong } from '../core/connection.js';
import { levelNodes } from './level-glyph.js';
import { placeModel } from './model-place.js';
import { submitShell, syncShellTag } from './composer-shell.js';
import { shellCommand } from '../model/shell.js';

/** 空会话里打了、带着字就先开会话的核心命令（`commands.json` 的 `opens_session`） */
const opensSession = () => new Set((res.commands.opens_session ?? []).map((/** @type {string} */ n) => n.toLowerCase()));
/** 空会话里照核心「没有」的那一句说的核心命令（`commands.json` 的 `empty_none`） */
const emptyNone = () => new Set((res.commands.empty_none ?? []).map((/** @type {string} */ n) => n.toLowerCase()));

/**
 * @typedef {{id: string, has: () => boolean, busy: () => boolean, take: () => Record<string, any>|null, putBack: (given: any) => void,
 *   keep?: (given: any) => any, recall?: (saved: {session: string, kept: any}|null) => void, settle?: () => void,
 *   offer?: (refs: any[]) => any[], dropLast?: () => boolean, adopt?: (text: string, name: string) => boolean,
 *   stow?: () => any, unstow?: (saved: any) => void}} Payload
 *   跟着话一起发的一样（挂载位 `composer.payload` 的一件，蓝图 `web/architecture.md`）；`keep`、`recall`、`settle` 是输入历史用的：
 *   交出去的记成能存下来的样子、翻出来的换上（`null` 拿掉）、改了字留下（蓝图「输入历史」第 1、2 条）；`offer` 是 `@` 选文件交过来的
 *   本机文件，收下它认得的，交回不收的（蓝图「`@` 选文件」第 5 条）；`dropLast` 是光标在最前面按退格，拿掉最后一块，拿掉了交回 `true`；`adopt` 是一句话太长发不出去时把字转成
 *   一个叫 `name` 的文字附件，收下了交回 `true`（施工 YC-11）；`stow` 切会话时收起框里这几样（传到一半的接着传）、交回记着的（没有的 `null`），
 *   `unstow` 切回来放回去（W-1137）
 */

export class Composer {
  /**
   * @param {{send: (text: string, extra: Record<string, any>) => Promise<boolean>, interrupt: () => void, cycleLevel: () => void,
   *   unlisted: (name: string, words: string|null, opens: boolean) => Promise<'talk'|'done'|'keep'>,
   *   command: (spec: import('../model/commands.js').Spec, words: string|null) => void,
   *   history: {load: () => import('../model/history.js').Item[], save: (items: import('../model/history.js').Item[]) => void},
   *   commandsOpened?: () => void, allCommands?: () => Promise<import('../model/commands.js').Spec[]>,
   *   skills: () => Promise<import('../model/skills.js').Skill[]>,
 *   session: () => string|null, models: import('./model-menu.js').On, request: (method: string, params: any) => Promise<any>, preview: () => Record<string, any>, openUsage?: (session: string) => void, compact?: () => void, files: (plan: any, fresh: boolean, onUpdate: (found: any) => void, stale: () => boolean) => Promise<any>, where: () => {cwd: string|null, home: string|null}} on
   *   `send` 交回核心收没收；`history` 读、存输入历史（这台设备上、按账号分开）；`session` 正在看的会话；`models` 换模型的菜单问核心要列表、现在用的、选定了做什么；`files` 问核心列、找文件
   *   （`core/files.js`，没建完的先交 `onUpdate`、`stale` 说不要了就停）；`where` 这个会话的工作目录、家目录（`@` 选文件写路径照它）；
   *   `skills` 正在看的会话（空会话是不带会话的那一份）能点名的技能（`command.catalog` 的 `skills`，W-1124）
   * @param {() => import('../model/commands.js').Spec[]} specs 现在的全部斜杠命令（出厂的加软件包登记的）
   * @param {() => Payload[]} payload 现在跟着话一起发的几样（挂载位 `composer.payload`）
   */
  constructor(on, specs, payload) {
    this.on = on;
    this.specs = specs;
    this.payload = payload;
    this.running = false;
    /** 列表里没有的命令交给核心、还没回 */
    this.asking = false;
    this.esc = 0;
    /** 认领了没在回答、框里没字时的两下 `Esc` 的（软件包经 `composer.claimEscape`；整理记忆时叫停整理） @type {{hint: string, run: () => void}|null} */
    this.escapeClaim = null;
    this.noticeTimer = 0;
    /** 空着时写的那条小提示（`tips.<名字>`；`null` 是还没挑） @type {string|null} */
    this.tip = null;
    /** 锁着写的那一句（`syncLock` 照下面两样定）；软件包锁的（`lock`）；只读存档锁的（`seal`，W-1094）。`null` 是没锁 @type {string|null} */
    this.locked = null;
    /** @type {string|null} */
    this.held = null;
    /** @type {string|null} */
    this.sealed = null;
    this.input =/** @type {HTMLTextAreaElement} */ (h('textarea.composer-input', {
      rows: 1,
      spellcheck: 'false',
      onkeydown: (ev) => this.key(ev),
      // 接着打字（输入法打的也算）：帮助让开
      oninput: () => { this.help.close(); this.statusBox.close(); this.changed(); },
    }));
    this.input.placeholder = this.placeholder();
    // 一开始框里没字：先灰着（原来先是能发的蓝色，挂好了才变灰，刷新时右下角闪一下）
    this.sendButton = h('button.composer-send', { type: 'button', title: t('send'), disabled: true, onclick: () => this.submit() }, icon('arrow-up'));
    /** 只读会话（日志坏了一行，W-1138）发送按钮的位置换成的字按钮：「新开会话」 */
    this.sealButton = h('button.composer-seal-action', { type: 'button', hidden: true });
    /** @type {{label: string, run: () => void}|null} */
    this.sealAction = null;
    this.notice = h('div.composer-notice', { hidden: true });
    /** 第几句提示：等着出的被新的一句、`quiet` 顶掉了就不出 */
    this.noticeTurn = 0;
    /** 框下面左边：级别那一格一直是这一个按钮（换级别时字卷上去、换新的，见 `drawLevel`），后面是模型 */
    this.levelRoll = h('span.level-roll');
    this.levelButton = h('button.footer-level', { type: 'button', title: t('level_tip'), onclick: () => this.on.cycleLevel() }, this.levelRoll);
    this.drawnLevel = /** @type {string|null} */ (null);
    /** 级别那一格的宽度正在缓的那一段（快速连按时停掉上一次的） */
    this.levelWidth = /** @type {Animation|null} */ (null);
    /** 模型那一截是一个按钮：点了开换模型的菜单（蓝图「换模型的菜单」） */
    this.modelSep = h('span.sep', { hidden: true }, ' · ');
    this.model = h('button.footer-model', { type: 'button', hidden: true, title: t('model_menu.tip'), onclick: () => this.modelMenu.toggle(this.model) });
    this.modelMenu = new ModelMenu(on.models);
    this.left = h('span.footer-left', this.levelButton, this.modelSep, this.model);
    this.right = h('span.footer-right');
    /** 右边用量前面：挂载位 `composer.status` 挂的（扩展的界面块那一小段，软件包 `widgets`，`ui/app.js` 画进来） */
    this.status = h('span.footer-status');
    this.middle = h('span.footer-middle');
    /** 上下文、累计那两格点了开的浮窗（蓝图「上下文明细、累计按用途」） */
    this.contextPop = new ContextPop({ session: on.session, preview: on.preview, request: on.request, openUsage: on.openUsage, status: () => ({ ring: this.ring, status: this.sessionStatus }), compact: on.compact });
    /** 「压缩」按钮（卡住的时候，同 `/compact`） */
    this.compact = on.compact;
    /** 用量那一格的环（`statusFooter` 交的） @type {import('../model/footer.js').Ring|null} */
    this.ring = null;
    /** 会话状态（明细里的已压缩、缓存断裂、花费照它） @type {any} */
    this.sessionStatus = null;
    this.footer = h('div.composer-footer', this.left, this.middle, h('span.footer-end', this.status, this.right), this.modelMenu.el, this.contextPop.el);
    // 从命令列表里点的、选中回车的：记成 `/名字`
    this.menu = new CommandList({
      run: (spec, words = null) => {
        const text = `/${spec.name}${words ? ` ${words}` : ''}`;
        // 空会话里列着的核心的命令：照框里打了这一句回车（开会话的先开，别的提示开了会话才能用）
        if (spec.later) {
          this.set(text);
          this.submit();
          return;
        }
        this.remember(text);
        this.run(spec, words);
      },
      fill: (text) => this.fill(text),
      opened: () => on.commandsOpened?.(),
    }, specs);
    /** 翻输入历史（蓝图「输入历史」） */
    this.recall = new Recall(on.history.load());
    this.historyList = new HistoryList({ choose: (item) => this.chosen(item), closed: () => this.input.focus() });
    /** 会话列表（`/sessions`，蓝图「会话列表」）：数据、打开一个由整页给 */
    this.sessionList = new SessionList({ ...on.sessions, closed: () => this.input.focus() });
    /** `@` 选文件（蓝图「`@` 选文件」）：现在的词（`key` 是位置加字）、`Esc` 关掉的那个词、问到第几次（旧的回来了不要） */
    this.mention = new MentionList({ pick: (entry, how) => this.pickFile(entry, how), dismiss: () => this.dismissMention() });
    this.mentionAt = /** @type {{start: number, end: number, word: string, key: string}|null} */ (null);
    this.mentionDismissed = /** @type {string|null} */ (null);
    this.mentionSeq = 0;
    this.mentionTimer = 0;
    /** `$` 点名技能（蓝图「`$` 点名技能」，W-1124）：现在的词、`Esc` 关掉的那个词、问到第几次（同 `@`） */
    this.skillList = new SkillList({ pick: (skill) => this.pickSkill(skill), dismiss: () => this.dismissSkill() });
    this.skillAt = /** @type {{start: number, end: number, word: string, key: string}|null} */ (null);
    this.skillDismissed = /** @type {string|null} */ (null);
    this.skillSeq = 0;
    /** 正在看的会话能点名的技能（整页问回来就推进来，`setSkills`）：发的时候照它认点了哪几个，不等 @type {import('../model/skills.js').Skill[]} */
    this.knownSkills = [];
    /** 框里的文件块：名字 → 写进话里的路径（发出去换回去；发成了清掉） */
    this.blocks = /** @type {Map<string, string>} */ (new Map());
    /** 框底下垫的那层字：和框同样排版，只给块铺底（框里的字是框自己画的） */
    this.backdrop = h('div.composer-backdrop', { 'aria-hidden': 'true' });
    /** 那层上一次画的（`model/blocks.js` 的 `backdropPlan`；记在这里比，不写进 HTML 属性） @type {{text: string, labels: string}|null} */
    this.backdropDrawn = null;
    this.input.addEventListener('scroll', () => { this.backdrop.scrollTop = this.input.scrollTop; });
    /** 上一次量高度时的字、超没超过最高、行高（`grow` 照它定要不要量，`model/grow.js`）；框变宽变窄了作废 @type {{text: string, full: boolean, line: number}|null} */
    this.measured = null;
    let width = -1;
    new ResizeObserver(([e]) => {
      if (e.contentRect.width !== width) this.measured = null;
      width = e.contentRect.width;
    }).observe(this.input);
    /** 选一样的浮层（`/language`）：和命令列表同一个位置 */
    this.picker = new Picker();
    /** 帮助（`/help`）：和命令列表同一个位置 */
    this.help = new HelpPanel();
    /** `/status` 的会话状态（同帮助的浮层） */
    this.statusBox = new StatusPanel({ copy: (text) => on.copyText?.(text) });
    this.head = h('div.composer-head');
    this.tools = h('span.composer-tools');
    /** 发送按钮左边挨着的（挂载位 `composer.send_side`：语音的麦克风；2026-11-10 项目主人：麦克风挪到发送左边，W-1139） */
    this.sendSide = h('span.composer-send-side');
    this.float = h('div.composer-float');
    /** 占着整个框的（挂载位 `composer.takeover`：确认和提问的抽屉）；有东西占着时框里原来的让出来（`takeover`） */
    this.takeoverEl = h('div.composer-takeover');
    /** 跳到底部（蓝图「输入框」）：浮在框上沿正中，正文离底部远了才露；点了做什么由整页接（`onJump`） */
    this.jumpButton = h('button.composer-jump', { type: 'button', hidden: true, title: t('jump_bottom'), 'aria-label': t('jump_bottom'), onclick: () => this.onJump?.() }, icon('arrow-down'));
    /** Ctrl+S 暂存着的（`model/stash.js`）：只在这个页面里；存着时框下面那一排左边一个保存图标，悬停看那句，点了取回 */
    this.stashed = /** @type {import('../model/stash.js').Draft|null} */ (null);
    this.stashChip = h('button.composer-stash', { type: 'button', hidden: true, onclick: () => { this.toggleStash(); this.input.focus(); } }, icon('save'));
    /** 框里头一个字是 `!`（跑命令）时露的小标签：回车是跑命令（`composer-shell.js`） */
    this.shellTag = h('span.composer-shell', { hidden: true });
    this.field = h('div.composer-field', this.backdrop, this.input);
    this.box = h('div.composer', this.notice, this.jumpButton, this.takeoverEl, this.head, this.field, this.bar = h('div.composer-bar', h('div.composer-left', this.tools, this.stashChip, this.shellTag), this.sealButton, this.sendSide, this.sendButton), this.menu.el, this.picker.el, this.help.el, this.statusBox.el, this.historyList.el, this.sessionList.el, this.mention.el, this.skillList.el, this.float);
    /** 只能看的会话（W-1168）：框里原来的、框下面那一行都收起，只写这一句 */
    this.watchLine = h('p.composer-watch', { hidden: true });
    this.box.append(this.watchLine);
    this.el = h('div.composer-dock', this.box, this.footer);
    // 手机上模型挪进框里附件后面（`model-place.js`）
    placeModel({ model: this.model, left: this.left, bar: this.bar });
    this.parts = /** @type {{key: string, text: string}[]} */ ([]);
    /** 撤销时放回框里的那句：恢复时还没动过的收回去（`tui.md`「输入框」第 7 条）。 */
    this.putBackText = /** @type {string|null} */ (null);
    // 那一行变宽变窄、中间的按钮出现消失：右边重新挑放得下的
    const fit = new ResizeObserver(() => this.drawRight());
    fit.observe(this.footer);
    fit.observe(this.middle);
    document.addEventListener('keydown', (ev) => this.slash(ev));
    // 光标挪了（点、左右键）：照光标前面的词重看要不要开 `@` 选文件
    document.addEventListener('selectionchange', () => { if (document.activeElement === this.input) this.syncMention(); });
  }

  focus() { this.input.focus(); }

  /** 跳到底部的按钮露不露（出来、收起照「动效」）。 @param {boolean} on */
  showJump(on) {
    if (on === !this.jumpButton.hidden && !this.jumpButton.classList.contains('is-leaving')) return;
    if (on) show(this.jumpButton);
    else hide(this.jumpButton);
  }

  /** Ctrl+S：框里的字和文件块存起来、取回来、互换（`model/stash.js`）；存着东西时框下面那一排左边露一个保存图标。 */
  toggleStash() {
    const text = this.input.value;
    const current = { text, blocks: /** @type {[string, string][]} */ ([...this.blocks].filter(([label]) => text.includes(label))) };
    const r = stash(current, this.stashed);
    this.stashed = r.stashed;
    if (r.said !== 'empty') {
      this.input.value = r.input.text;
      this.blocks = new Map(r.input.blocks);
      this.input.setSelectionRange(r.input.text.length, r.input.text.length);
      this.changed();
    }
    this.syncStash();
    if (r.said === 'stashed' || r.said === 'empty') this.say(t(`stash.${r.said}`));
  }

  /** 暂存的图标：露不露，悬停看整句（读屏的照第一行） */
  syncStash() {
    const text = this.stashed?.text ?? '';
    const line = text.split('\n').find((x) => x.trim()) ?? '';
    this.stashChip.hidden = !this.stashed;
    this.stashChip.title = `${text}\n${t('stash.hint')}`;
    this.stashChip.setAttribute('aria-label', t('stash.restore', { text: line.trim() }));
  }

  /**
   * 挂载位 `composer.takeover` 占不占着框（蓝图「确认和提问」第 2 条）：占着时框里原来的（附件那一排、写字的地方、下面一排）
   * 让出来，字和附件留着；框的高度缓过去（`--takeover-ms`）；收回时焦点回到写字的地方。
   * @param {boolean} open
   */
  takeover(open) {
    if (this.taken === open) return;
    this.taken = open;
    const box = this.box;
    // 写字的地方正在变高变矮（从命令打开的：框里的字刚清掉，正往回缩）：从变之前的高度长过去，不先缩一下再长
    const style = getComputedStyle(this.input);
    const moving = this.settledBox && performance.now() - this.settledBox.at < span(style.transitionDuration, style.transitionDelay);
    const from = open && moving ? this.settledBox.height : box.offsetHeight;
    const ms = parseFloat(getComputedStyle(box).getPropertyValue('--takeover-ms')) || 0;
    const motion = !!ms && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 收的时候抽屉照原样留一份、贴着框的下沿淡掉，框的上沿往下收（同打开时倒过来）；原来一收起抽屉就没了，空着的白框缩回去，看着像弹一下
    // （2026-10-20 项目主人：点取消以后收起的动画会弹）
    const ghost = !open && motion && this.takeoverEl.childNodes.length ? h('div.composer-takeover-ghost', { 'aria-hidden': 'true' }, this.takeoverEl.cloneNode(true)) : null;
    box.classList.toggle('is-taken', open);
    // 收回来：写字的地方先照现在的字定好高度（不放它自己的高度过渡），再量框缓到多高；原来缓完框才量，写字的地方在缓的时候量错
    // 成一大截，框收完又长高、再缩回去（2026-10-23 逐帧录出来：批准以后框抖一下）
    if (!open) {
      const was = this.input.style.transition;
      this.input.style.transition = 'none';
      this.changed();
      void this.input.offsetHeight;
      this.input.style.transition = was;
    }
    const to = box.offsetHeight;
    if (from && to && from !== to && motion) {
      // 缓的时候里面的东西贴着框的下沿（`is-morphing`）：上沿往上长把抽屉从上面露出来，收的时候上沿往下收
      box.classList.add('is-morphing');
      if (ghost) {
        box.append(ghost);
        // 框收得差不多了才淡掉：一开始就淡，底下写字的地方透出来和抽屉的字叠在一起
        ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' });
      }
      box.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: ms, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
        .finished.catch(() => {}).finally(() => {
          box.classList.remove('is-morphing');
          ghost?.remove();
        });
    }
    if (!open) this.input.focus();
  }

  /** 在回答时：框里有字照样发（先排着，蓝图「排队的消息」），空着的发送按钮变成打断；命令照常能执行。 */
  setRunning(running) {
    this.running = running;
    this.el.classList.toggle('is-running', running);
    this.syncButton();
  }

  /** 发送按钮：框里没字、也没有跟着发的，在回答时是打断，不在回答时灰着；跟着发的还在准备（附件在传）也灰着。 */
  syncButton() {
    const parts = this.payload();
    const empty = this.input.value.trim() === '' && !parts.some((p) => p.has());
    const stop = this.running && empty;
    this.sendButton.toggleAttribute('disabled', (empty && !stop) || parts.some((p) => p.busy()));
    if (this.sendButton.classList.contains('is-stop') === stop) return;
    this.sendButton.classList.toggle('is-stop', stop);
    this.sendButton.title = t(stop ? 'interrupt' : 'send');
    replace(this.sendButton, stop ? h('span.stop-mark') : icon('arrow-up'));
  }

  /** 字变了：命令列表照它开关；跟着字长高，最多 `composer_max_rows` 行，再多在框里滚。翻出来的字改了：不在翻了，跟着回来的附件留下。 */
  changed() {
    if (this.recall.shown != null && this.input.value !== this.recall.shown) {
      this.recall.reset();
      for (const p of this.payload()) p.settle?.();
    }
    this.menu.update(this.input.value);
    if (this.shellTag) syncShellTag(this);
    this.grow();
    this.drawBlocks();
    this.syncButton();
    this.syncMention();
  }

  /**
   * 照框里的字量一次高度（字没变也量）：字号、行高、内边距变了的时候调，比如主题换了、主题的样式刚读到（2026-11-11 项目主人：
   * Claude 风格刷新以后框里的字偏下、按钮偏上——高度是主题的变量写上以前量的，一直留到下一次打字）。
   */
  fit() {
    const el = this.input;
    // 还没挂进页面时量不出高度（是 0），挂上以后由页面再调一次
    if (!el.isConnected) return;
    this.measure(parseFloat(getComputedStyle(el).lineHeight) || 24);
  }

  /**
   * 字变了跟着长高：框已经到最高、字只增不减的不量（只加字不会变矮；量一次浏览器要把整段字同步排两三遍，粘了一大段以后每打一个字
   * 都卡，W-1237）；别的照 `fit` 量。
   */
  grow() {
    const el = this.input;
    if (!el.isConnected) return;
    const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
    if (keepsHeight(this.measured, el.value, el.selectionEnd ?? el.value.length, line)) {
      this.measured = { ...this.measured, text: el.value };
      return;
    }
    this.measure(line);
  }

  /** 照行高 `line` 量一次、定高度，记下这一次的（`grow` 拿它比）。 @param {number} line */
  measure(line) {
    const el = this.input;
    const max = line * res.layout.composer_max_rows;
    // 变高变矮缓过去（蓝图「动效」，CSS 的 height 过渡）：量新高度要先放开成 auto，量完放回原来的高度、让浏览器记住起点，再定
    // 新的高度；字多过最多那几行的才在框里滚，平时不出滚动条（变高的那一下不闪一根）
    const from = el.offsetHeight;
    // 记下变之前框有多高：紧接着被抽屉占了的，从这个高度长过去，不先缩一下（`takeover`）
    this.settledBox = { height: this.box.offsetHeight, at: performance.now() };
    el.style.height = 'auto';
    // 取整到像素：最多那几行的高带小数（行高 1.6），量回来的 offsetHeight 是整数，不取整的话到了最高以后每打一个字两头差一点，
    // 框的底边上下抖一个像素（2026-10-31 项目主人）
    const to = Math.ceil(Math.min(el.scrollHeight, max));
    const full = el.scrollHeight > max;
    el.style.overflowY = full ? 'auto' : 'hidden';
    this.measured = { text: el.value, full, line };
    if (from && from !== to) {
      el.style.height = `${from}px`;
      void el.offsetHeight;
    }
    el.style.height = `${to}px`;
  }

  /**
   * 回车、点发送：斜杠命令执行它；像命令、没有这个命令的提示「命令不存在」，字留着；别的照普通的话发（蓝图「命令列表」第 4、5 条）。
   * 跟着发的（附件）交出来合进参数；还在准备的不发；核心拒了的放回去（蓝图「附件」第 4 条）。
   */
  /**
   * 锁住（占位字换成 `text`，打不了字、发不了话），`null` 解锁照原来的占位字。软件包（setup：没选人格、预设，整理会话）锁的走这里。
   * @param {string|null} text
   */
  lock(text) {
    this.held = text;
    this.syncLock();
  }

  /**
   * 正在看的会话只能看（通讯平台上的群、私聊，W-1168）：框里原来的、框下面那一行都收起，换成一行字；`null` 放回来。照会话走、由
   * `App` 每画一次交一次。
   * @param {string|null} text
   */
  watch(text) {
    this.el.classList.toggle('is-watch', !!text);
    this.watchLine.textContent = text ?? '';
    this.watchLine.hidden = !text;
  }

  /**
   * 正在看的会话是只读存档（核心 SE-1 下，W-1094）：同 `lock`，框换成一行字。照会话走、由 `App` 每画一次交一次；和软件包锁的分开记，
   * 软件包换会话时 `lock(null)` 解不掉它，它解开也不把软件包锁的解掉。两样都有的写存档这一句。日志坏了一行的只读会话（核心 YC-6，W-1138）
   * 同样锁，另给 `action`：发送按钮那里换成一个字按钮（「新开会话」）。
   * @param {string|null} text @param {{label: string, run: () => void}|null} [action]
   */
  seal(text, action = null) {
    this.sealed = text;
    this.sealAction = action;
    this.syncLock();
  }

  /** 照 `seal`、`lock` 定锁没锁、写哪一句；没变的不动（`seal` 每画一次都来）。 */
  syncLock() {
    const text = this.sealed || this.held || null;
    const action = this.sealed ? this.sealAction ?? null : null;
    this.sealButton.hidden = !action;
    this.sendButton.hidden = !!action;
    // 只读会话里说不了话：发送左边挨着的（麦克风）一起收起
    this.sendSide.hidden = !!action;
    if (action) {
      this.sealButton.textContent = action.label;
      this.sealButton.onclick = () => action.run();
    }
    if (text === this.locked) return;
    this.locked = text;
    this.input.disabled = !!text;
    this.input.placeholder = text ?? this.placeholder();
    this.syncButton();
  }

  /** 空着时的占位字：一条小提示（`model/tips.js`，2026-10-24 项目主人定：不再写「给 X 发消息」）；还没挑的先挑一条。 */
  placeholder() {
    if (this.tip == null) this.pickFrom(this.tipList(), null);
    return this.tip ? t(`tips.${this.tip}`) : '';
  }

  /** 照这一份挑一条，记下是照哪一份挑的（`freshTips` 拿它比） @param {string[]} list @param {string|null} last */
  pickFrom(list, last) {
    this.tip = pickTip(list, last, Math.random());
    this.tipFrom = list.join();
  }

  /**
   * 能提的变了（附件包挂上、模型名露出来、技能表到了：构造时先挑的那一条是照没有它们的那一份挑的，W-1190 走查测出手机上附件、模型那两条
   * 一直轮不到）：框空着、没锁着时照新的一份重挑一条；没变的不动。底栏每画一次看一眼。
   */
  freshTips() {
    if (this.input.value !== '' || this.locked) return;
    const list = this.tipList();
    if (list.join() === this.tipFrom) return;
    this.pickFrom(list, this.tip ?? null);
    this.input.placeholder = this.placeholder();
  }

  /**
   * 现在有的几条：附件照软件包挂没挂上（挂载位 `composer.payload` 的 `attachments`）；有能点名的技能才提 `$`（W-1126；构造时先挑一条，那时技能表还没建）；
   * 主要指针是手指的不出要按键的、换手机的说法（W-1082、W-1190），框下面露着模型名的多一条点它换模型
   */
  tipList() {
    return tipsFor({ attachments: this.payload().some((p) => p.id === 'attachments'), skills: !!this.knownSkills?.length,
      touch: matchMedia('(pointer: coarse)').matches, model: !!this.model && !this.model.hidden });
  }

  /** 换一条小提示（换会话、发完一句框又空了）：不和上一条一样；锁着的照旧写锁的字。 */
  newTip() {
    this.pickFrom(this.tipList(), this.tip ?? null);
    if (!this.locked) this.input.placeholder = this.placeholder();
  }

  async submit() {
    if (this.locked) return this.say(this.locked);
    const text = this.input.value;
    // 头一个字是 `!` 的是跑命令（`composer-shell.js`）：不认斜杠命令、不当话发
    if (shellCommand(text) !== null) {
      await submitShell(this, text);
      return;
    }
    // 空会话才看「要等会话的」那几个名字：刚开出会话、核心的命令表还没照它重问回来时，它们照列表里没有的交核心
    const line = read(this.specs(), text, this.on.session() ? undefined : this.on.laterCommands?.(), opensSession(), emptyNone());
    if (line.kind === 'command') {
      this.remember(text);
      this.run(line.spec, line.words);
      return;
    }
    if (line.kind === 'unknown') {
      this.say(t('commands.unknown'));
      return;
    }
    // 列表里没有的：外面问核心；核心也不认、带着字的照普通的话往下发
    if (line.kind === 'unlisted') {
      // 等核心回的时候再按回车不再问一次
      if (this.asking) return;
      this.asking = true;
      let kind;
      try {
        kind = await this.on.unlisted(line.name, line.words, !!line.opens);
      } finally {
        this.asking = false;
      }
      // 没有这个命令（`keep`）：字留在框里；做了、被拒了的照命令清掉框（等的时候改了字的不冲掉）
      if (kind === 'done') {
        this.remember(text);
        if (this.input.value === text) this.set('');
      }
      if (kind !== 'talk') return;
    }
    if (line.kind === 'later') {
      this.say(t('commands.needs_session'));
      return;
    }
    // 空会话里只打了开会话的命令（`/loop`）：提示写上内容，框里留着 `/loop `、光标在后面（2026-10-17 项目主人）
    if (line.kind === 'needs_words') {
      this.say(t(`commands.needs_words.${line.spec.name}`) === `commands.needs_words.${line.spec.name}` ? t('commands.needs_session') : t(`commands.needs_words.${line.spec.name}`));
      this.set(`/${line.spec.name} `);
      return;
    }
    // 它的固定写法（`/loop off`）、`/todo`：还没有会话就还没有那样东西，照核心「没有」的那一句（核心资源的 `commands/loop-none`、
    // `commands/todo-none`，`human.get` 不给，网页照抄一份，测试对着核心的资源查），不开会话
    if (line.kind === 'empty_fixed') {
      const key = `commands.empty_fixed.${line.spec.name}`;
      this.say(t(key) === key ? t('commands.needs_session') : t(key));
      // 和开着的会话里核心拒了的命令一样：记进输入历史、清掉框
      this.remember(text);
      this.set('');
      return;
    }
    const parts = this.payload();
    const busy = parts.find((p) => p.busy());
    if (busy) {
      // 在准备什么由那个包说（附件在找文件位置时另有一句）；没说的照「附件上传中」
      this.say(busy.busyText?.() ?? t('payload_busy'));
      return;
    }
    // 软件包说这一句现在发不出去（附件里有一块还没有路径，蓝图「附件」第 10 条）：照它说的写一句，不发
    const blocked = parts.map((p) => p.blocked?.()).find(Boolean);
    if (blocked) {
      this.say(blocked);
      return;
    }
    if (text.trim() === '' && !parts.some((p) => p.has())) {
      // 在回答、框里空着：发送按钮是打断
      if (this.running) this.on.interrupt();
      return;
    }
    // 点了名的技能（`$名字`，W-1124）：照先后交 `skills`，字照原样发
    const skills = skillsIn(text, this.knownSkills.map((s) => s.name));
    const taken = parts.map((p) => ({ p, given: p.take() })).filter((x) => x.given);
    // 文件块换回路径写在原来的位置（蓝图「`@` 选文件」第 5 条）
    const blocks = used(text, this.blocks);
    const sent = expand(text, this.blocks);
    const along = Object.assign({}, ...taken.map((x) => x.given), skills.length ? { skills } : {});
    // 整条请求超过协议一行 1 MiB 的（施工 YC-11，压测报告 F5）：不发；附件收得下的转成一个文字附件放进框里，人再按回车发，收不下的字留在框里
    if (sendTooLong(sent, along)) {
      for (const x of taken) x.p.putBack(x.given);
      const name = pastedName(new Date());
      if (parts.some((p) => p.adopt?.(sent, name))) {
        this.set('');
        this.blocks = new Map();
        this.say(t('too_long_attached', { name }));
      } else {
        this.say(t('too_long'));
      }
      return;
    }
    this.set('');
    const ok = await this.on.send(sent, along);
    // 记进输入历史：框里的样子加上用到的块（翻出来照样是块）；发成了的连带过去的附件（核心存好的那一份、发在哪个会话；
    // 新会话发了才有编号）
    const kept = ok ? taken.map((x) => [x.p.id, x.p.keep?.(x.given)]).filter(([, v]) => v) : [];
    const session = this.on.session();
    const extra = {
      ...(kept.length && session ? { session, parts: Object.fromEntries(kept) } : {}),
      ...(blocks.length ? { blocks, sent } : {}),
    };
    this.remember(text, Object.keys(extra).length ? extra : null);
    if (ok) {
      this.blocks = new Map();
      if (this.input.value === '') this.newTip();
      return;
    }
    // 拒了：字放回去（框里又写了的不覆盖），附件放回去
    if (this.input.value === '') this.set(text);
    for (const x of taken) x.p.putBack(x.given);
  }

  /** 执行一条命令：框清空，命令不进正文、不发给她。 */
  run(spec, words) {
    this.set('');
    this.on.command(spec, words);
  }

  /** 换掉框里的字，光标放在末尾。 */
  set(text) {
    this.input.value = text;
    this.input.setSelectionRange(text.length, text.length);
    this.putBackText = null;
    this.changed();
  }

  /** `Tab` 补全命令：名字填进框里，焦点留着。 */
  fill(text) {
    this.set(text);
    this.input.focus();
  }

  /**
   * 撤销成了：撤掉的那句放回来、整段选中，直接打字就替换掉它；带的附件回到框里那一排（核心存好的那一份，不用重新传）。框里已经有字、
   * 有附件的不动（`tui.md`「输入框」第 7 条）。
   * @param {string} said
   * @param {{session: string, parts: Record<string, any>}|null} [carried] 跟着那句话的东西，照挂载位 `composer.payload` 的编号分开
   */
  putBack(said, carried = null) {
    if (this.input.value !== '' || this.payload().some((p) => p.has())) return;
    // 在输入历史里找得到的（发出去的样子一样），照框里的样子放回来：块还是块
    const hit = said ? this.recall.items.find((x) => x.sent === said) : null;
    for (const [label, path] of hit?.blocks ?? []) this.blocks.set(label, path);
    const text = hit ? hit.text : said;
    this.set(text);
    this.putBackText = text;
    // 附件：照输入历史翻出来的那条路放回来，再留下（当成自己放的，翻历史不会把它们换掉）
    if (carried) {
      for (const p of this.payload()) {
        const kept = carried.parts[p.id];
        if (!kept?.length) continue;
        p.recall?.({ session: carried.session, kept });
        p.settle?.();
      }
    }
    this.input.select();
  }

  /**
   * 切会话（W-1137，`model/desk.js`）：交出框里这个会话的那一份——字、光标、文件块、`Ctrl+S` 暂存的、撤销放回来的那句、翻输入历史翻到哪
   * 和两下 `Esc` 清掉的那句、跟着话发的几样（挂载位 `composer.payload` 能 `stow` 的：附件，传到一半的接着传）——框回到空的；开着的
   * 命令列表、`@`、`$`、输入历史的列表关掉。
   * @returns {import('../model/desk.js').Desk}
   */
  takeDesk() {
    /** @type {Record<string, any>} */
    const parts = {};
    for (const p of this.payload()) {
      const saved = p.stow?.();
      if (saved != null) parts[p.id] = saved;
    }
    const r = this.recall;
    const desk = {
      text: this.input.value, start: this.input.selectionStart ?? 0, end: this.input.selectionEnd ?? 0,
      blocks: /** @type {[string, string][]} */ ([...this.blocks]), stashed: this.stashed, putBackText: this.putBackText,
      recall: { at: r.at, shown: r.shown, draft: r.draft, cleared: r.cleared, prefix: r.prefix }, parts,
    };
    Object.assign(r, { at: -1, shown: null, draft: '', cleared: null, prefix: null });
    this.blocks = new Map();
    this.stashed = null;
    this.syncStash();
    this.esc = 0;
    this.historyList.close();
    this.dismissMention();
    this.dismissSkill();
    this.mentionDismissed = null;
    this.skillDismissed = null;
    this.set('');
    return desk;
  }

  /** 切回来：放回这个会话记着的那一份（`takeDesk` 交出去的）；`null` 的框照空的。 @param {import('../model/desk.js').Desk|null} desk */
  putDesk(desk) {
    if (!desk || emptyDesk(desk)) return;
    this.blocks = new Map(desk.blocks);
    this.stashed = desk.stashed;
    this.syncStash();
    Object.assign(this.recall, desk.recall);
    for (const p of this.payload()) {
      if (desk.parts[p.id] != null) p.unstow?.(desk.parts[p.id]);
    }
    this.input.value = desk.text;
    this.input.setSelectionRange(Math.min(desk.start, desk.text.length), Math.min(desk.end, desk.text.length));
    this.putBackText = desk.putBackText;
    this.changed();
  }

  /** 恢复了：撤销时放回来的那句还没动过的，收回去，免得回车再发一遍。 */
  takeBack() {
    if (this.putBackText != null && this.input.value === this.putBackText) this.set('');
    this.putBackText = null;
  }

  /**
   * 焦点不在哪个输入框里时按 `/`：只把焦点放回输入框、光标在末尾，不打进这个 `/`（蓝图「按键」，2026-09-30 项目主人定）。
   */
  slash(ev) {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing || ev.defaultPrevented || this.taken) return;
    const at = /** @type {HTMLElement|null} */ (ev.target);
    if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
    ev.preventDefault();
    this.input.focus();
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
  }

  key(ev) {
    if (ev.isComposing || ev.keyCode === 229) return;
    // Ctrl+S 暂存：有字存起来、空着取回来、两边都有互换（照 TUI）
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      this.toggleStash();
      return;
    }
    // Ctrl+J 换行（照 TUI；Shift+Enter 由框自己换）
    if (ev.ctrlKey && isNewline(ev)) {
      ev.preventDefault();
      insertNewline(this.input);
      return;
    }
    if (this.mention.key(ev)) return;
    if (this.skillList.key(ev)) return;
    // 框里只有一个命令名（`/loop`）、历史里有它带参数的：↑ 翻那几条，不归命令列表（2026-10-17 项目主人）
    const recall = ev.key === 'ArrowUp' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && this.recall.prefixed(this.input.value);
    if (!recall && this.menu.key(ev)) return;
    // ↑ ↓：翻输入历史；不接的归浏览器挪光标
    if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const up = ev.key === 'ArrowUp';
      const text = up ? this.recall.older(this.input.value, this.caret()) : this.recall.newer(this.input.value, this.caret());
      if (text == null) return;
      ev.preventDefault();
      this.put(text);
      this.bring(this.recall.item());
      return;
    }
    // 块整块删：光标在块后面退格、在块前面 Delete（蓝图「`@` 选文件」第 5 条）
    if ((ev.key === 'Backspace' || ev.key === 'Delete') && !ev.ctrlKey && !ev.metaKey && !ev.altKey && this.input.selectionStart === this.input.selectionEnd) {
      const labels = [...this.blocks.keys()].filter((l) => this.input.value.includes(l));
      const cut = erase(this.input.value, this.input.selectionStart, labels, ev.key === 'Backspace' ? 'back' : 'forward');
      if (cut) {
        ev.preventDefault();
        this.input.value = cut.value;
        this.input.setSelectionRange(cut.caret, cut.caret);
        this.changed();
        return;
      }
    }
    // 光标在最前面（没选着字）按退格：拿掉最后一张附件（卡排在字的前面，照 TUI 退格整块删块；蓝图「附件」第 3 条）
    if (ev.key === 'Backspace' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && this.input.selectionStart === 0 && this.input.selectionEnd === 0) {
      if (this.payload().some((p) => p.dropLast?.())) ev.preventDefault();
      return;
    }
    // Ctrl+R：输入历史列表（只在这个框里接，别处照浏览器的刷新）
    if (ev.key.toLowerCase() === 'r' && ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey) {
      ev.preventDefault();
      this.openHistory();
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      this.submit();
      return;
    }
    // Tab、Shift+Tab：换下一级权限（照 TUI；命令列表开着时 Tab 由列表补全，上面已经接走了）
    if (ev.key === 'Tab' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      this.on.cycleLevel();
      return;
    }
    // 两下 Esc：在回答时打断（框里有没有字都算），没在回答、有字时清空；没在回答、没有字时交给认领了它的软件包（整理记忆时叫停整理）
    const claim = !this.running && this.input.value === '' ? this.escapeClaim : null;
    if (ev.key !== 'Escape' || (!this.running && this.input.value === '' && !claim)) return;
    ev.preventDefault();
    const now = Date.now();
    if (now - this.esc < res.layout.esc_window_ms) {
      this.esc = 0;
      if (claim) claim.run();
      else if (this.running) this.on.interrupt();
      else {
        // 清掉的那句单独留一份：空着按 ↑ 先拿回它
        this.recall.clear(this.input.value);
        this.set('');
        this.say(t('cleared'));
      }
      return;
    }
    this.esc = now;
    this.say(claim ? claim.hint : t(this.running ? 'esc_interrupt_hint' : 'esc_clear_hint'));
  }

  /** 光标在哪：在最前面（没选着字）、前面没有换行、后面没有换行（`Recall` 照它定翻不翻）。 */
  caret() {
    const { value, selectionStart: a, selectionEnd: b } = this.input;
    const none = a === b;
    return { start: none && a === 0, first: none && !value.slice(0, a).includes('\n'), last: none && !value.slice(b).includes('\n') };
  }

  /** 翻出来的放进框里，光标在末尾；是命令的不弹命令列表（字改了照常弹）。 */
  put(text) {
    this.menu.menu.dismiss(text);
    this.set(text);
  }

  /**
   * 翻到的那一条带的附件回到框里（换掉上一次跟着翻出来的）；`null`（没发的那句、拿回的清掉的那句）只拿掉跟着翻出来的。
   * @param {import('../model/history.js').Item|null} item
   */
  bring(item) {
    for (const [label, path] of item?.blocks ?? []) this.blocks.set(label, path);
    this.drawBlocks();
    for (const p of this.payload()) p.recall?.(item?.session && item.parts?.[p.id] ? { session: item.session, kept: item.parts[p.id] } : null);
  }

  /** 发出去了一句（话或命令）：记进输入历史（带过去的附件一起），存下来。 */
  remember(text, extra = null) {
    this.recall.record(text, Date.now(), res.layout.history_max, extra);
    this.on.history.save(this.recall.items);
  }

  /** `Ctrl+R`：开输入历史列表（和命令列表、选语言的浮层不同时开）；还没发过话的只提示一句。 */
  openHistory() {
    if (!this.recall.items.length) {
      this.say(t('history.empty'));
      return;
    }
    this.picker.close();
    this.help.close();
    this.menu.menu.dismiss(this.input.value);
    this.menu.update(this.input.value);
    this.historyList.show(this.recall.items);
  }

  /** `/status`：开会话状态（和别的浮层不同时开）。 @param {import('../model/status.js').Row[]} rows */
  openStatus(rows) {
    this.picker.close();
    this.help.close();
    this.historyList.close();
    this.sessionList.close();
    this.menu.menu.dismiss(this.input.value);
    this.menu.update(this.input.value);
    this.statusBox.show(rows);
  }

  /** `/help`：开帮助（和别的浮层不同时开），列现在的全部命令和按键。 */
  async openHelp() {
    this.picker.close();
    this.statusBox.close();
    this.historyList.close();
    this.sessionList.close();
    this.menu.menu.dismiss(this.input.value);
    this.menu.update(this.input.value);
    // 帮助列全部：核心认的全部（不照会话筛），问不到的照现在的
    this.help.show((await this.on.allCommands?.().catch(() => null)) ?? this.specs());
  }

  /** `/sessions`：开会话列表（和命令列表、选语言、输入历史列表不同时开），带着 `/sessions 词` 的词搜。 */
  openSessions(query = '') {
    this.picker.close();
    this.help.close();
    this.historyList.close();
    this.menu.menu.dismiss(this.input.value);
    this.menu.update(this.input.value);
    this.sessionList.show(query.trim());
  }

  /** 列表里选定了一条：放进框里，带的附件回到框里、留下；框里原来有字的记进输入历史，不丢。 */
  chosen(item) {
    const had = this.input.value;
    if (had.trim() && had !== item.text) this.remember(had);
    this.recall.reset();
    this.put(item.text);
    this.bring(item);
    for (const p of this.payload()) p.settle?.();
    this.input.focus();
  }

  /**
   * `@` 选文件：光标前面是 `@` 词（没选着字）的，隔一小会儿（`mention_delay_ms`）问桥列、找，旧的回来了不要；开列表时带
   * `fresh`（清单隔一阵的重建）。不是的、命令列表或输入历史列表开着的关掉；`Esc` 关掉的那个词没变就一直关着。
   */
  syncMention() {
    this.syncSkill();
    const el = this.input;
    const w = el.selectionStart === el.selectionEnd ? wordAt(el.value, el.selectionStart) : null;
    if (!w || this.menu.open || this.historyList.open || this.sessionList.open) {
      if (!w) this.mentionDismissed = null;
      this.mentionAt = null;
      this.mentionSeq += 1;
      this.mention.close();
      return;
    }
    const key = `${w.start}:${w.word}`;
    if (key === this.mentionDismissed || key === this.mentionAt?.key) return;
    const fresh = !this.mention.open;
    this.mentionAt = { ...w, key };
    const seq = ++this.mentionSeq;
    clearTimeout(this.mentionTimer);
    this.mentionTimer = window.setTimeout(async () => {
      // 词变了（又打了字、关掉了）就不要了：清单没建完时接着问的也停
      const stale = () => seq !== this.mentionSeq;
      const show = (/** @type {any} */ found) => { if (!stale()) this.mention.show({ word: w.word, ...found }); };
      // 问不到的写清楚为什么（核心太旧、目录读不了、数据目录不列……），不画成空列表
      show(await this.on.files(plan(w.word), fresh, show, stale)
        .catch((err) => ({ items: [], partial: false, layer: false, error: failure(err) })));
    }, res.layout.mention_delay_ms);
  }

  /**
   * `$` 点名技能（蓝图「`$` 点名技能」第 2 条）：光标前面是 `$` 词（没选着字）的，问能点名的技能（开着的列表照新的字重筛），照名字筛了画；
   * 一个技能都没有的（旧核心、预设没开技能）、筛完一个都对不上的不开（`$100` 这类照常打字）。不是的、别的列表开着的关掉；`Esc` 关掉的
   * 那个词没变就一直关着。
   */
  syncSkill() {
    const el = this.input;
    const w = el.selectionStart === el.selectionEnd ? skillWordAt(el.value, el.selectionStart) : null;
    if (!w || this.menu.open || this.historyList.open || this.sessionList.open) {
      if (!w) this.skillDismissed = null;
      this.skillAt = null;
      this.skillSeq += 1;
      this.skillList.close();
      return;
    }
    const key = `${w.start}:${w.word}`;
    if (key === this.skillDismissed || key === this.skillAt?.key) return;
    this.skillAt = { ...w, key };
    const seq = ++this.skillSeq;
    this.on.skills().then((all) => {
      if (seq !== this.skillSeq) return;
      const items = filterSkills(all, w.word);
      if (items.length) this.skillList.show(w.word, items);
      else this.skillList.close();
    }, () => this.skillList.close());
  }

  /** 整页问到了正在看的会话能点名的技能（`command.catalog` 的 `skills`）。 @param {import('../model/skills.js').Skill[]} list */
  setSkills(list) {
    this.knownSkills = list;
  }

  /** `$` 列表里 `Esc`：关掉，这个词没变就不再开。 */
  dismissSkill() {
    this.skillDismissed = this.skillAt?.key ?? null;
    this.skillSeq += 1;
    this.skillList.close();
  }

  /** 选定了一个技能：词换成 `$名字 `（照人打的字发，核心照 `skills` 套正文）。 @param {import('../model/skills.js').Skill} skill */
  pickSkill(skill) {
    const at = this.skillAt;
    if (!at) return;
    this.skillSeq += 1;
    this.skillList.close();
    this.skillAt = null;
    const next = splice(this.input.value, at.start, at.end, `$${skill.name} `);
    this.input.value = next.value;
    this.input.setSelectionRange(next.caret, next.caret);
    this.changed();
  }

  /** 在光标那里插一段字（说的话认成的字，软件包 `voice`，W-1128）：选着的字换掉，光标停在插进去的后面。 @param {string} text */
  insertText(text) {
    if (!text) return;
    const start = this.input.selectionStart ?? this.input.value.length;
    const end = this.input.selectionEnd ?? start;
    const next = splice(this.input.value, start, end, text);
    this.input.value = next.value;
    this.input.setSelectionRange(next.caret, next.caret);
    this.changed();
    this.input.focus();
  }

  /** `Esc`：关掉，这个词没变就不再开。 */
  dismissMention() {
    this.mentionDismissed = this.mentionAt?.key ?? null;
    this.mentionSeq += 1;
    this.mention.close();
  }

  /**
   * 选定了一条（蓝图「`@` 选文件」第 5 条）：`Tab` 在目录上是进这个目录接着列；图片、PDF、音频、视频交给附件收（词拿掉）；
   * 别的文件、目录把词换成它的路径（后面补一个空格）。
   */
  pickFile(entry, how) {
    const at = this.mentionAt;
    if (!at) return;
    const p = plan(at.word);
    const put = (text) => {
      const next = splice(this.input.value, at.start, at.end, text);
      this.input.value = next.value;
      this.input.setSelectionRange(next.caret, next.caret);
      this.changed();
    };
    if (entry.dir && how === 'tab') {
      put(dirWord(p.mode === 'dir' ? p.dir + entry.path : entry.path));
      return;
    }
    this.mentionSeq += 1;
    this.mention.close();
    this.mentionAt = null;
    if (!entry.dir) {
      const name = entry.full.split('/').pop() ?? entry.full;
      let left = [{ name, size: entry.size ?? 0, type: entry.type ?? '', path: entry.full }];
      for (const part of this.payload()) if (part.offer) left = part.offer(left);
      if (!left.length) {
        put('');
        return;
      }
    }
    // 别的文件、目录：框里写成一块 `[文件名]`，记着它的路径，发出去换回去
    const where = this.on.where();
    const path = pathText(entry.full, entry.dir, where.cwd, where.home);
    const label = blockLabel(path, entry.dir, this.blocks, res.layout.block_name_max);
    this.blocks.set(label, path);
    put(`${label} `);
  }

  /** 框底下垫的那层字：和框里的字一样，块铺底（结尾补一个空格：框里最后是换行时，垫的那层也要多一行）。 */
  drawBlocks() {
    const value = this.input.value;
    const labels = [...this.blocks.keys()].filter((l) => value.includes(l));
    // 没有块的那层清空、不排版（W-1237：原来整段字照样放进去、还写进 `data-sig`，几十万字时每打一个字多排一遍）
    const plan = backdropPlan(this.backdropDrawn, value, labels);
    this.backdropDrawn = plan.drawn;
    if (!plan.pieces) return;
    if (!plan.pieces.length) {
      replace(this.backdrop);
      return;
    }
    replace(this.backdrop, [...plan.pieces.map((p) => (p.block ? h('mark.composer-block', p.text) : p.text)), ' ']);
    this.backdrop.scrollTop = this.input.scrollTop;
  }

  /**
   * 提示：浮在输入框上面的小框，停一会儿；新的顶掉旧的。`good` 的底带一点绿（`tui.md`「提示」）。句末的句号去掉（核心的回执带着）。
   * `whole` 的整句写全（核心的回执、拒绝的那一句，W-1211）：放不下折行，不在末尾截掉。
   */
  say(text, good = false, hold = false, whole = false) {
    // 等框上面那一叠走完过渡再出（2026-10-17 项目主人：有待办时 `/todo clear` 的提示先出在待办上面、待办才收）：回执和跟着它推来的
    // 清单差几毫秒，先等一下让推来的画上，再等正在长出来、收回去的走完，照走完以后的位置放；新的一句顶掉还在等的
    const turn = ++this.noticeTurn;
    clearTimeout(this.noticeTimer);
    this.settled().then(() => { if (turn === this.noticeTurn) this.showNotice(text, good, hold, whole); });
  }

  /** 框上面那一叠（待办、运行状态行这类，框外面、`composer-dock` 里面的）没有正在走的过渡了；最多等 `notice_settle_ms`。 */
  async settled() {
    await new Promise((r) => setTimeout(r, 20));
    const moving = this.el.getAnimations({ subtree: true })
      .filter((a) => a instanceof CSSTransition && !this.box.contains(/** @type {KeyframeEffect} */ (a.effect)?.target ?? null));
    if (!moving.length) return;
    await Promise.race([Promise.all(moving.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, res.layout.notice_settle_ms))]);
  }

  showNotice(text, good, hold, whole = false) {
    this.notice.textContent = noStop(text);
    this.notice.title = noStop(text);
    this.notice.classList.toggle('good', good);
    // 好几行的（扩展的命令答的一段话，核心 X-14 下）、整句的（核心的回执）换行照留、不截，长的多停几倍（最多 4 倍，`noticeShape`）
    const shape = noticeShape(text, whole);
    this.notice.classList.toggle('is-lines', shape.wrap);
    // 出来从下面升上来，停一会儿淡出（蓝图「动效」）；新的顶掉旧的；`hold` 的一直留着，等下一句顶掉或者 `quiet`
    show(this.notice);
    this.placeNotice();
    if (!hold) this.noticeTimer = setTimeout(() => hide(this.notice), res.layout.notice_ms * shape.span);
  }

  /**
   * 提示别盖住框上面那一排的按钮（2026-10-17 项目主人：空会话里的提示压在人格那颗上；同一天定：统一放在那一排的上面、左对齐，
   * 宽屏窄屏都一样）：提示原来的位置上是框外面的按钮的（人格、预设、工作区三颗这类，哪个软件包挂的都一样），挪到那一排的上面；
   * 没有按钮的照原来的位置。
   */
  placeNotice() {
    const note = this.notice;
    note.style.bottom = '';
    const box = this.box.getBoundingClientRect();
    // 整页缩放（`--ui-scale`）以后量出来的是屏幕上的像素，写回去要换成这一层的
    const scale = this.box.offsetHeight ? box.height / this.box.offsetHeight : 1;
    const band = note.getBoundingClientRect();
    const blocker = document.elementsFromPoint(band.left + 4, band.top + band.height / 2)
      .map((el) => el.closest('button, a, [role="button"]'))
      .find((el) => el && !note.contains(el) && !this.box.contains(el));
    if (!blocker) return;
    // `bottom` 照框的下沿算：框自己的高，加上框的下沿到那一排上沿的距离，再留 7px
    note.style.bottom = `${(box.bottom - blocker.getBoundingClientRect().top + 7) / scale}px`;
  }

  /** 收掉提示（`hold` 的那种等的事办完了、又没有话要说时）。 */
  quiet() {
    this.noticeTurn += 1;
    clearTimeout(this.noticeTimer);
    hide(this.notice);
  }

  /**
   * 框下面那一行：左边级别（级别的颜色，点一下换下一级）、模型（加粗）、端点；右边放得下的几格（`model/footer.js`）。
   * @param {ReturnType<typeof import('../model/footer.js').footer>} f
   */
  /** `/model` 不带参数：开换模型的菜单（蓝图「换模型的菜单」第 1 条）。 */
  openModelMenu() {
    if (!this.model.hidden && !this.modelMenu.isOpen) this.modelMenu.open(this.model);
  }

  drawFooter(f) {
    const { level, label, model, endpoint, effort, full } = f.left;
    this.drawLevel(level, label);
    const sig = `${model}|${endpoint}|${effort}|${full}`;
    if (this.model.dataset.sig !== sig) {
      this.model.dataset.sig = sig;
      // 悬停写完整的 `供应商/模型`（这一截写的是显示名）
      this.model.title = full ?? t('model_menu.tip');
      // <模型名> <小字供应商>：模型名照正常的字色、不加粗（蓝图「换模型的菜单」第 1 条）
      // 后面接思考强度（工作区那个蓝），默认的不写
      // 还没有模型（引导里跳过了、配了供应商还没设默认模型）：照样画这一格，暗字「选择模型」，点了开同一个菜单（2026-12-01 主人：
      // 原来没有模型就不画，网页上没地方选）
      replace(this.model, model ? [h('span.footer-model-name', model), endpoint ? h('span.footer-model-prov', endpoint) : null,
        effort ? h('span.footer-model-sep', ' · ') : null, effort ? h('span.footer-model-effort', effort) : null] : h('span.footer-model-none', t('model_menu.choose')));
      this.model.hidden = false;
      this.modelSep.hidden = false;
    }
    this.parts = f.right;
    this.ring = f.ring ?? null;
    this.sessionStatus = f.status ?? null;
    this.drawRight();
    this.freshTips();
  }

  /**
   * 级别那一格：变了才动。第一次直接写；换了的原地换：旧的先淡出、糊开一点，新的接着淡入、由糊变清（CSS 的 `level-out`、
   * `level-in`），颜色跟着过渡，输入框外面闪一圈新级别颜色的淡光（蓝图「输入框下面那一行」，2026-09-30 项目主人定）。字数不一样
   * 的，那一格的宽度同时从旧的缓到新的（和新字的进场一样长、一样的曲线；退场的旧字不占宽度，CSS 里浮起来），后面的模型名跟着慢慢挪（2026-09-30 项目主人指出：原来动画
   * 放完才一下跳过去）。
   */
  drawLevel(level, label) {
    if (this.drawnLevel === level) return;
    const first = this.drawnLevel == null;
    this.drawnLevel = level;
    this.levelButton.className = `footer-level level-${level}`;
    // 记号画成自带的图标，不靠字体（手机上是方块、emoji，`level-glyph.js`）
    const next = h('span', ...levelNodes(label));
    if (first) {
      replace(this.levelRoll, next);
      return;
    }
    // 换之前多宽（上一次还在缓的，量到的是缓到一半的宽）
    const from = widthOf(this.levelRoll);
    this.levelWidth?.cancel();
    // 上一次没走完的（快速连按、系统关了动画时 animationend 不来）先拿掉
    for (const gone of [...this.levelRoll.querySelectorAll('.is-leaving')]) gone.remove();
    for (const old of [...this.levelRoll.children]) {
      old.classList.add('is-leaving');
      old.addEventListener('animationend', () => old.remove(), { once: true });
    }
    next.classList.add('is-entering');
    this.levelRoll.append(next);
    // 宽度跟着新字的进场动画缓过去（系统关了动画的，进场动画没有，宽度直接换）；缓完右边照新的宽重排一次
    const to = widthOf(this.levelRoll);
    const style = getComputedStyle(next);
    const ms = style.animationName === 'none' ? 0 : span(style.animationDuration, style.animationDelay);
    if (from !== to && ms) {
      this.levelWidth = this.levelRoll.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: ms, easing: style.animationTimingFunction });
      this.levelWidth.finished.then(() => this.drawRight(), () => {});
    }
    this.box.style.setProperty('--flash', `var(--t-${level.replace('_', '-')})`);
    this.box.classList.remove('is-level-flash');
    void this.box.offsetWidth;
    this.box.classList.add('is-level-flash');
  }

  /**
   * 右边用量那一格（蓝图「框下面那一行的数」的「用量那一格」，2026-11-02）：一个按钮，环 · 累计 · 花费；卡住的变红，后面一个「压缩」按钮；
   * 正在压的转圈。放不下的照先后丢（先花费、卡住的先丢「用了多少 / 线」，`fit`），量的是真画出来的宽。左边量本来有多宽（`scrollWidth`，
   * 不是被挤窄以后的）：右边先让，左边最后才截掉加 `…`（`tui.md`「框下面那一行」）。点了开明细（`ContextPop`）。
   */
  drawRight() {
    // 中间有按钮的（后台任务），它和两边各隔一个 `footer_gap`，右边先让
    const middle = this.middle.offsetWidth;
    // 用量前面挂着界面块那一小段的：让出它的宽
    const status = this.status.offsetWidth;
    // 量的是摆字的那一截：底栏两边的内边距不算，左边那一截两边各缩进去的 6px（给悬停的底，负的外边距）要还回来。
    // 原来拿 `clientWidth` 减，多出约 24px，手机上该先丢的花费没丢，被挤出屏幕右边一截
    const box = getComputedStyle(this.footer);
    const side = getComputedStyle(this.left);
    const inner = this.footer.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    const left = this.left.scrollWidth + parseFloat(side.marginLeft) + parseFloat(side.marginRight);
    const room = inner - left - res.layout.footer_gap - (middle ? middle + res.layout.footer_gap : 0) - (status ? status + res.layout.footer_gap : 0);
    const ring = this.ring;
    // 字、环和地方都没变：不再写一遍、量一遍（每画一次都量，一写一量逼着整页重排，收长思考时很费，蓝图「性能」）
    const sig = `${room}|${ring ? `${ring.stuck}|${ring.ratio?.toFixed(3)}|${ring.used}` : ''}|${this.parts.map((p) => p.text).join('\n')}`;
    if (sig === this.rightSig) return;
    this.rightSig = sig;
    if (!ring && !this.parts.length) {
      replace(this.right);
      this.contextPop.refresh(null);
      return;
    }
    /** 照这几样画出这一格（量宽的时候也画它） @param {import('../model/footer.js').Part[]} parts */
    const draw = (parts) => {
      const bad = ring?.stuck === 'failed' || ring?.stuck === 'over';
      const busy = ring?.stuck === 'compacting';
      const text = parts.map((p) => p.text).join(bad ? ' ' : ' · ');
      const tip = ring ? ringTip(ring) : '';
      const cell = busy
        ? h('span.footer-cell.footer-usage', { title: tip }, icon('loader-circle'), text)
        : h(`button.footer-cell.footer-usage${bad ? '.is-bad' : ''}`, { type: 'button', title: tip, onclick: () => this.contextPop.toggle(cell, sig) }, ring ? ringOf(ring) : null, text);
      replace(this.right, cell, bad && this.compact ? h('button.footer-compact', { type: 'button', onclick: () => this.compact?.() }, t('usage_cell.compact')) : null);
      return cell;
    };
    const kept = fit(this.parts, room, (parts) => {
      draw(parts);
      return this.right.offsetWidth;
    });
    const cell = draw(kept);
    this.contextPop.refresh(cell instanceof HTMLButtonElement ? { el: cell, text: this.parts.map((p) => p.text).join('\n') } : null);
  }

  /** `/context`：开明细、上下文那一段展开着；框下面没写用量的提示「上下文为空」 */
  openContext() {
    const cell = this.right.querySelector('button.footer-usage');
    if (cell instanceof HTMLElement) this.contextPop.openAt(cell, 'context');
    else this.say(t('commands.nothing_to_clear'));
  }
}

/**
 * 用量那一格的环：照上下文占窗口的比例画一段弧（超出的画满；不知道窗口的只画底圈）。13px，跟着字色（卡住的变红，CSS）。
 * @param {import('../model/footer.js').Ring} ring
 */
function ringOf(ring) {
  const NS = 'http://www.w3.org/2000/svg';
  const r = 5;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, ring.ratio ?? 0));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'footer-ring');
  svg.setAttribute('viewBox', '0 0 13 13');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cls, dash] of [['footer-ring-track', null], ['footer-ring-fill', `${(c * f).toFixed(2)} ${c.toFixed(2)}`]]) {
    const circle = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ class: cls, cx: '6.5', cy: '6.5', r: String(r), fill: 'none', 'stroke-width': '2' })) circle.setAttribute(k, v);
    if (dash) {
      circle.setAttribute('stroke-dasharray', dash);
      circle.setAttribute('stroke-linecap', f > 0 ? 'round' : 'butt');
    }
    svg.append(circle);
  }
  return svg;
}

/** 多宽：自己的 CSS 像素、不取整（`offsetWidth` 取整，缓完差不到一个像素也会跳一下）。 */
function widthOf(el) {
  return parseFloat(getComputedStyle(el).width) || 0;
}

/**
 * 太长、转成附件的那段字叫什么（施工 YC-11）：`pasted-年月日-时分秒.txt`，照这台设备的时刻；不写人的语言，文件名到哪都认得。
 * @param {Date} at
 */
export function pastedName(at) {
  const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `pasted-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.txt`;
}
