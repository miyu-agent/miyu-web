// @ts-check
//! 人格、预设、工作区（软件包 `setup`，蓝图 `web.md`「人格、预设、工作区」）：
//! - 空会话：输入框正上方「选择人格」「选择预设」「设置工作区」三个按钮（挂载位 `composer.above`），选了以后按钮上的字换成选中的；没选的照默认
//!   的用，开会话时由整页带上（服务 `chat` 的 `draft`、`setDraft`）。默认的预设、（照预设算出来的）默认人格用不了，锁住输入框，选了才能打字。
//! - 开着的会话：对话区左上角一小条（挂载位 `stage.info`）：人格名 · 预设名 · 工作目录，点目录那一截换工作区。
//! - `/workspace [路径]`：换这个会话在哪干活（服务 `chat` 的 `setWorkdir`，核心 9-7 的 `session.set_workspace`）；不带路径的开工作区的菜单。
//! - 设置页：「人格」「预设」两页（`settings.section`），通用页的默认人格、默认预设给下拉的选项（`settings.editor`）。
//! - 左栏左上角的头像点了（事件 `persona.open`）：直接在页面上开这个会话用的人格的编辑卡片（`quick-edit.js`）。

import { h, icon, replace, hasIcon } from '../../src/lib/dom.js';
import { short } from '../../src/lib/format.js';
import { Menu } from './menu.js';
import { personaName, presetName, presetTokens, defaultUsable, presetInUse, personaInUse, dirName, readPath, remember, tilde, lastChoice, unsavedDefaults } from './model.js';
import { Catalog } from './catalog.js';
import { backdropsOf } from './backdrops.js';
import { ListPage, problemText } from './page.js';
import { browse, listDirs, parentDir, askDir } from './folders.js';
import { optionsView, openWorkspaceCard } from './options.js';
import { touchFirst } from '../../src/lib/touch.js';
import { PersonaStep, PresetStep } from './welcome.js';
import { ThemeStep } from './theme-step.js';
import { editPersona, editPreset } from './quick-edit.js';
import { editProject } from './project-dialog.js';
import { cropAvatar } from './crop.js';
import { shrink, store } from './avatars.js';

const RECENT = 'setup.recent';

/** @param {any} ctx */
export function apply(ctx) {
  const t = (key, fields) => ctx.text(key, fields);
  const chat = ctx.chat;
  /** 有哪些人格、预设，默认是哪个；读不到（旧核心）的那一样的按钮不出 */
  const catalog = new Catalog(ctx.core, () => ctx.icons.more(), (hash, type) => ctx.host?.blobUrl?.(hash, type));

  const menu = new Menu();
  // 人格、预设、工作区合成一个「选项」（W-1208 手机，主人 38；W-1209 桌面也这样，2026-11-17 主人定）：按钮上只写图标和「选项」，点了贴着它往上
  // 弹小菜单三项各选（2026-11-20 主人验收：原来是盖整页的大卡片），再点收起
  const optsBtn = h('button.setup-btn.setup-opts', { type: 'button', 'aria-haspopup': 'menu', onclick: () => (menu.open ? menu.close() : openOptionsMenu()) },
    icon('sliders-horizontal'), h('span', t('options.title')));
  const row = h('div.setup-row', { hidden: true }, optsBtn, menu.el);
  const infoMenu = new Menu(t('info.back'));
  const info = h('div.setup-info', { hidden: true });
  // 整理会话左上角标题外面、紧挨着左边的「<」（2026-10-22 项目主人：同网页常用的返回；原来是标题块里面的箭头）
  const back = h('button.setup-back', { type: 'button', hidden: true, onclick: () => chat.back?.() }, icon('chevron-left'));
  const infoWrap = h('div.setup-info-wrap', back, info, infoMenu.el);
  /** 左上角那一条里的路径：工作区的菜单开在它下面、和它左边对齐（2026-10-09 项目主人指出原来开在整条的左边，错位了） @type {HTMLElement|null} */
  let pathBtn = null;

  const home = () => chat.home() ?? null;
  const recent = () => /** @type {string[]} */ (ctx.storage.get(RECENT, []));
  const nameOf = (id) => {
    const p = catalog.personas?.find((x) => x.persona === id);
    return p ? personaName(p) : id;
  };
  /** 预设的名字；`false` 是「无工具」（核心 P-16 下，名字照核心给的；新核心上照「无功能」写，P-17） */
  const presetNameOf = (id) => {
    if (id === false) {
      if (catalog.noTools) return presetName(catalog.noTools);
      id = catalog.noToolsAs();
      if (!id) return '';
    }
    const p = catalog.presets?.find((x) => x.preset === id);
    return p ? presetName(p) : id;
  };
  /**
   * 空会话的选择：还什么都没选的（新开的、刚打开页面的）照上一次的会话先算上（`draw` 随后真的选上）。头像、主题照它画，不先照默认人格画一帧
   * （2026-10-19 项目主人：上一个会话是「无人格」，打开页面那一瞬间还闪一下默认人格的头像；终端同一个毛病，#171）。
   */
  const draftNow = () => {
    const d = chat.draft();
    if (chat.current() || d.project || d.persona != null || d.preset != null || d.cwd != null || !catalog.personas || !catalog.presets) return d;
    return { ...d, ...(lastChoice(ctx.sessions.index.all(), catalog.personas, catalog.presets, catalog.noToolsAs()) ?? {}) };
  };
  /** 空会话里实际会用的预设、人格（没选的照默认算；预设不再带默认人格，2026-10-08 项目主人） */
  const inUse = () => {
    const draft = draftNow();
    return { preset: presetInUse(draft.preset, catalog.presetDefault), persona: personaInUse(draft.persona, catalog.personaDefault, catalog.personas ?? []) };
  };

  /**
   * 会话用的人格画成什么样（对话区她那一轮的头、输入框的占位字，经 `chat.look`）：名字照人格列表，头像照 `persona.avatar`（核心 P-5，缓存在
   * `catalog.avatars`，读到以前画名字的第一个字）。
   * 人格列表还没读到的交 `undefined`（照旧不动）；无人格、人格已经删了的交 `null`：不画头像和名字（2026-10-10 项目主人）。空会话照选的、默认的算。
   * @param {string|null} session
   */
  const lookOf = (session) => {
    if (!catalog.personas) return undefined;
    return lookFor(session ? chat.persona(session) : inUse().persona);
  };
  /**
   * 一个人格画成什么样：自选的主题色、头像的候选色（核心算好给的 `seeds`）、背景图（核心 P-6）和背景图的透明度、焦点（P-7）跟着交出去，跟着人格的外观（软件包 `theme-persona`）
   * 照它们画。背景图浅色、深色各交一格（核心 P-18，`backdrops.js`：各用自己的、没有的用另一张），`theme-persona` 照明暗取；两张都先取好，
   * 换明暗时不等。没有这个人格的是 `null`。
   * @param {string|null} id
   */
  const lookFor = (id) => {
    const p = id ? catalog.personas?.find((x) => x.persona === id) : null;
    if (!p) return null;
    const b = backdropsOf(p);
    /** @param {import('./backdrops.js').Slot|null} s */
    const slot = (s) => {
      if (!s) return null;
      // 媒体类型、动不动（核心 P-19）：`theme-persona` 照它挑 CSS 背景、动图那一层还是视频那一层
      const got = (s.kind === 'background_dark' ? catalog.backgroundsDark : catalog.backgrounds).entry(p.persona, s.version);
      return { kind: s.kind, focus: s.focus, url: got?.url ?? null, type: got?.type ?? null, motion: got?.motion ?? null };
    };
    return {
      persona: p.persona, name: personaName(p), avatar: catalog.avatars.url(p.persona, p.avatar), seed: p.seed ?? null, seeds: p.seeds ?? [],
      backdrops: { light: slot(b.light), dark: slot(b.dark) }, opacity: p.background_opacity ?? null, blur: p.background_blur ?? null,
    };
  };
  chat.look(lookOf);
  // 以前那几轮是哪个人格回的（核心 70d6ff7d）：对话区照编号问；人格列表没读完的当还不知道
  chat.lookFor?.((/** @type {string} */ id) => (catalog.personas ? lookFor(id) : undefined));
  // 第一次引导里人格、预设那两屏（蓝图「第一次引导」第 8、9 条）：控件照引导交来的 `kit`（设置页那一套）
  ctx.provide('personas', {
    /** 一个人格、预设的名字（全部会话里的项目页照它写；没读到的写编号） @param {string} id */
    personaName: (id) => nameOf(id),
    /** @param {string} id */
    presetName: (id) => presetNameOf(id),
    /** 还没开的新会话要用哪个人格（选的，没选的照默认；无人格是 `null`）；人格列表还没读到的是 `undefined`：空会话里 `/dream` 照它整理那一份 */
    inUse: () => (catalog.personas ? inUse().persona ?? null : undefined),
    /** @param {import('./form.js').Kit} kit @param {import('./welcome.js').Host} host */
    persona: (kit, host) => new PersonaStep(ctx, kit, catalog, host),
    /** @param {import('./form.js').Kit} kit @param {import('./welcome.js').Host} host */
    preset: (kit, host) => new PresetStep(ctx, kit, catalog, host),
    /** 主题那一屏（2026-10-13）：人格那一步存好的人格 @param {import('./form.js').Kit} kit @param {import('./welcome.js').Host} host @param {string} id */
    // 引导盖着的时候整页照这个人格的样子画（空会话照上一次会话选的人格算，不一定是它）；走完进的新会话就是它，对话区照常接着发
    theme: (kit, host, id) => new ThemeStep(ctx, kit, catalog, host, id, () => ctx.publish('look.changed', lookFor(id))),
    /**
     * 换一个人格的主题色（设置页「主题」那一组的「主色」，2026-10-14 项目主人：和编辑卡片那一格是同一份）：`null` 回到自动。存了重读列表，
     * 整页照新的样子画。
     * @param {string} id @param {string|null} seed
     */
    /**
     * 账号头像（设置「账号」页，核心 AV-1；蓝图第 12c 条第 2 款）：同人格头像——不是正方形的先弹裁剪窗、缩到存的大小、`blob.put` 传上去。
     * 交回 `{blob, image}`（核心的 blob 编号、传上去的那张图）；取消了交 `null`。
     * @param {import('./form.js').Kit} kit @param {HTMLElement} from 从哪弹 @param {Blob} file
     */
    avatarUpload: async (kit, from, file) => {
      const cfg = ctx.config;
      const source = await cropAvatar({ text: (/** @type {string} */ k) => ctx.text(k), kit, from }, file);
      if (!source) return null;
      const image = await shrink(source, cfg.avatar_side, { maxBytes: 1024 * 1024 });
      const blob = await store(ctx.core, image, { chunk: cfg.avatar_chunk_bytes, tries: cfg.avatar_tries }, 'avatar');
      return { blob, image };
    },
    setSeed: async (id, seed) => {
      await ctx.core.request('persona.set', { persona: id, seed: seed ?? { unset: true } });
      // 重读完叫一声，对话区照新的列表发 `look.changed`
      await catalog.load();
    },
  });
  // 头像读到了：她那一轮的头换成图
  catalog.listeners.add(() => chat.refreshLook());

  /** 读人格、预设的列表和默认的（进空会话时读一次，读完重画）。 */
  const load = async () => {
    await catalog.load();
    draw(true);
  };

  /** 照现在的会话画：空会话画按钮、管锁；开着的会话画左上角那一条。没变的不动（对话区每画一次都会来）。 */
  let drawn = '';
  const draw = (force = false) => {
    const session = chat.current();
    // 新的空会话（三样都还空着：人选过的哪怕是「无人格」「默认工作区」也不是空的）：人格、预设的列表读到了，照上一次的会话先选上；
    // 在项目里新建的不照上一次（项目没写的照默认，蓝图「会话整理和项目」第 9 条）
    const fresh = chat.draft();
    if (!session && !fresh.project && fresh.persona == null && fresh.preset == null && fresh.cwd == null && catalog.personas && catalog.presets) {
      const pick = lastChoice(ctx.sessions.index.all(), catalog.personas, catalog.presets, catalog.noToolsAs());
      if (pick && Object.keys(pick).length) chat.setDraft(pick);
    }
    // 先选上再画头像（`inUse` 照上一次的算，这里只是跟着选上的换）
    chat.refreshLook();
    const draft = chat.draft();
    const cwd = chat.workdir();
    const used = session ? null : inUse();
    // 项目里的会话（在项目里新建的空会话也算）：人格、预设、工作区建项目时定好了，不画这三样（2026-10-19 项目主人：只要左上角项目的小标），用不了要选的照旧露出来
    const project = chat.projectOf?.(session) ?? null;
    const inProject = !!project;
    const title = session ? chat.title?.(session) ?? null : null;
    const sig = JSON.stringify([session, draft, cwd, catalog.personas?.length ?? -1, catalog.presets?.length ?? -1, catalog.personaDefault, catalog.presetDefault,
      used, session ? [chat.persona(session), chat.preset(session), chat.defaultWorkdirOf?.(session) ?? null] : null, project && [project.project, project.name, chat.projectColor?.(project.color)], title]);
    if (!force && sig === drawn) return;
    drawn = sig;
    back.hidden = true;
    if (!session) {
      // 在项目里新建的空会话：左上角「项目名 / 新会话」；别的空会话不画那一条
      infoMenu.close();
      if (project) replace(info, projectPart(project), h('span.setup-info-slash', '/'), h('span.setup-info-part.is-title.is-new', h('span', t('info.new_session'))));
      info.hidden = !project;
      row.hidden = false;
      // 没选、默认的又用不了：锁住输入框（第 2 条）。预设一定要有（Y12）；人格可以没有，只有算出来的默认人格文件写错了才锁
      const needPreset = !!catalog.presets && draft.preset == null && !defaultUsable(catalog.presets, used?.preset ?? null, 'preset');
      const needPersona = !!catalog.personas && draft.persona == null && !!used?.persona && !defaultUsable(catalog.personas, used.persona);
      optsBtn.classList.toggle('is-need', needPreset || needPersona);
      ctx.composer.lock(needPreset ? t('locked_preset') : needPersona ? t('locked') : null);
      if (inProject && !needPreset && !needPersona) {
        row.hidden = true;
        menu.close();
      }
      return;
    }
    row.hidden = true;
    menu.close();
    // 整理会话（核心 D-2 上）：只看，不能说话（蓝图「记忆页」第 13a 条第 2 条）
    ctx.composer.lock(chat.dream?.(session) ? t('dream_readonly') : null);
    const persona = chat.persona(session);
    const preset = chat.preset(session);
    // 在这个会话自己的默认工作区里的写「默认工作区」，悬停看完整的（2026-10-20 项目主人：一个会话一个子目录，那串路径看不出意思）
    const own = chat.defaultWorkdirOf?.(session) ?? null;
    const path = own && cwd === own ? t('default_workspace') : tilde(cwd, home());
    // 整理会话：没有人格、预设、工作区可换，标题点了不出菜单；左边一个「←」，同输入框上面的「← 返回」（2026-10-22 项目主人）
    if (chat.dream?.(session)) {
      infoMenu.close();
      const hint = chat.backHint?.() ?? t('info.back');
      back.title = hint;
      back.setAttribute('aria-label', hint);
      back.hidden = false;
      replace(info, h('span.setup-info-part.is-title.is-still', h('span', title ?? t('info.untitled'))));
      pathBtn = null;
      info.hidden = false;
      return;
    }
    // 左上角写标题（2026-10-19 项目主人第三版），点标题出菜单：人格、预设、工作区（原来平铺在这一条上）。主会话在项目里的前面多「项目名 /」，
    // 点项目名进项目页；子代理的会话同主会话（2026-10-24 项目主人：子代理不要顶栏，和主会话一样只是标题不一样），前面上面几层的小片由
    // 整页画（`ui/crumbs.js`），不再写项目名
    const titleBtn = h('button.setup-info-part.is-title', { type: 'button', title: title ?? '', 'aria-haspopup': 'menu', onclick: () => openInfo(titleBtn, session, persona, preset, path) },
      h('span', title ?? t('info.untitled')));
    pathBtn = titleBtn;
    replace(info, project && !chat.parentOf?.(session) ? [projectPart(project), h('span.setup-info-slash', '/')] : null, titleBtn);
    info.hidden = false;
    // 卡片开着时人格、预设、工作区换了：卡片当场跟着改（2026-10-22 项目主人：换了工作区卡片里还是旧的）；翻进去的那几页不动
    if (infoMenu.open && infoMenu.view?.card === session) showInfo(titleBtn, session, persona, preset, path);
  };

  /** 左上角的项目名：项目颜色的文件夹加名字，点了进项目页 @param {any} p */
  const projectPart = (p) => h('button.setup-info-part.is-project', {
    type: 'button', title: t('info.open_project'), style: `--project-color: ${chat.projectColor?.(p.color) ?? 'var(--text-faint)'}`,
    onclick: () => chat.openProject?.(p.project),
  }, icon('folder'), h('span', p.name));

  /**
   * 点标题出的卡片「会话信息」（2026-10-19 项目主人：只要信息、不要图标）：最上面一行会话编号（等宽暗字，只用鼠标点，点了复制，卡片不收；2026-10-26 项目主人：
   * 右栏的会话信息卡删了，编号挪到这里），再三行一样高，左边暗字、右边值——人格、预设（点了翻到换人格、换预设的那一页，会话
   * 中途换，核心 P-13；人格那一行末尾一个铅笔开它的编辑卡片）、工作区（完整路径，长的换行写全；行末一个文件夹图标，点了直接开系统的选目录对话框换工作区；
   * 整行悬停、点了同那个图标，2026-11-03 项目主人，W-1072）。
   * @param {HTMLElement} anchor @param {string} session @param {string|null} persona @param {string|null} preset @param {string} path
   */
  const openInfo = (anchor, session, persona, preset, path) => {
    // 开着的时候再点：在翻进去的那一页的回到卡片（2026-10-19 项目主人），在卡片上的收起
    if (infoMenu.open) return infoMenu.view?.back ? infoMenu.view.back() : infoMenu.close();
    showInfo(anchor, session, persona, preset, path);
  };
  /** 复制会话编号：输入框上面提示「已复制 N 个字」 @param {string} id */
  const copyId = (id) => Promise.resolve(ctx.host.clipboard?.write(id))
    .then(() => ctx.composer.say(t('info.copied', { count: [...id].length }), true), (err) => ctx.composer.say(err?.message ?? String(err)));
  /** @param {HTMLElement} anchor @param {string} session @param {string|null} persona @param {string|null} preset @param {string} path */
  const showInfo = (anchor, session, persona, preset, path) => {
    const back = () => showInfo(anchor, session, persona, preset, path);
    // 手机上（主要指针是手指）换工作区开手机那一张（大块的行、能手输路径），不开贴着标题弹的小菜单（W-1208）
    const browseHere = () => {
      if (!touchFirst()) return browse(ctx, infoMenu, anchor, true, chat.workdir(), pickDir, (p) => tilde(p, home()));
      infoMenu.close();
      openWorkspaceCard(workspaceDeps());
    };
    infoMenu.show(anchor, {
      title: '',
      below: true,
      card: session,
      rows: [
        // 编号只用鼠标点：打开时键盘停在人格那一行，Enter 照旧翻到换人格（2026-10-26 项目主人）
        { label: t('info.id'), title: session, tip: session, mono: true, mouse: true, keep: true, pick: () => copyId(session) },
        {
          label: t('info.persona'), title: persona ? nameOf(persona) : t('no_persona'), more: !!catalog.personas, keep: true,
          pick: () => { if (catalog.personas) switchPersona(anchor, session, persona, back); },
          ...(persona && ctx.settings ? { action: { icon: 'pencil', title: t('info.edit_persona'), run: () => { infoMenu.close(); editPersona(ctx, catalog, persona, ctx.settings.kit); } } } : {}),
        },
        { label: t('info.preset'), title: preset != null ? presetNameOf(preset) : t('info.preset_default'), more: !!catalog.presets, keep: true, pick: () => { if (catalog.presets) switchPreset(anchor, session, preset, back); } },
        {
          label: t('info.workspace'), title: path, wrap: true, keep: true, pick: browseHere,
          action: { icon: 'folder-open', title: ctx.text('folders.open_short'), run: browseHere },
        },
      ],
    });
  };

  /**
   * 会话中途换人格（核心 P-13 的 `session.configure`）：一个人格一行（第一行无人格），现在的打勾；选了先问一句（换之前核心先压缩一轮）。
   * @param {HTMLElement} anchor @param {string} session @param {string|null} now @param {() => void} back
   */
  const switchPersona = (anchor, session, now, back, m = infoMenu) => {
    m.show(anchor, {
      title: t('info.switch_persona'), below: true, back,
      rows: [
        { title: t('no_persona'), desc: t('no_persona_desc'), current: now == null, keep: true, pick: () => { if (now != null) confirmSwitch(anchor, session, { persona: null }, back, m); } },
        ...(catalog.personas ?? []).map((p) => ({
          title: personaName(p), desc: p.problem ? t('persona_bad') : p.summary ?? '', current: p.persona === now, off: !!p.problem, keep: true,
          action: p.problem ? undefined : editAction('persona', p.persona, () => { if (anchor.isConnected) switchPersona(anchor, session, now, back, m); }, () => m.close()),
          pick: () => { if (p.persona !== now) confirmSwitch(anchor, session, { persona: p.persona }, back, m); },
        })),
      ],
    });
  };

  /** 会话中途换预设：一个预设一行，现在的打勾；选了先问一句。 @param {HTMLElement} anchor @param {string} session @param {string|null} now @param {(() => void)|undefined} back @param {Menu} [m] */
  const switchPreset = (anchor, session, now, back, m = infoMenu) => {
    m.show(anchor, {
      title: t('info.switch_preset'), below: true, back,
      rows: [
        ...(catalog.presets ?? []).map((p) => ({
          ...presetFace(p), title: presetName(p), desc: p.problem ? t('preset_bad') : p.summary ?? '', side: p.problem ? undefined : tokensOf(p), current: sameAs(p.preset, now), off: !!p.problem, keep: true,
          action: p.problem ? undefined : editAction('preset', p.preset, () => { if (anchor.isConnected) switchPreset(anchor, session, now, back, m); }, () => m.close()),
          pick: () => { if (!sameAs(p.preset, now)) confirmSwitch(anchor, session, { preset: p.preset }, back, m); },
        })),
        // 最后一行「无工具」：交 `preset: null`
        ...(catalog.noTools ? [{ ...presetFace(catalog.noTools), title: presetName(catalog.noTools), desc: catalog.noTools.summary ?? '', side: tokensOf(catalog.noTools), current: now === false, keep: true,
          pick: () => { if (now !== false) confirmSwitch(anchor, session, { preset: null }, back, m); } }] : []),
      ],
    });
  };

  /**
   * 换之前问一句（2026-10-19 项目主人定的字）：「切换前会压缩上下文以避免缓存断裂导致的额外消耗，确认切换吗？」，「取消」「确认」。确认了发
   * `session.configure`；回答进行中的（`turn_running`）、人格没了的照核心的话说一句。
   * @param {HTMLElement} anchor @param {string} session @param {{persona?: string|null, preset?: string|null}} change @param {(() => void)|undefined} back @param {Menu} [m]
   */
  const confirmSwitch = (anchor, session, change, back, m = infoMenu) => {
    // 没有能压缩的（核心的 `compactable` 是假）：不问、直接换（2026-10-20 项目主人：没什么可压缩的，切换就不应该提示要压缩；终端一样）
    if (ctx.chat.compactable?.(session) === false) {
      m.close();
      ctx.core.request('session.configure', { session, ...change }).catch((/** @type {any} */ err) => ctx.composer.say(err?.message ?? String(err)));
      return;
    }
    const button = (/** @type {string} */ label, /** @type {boolean} */ primary, /** @type {() => void} */ onclick) => h(`button.setup-menu-btn${primary ? '.is-primary' : ''}`, { type: 'button', onclick }, label);
    m.show(anchor, {
      title: t('preset' in change ? 'info.switch_preset' : 'info.switch_persona'), below: true, back,
      rows: [],
      note: t('info.switch_confirm'),
      foot: [
        button(t('info.cancel'), false, () => m.close()),
        button(t('info.confirm'), true, async () => {
          m.close();
          try {
            await ctx.core.request('session.configure', { session, ...change });
          } catch (err) {
            ctx.composer.say(/** @type {any} */ (err)?.message ?? String(err));
          }
        }),
      ],
    });
  };

  /**
   * 一行右边的编辑（蓝图「人格、预设、工作区」第 10 条；2026-10-20 项目主人：选人格、选预设的地方要能直接进那一项的编辑）：铅笔图标，键盘 `e`。
   * 点了先收起列表（`before`），开那一项的编辑卡片，关了照 `reopen` 回到原来的列表；不算选了它。没有设置页的服务（编辑器的控件照它）不给。
   * 改了、存了正在用的那一个的，回列表之前先问要不要压缩（`askCompact`）。
   * @param {'persona'|'preset'} kind @param {string} id @param {(() => void)|undefined} reopen @param {() => void} [before]
   */
  const editAction = (kind, id, reopen, before) => {
    if (!ctx.settings || !reopen) return undefined;
    const back = reopen;
    return {
      icon: 'pencil', title: t(kind === 'persona' ? 'info.edit_persona' : 'info.edit_preset'), key: 'e',
      run: () => {
        before?.();
        (kind === 'persona' ? editPersona : editPreset)(ctx, catalog, id, ctx.settings.kit, {
          closed: ({ changed }) => {
            const session = chat.current();
            const using = session ? (kind === 'persona' ? chat.persona(session) : chat.preset(session)) : null;
            // 没有能压缩的（`compactable` 是假）不问、直接回列表（终端一样）
            if (changed && session && using === id && ctx.chat.compactable?.(session) !== false) askCompact(kind, session, back);
            else back();
          },
        });
      },
    };
  };

  /**
   * 改了、存了这个会话正在用的人格、预设（2026-10-20 项目主人定，终端一样）：先在输入框上面的列表里问一句「当前使用的预设发生变化，下一轮对话缓存
   * 全部失效，建议提前压缩上下文。」，「是」收起列表、压缩一次（同 `/compact`，`session.compact`），「否」回到原来的列表。
   * 空会话还没开会话，没有缓存，不问（调用的地方照 `chat.current()` 判了）。
   * @param {'persona'|'preset'} kind @param {string} session @param {() => void} back
   */
  const askCompact = (kind, session, back) => listOf(t(kind === 'persona' ? 'info.changed_persona' : 'info.changed_preset'), [
    { title: t('info.yes'), pick: async () => {
      try {
        await ctx.core.request('session.compact', { session });
      } catch (err) {
        ctx.composer.say(/** @type {any} */ (err)?.message ?? String(err));
      }
    } },
    { title: t('info.no'), pick: back },
  ]);

  /**
   * 人格的几行：第一行「无人格」，再一个人格一行（写错的暗着）；选了交 `pick`（无人格是 `null`）。输入框上面的「选择人格」菜单、`/persona` 的列表都照它。
   * 给了 `reopen` 的每一行（「无人格」、写错的除外）右边多一个编辑（`editAction`）。
   * @param {string|null} chosen @param {(persona: string|null) => void} pick @param {() => void} [reopen] @param {() => void} [before]
   */
  const personaRows = (chosen, pick, reopen, before) => [
    // 第一行「无人格」：不带人格（2026-10-08 项目主人：人格可以留空，这一项叫「无人格」；没有人格的会话记忆单独一份（核心 P-12，原来不生效），知识库照样能查）
    { title: t('no_persona'), desc: t('no_persona_desc'), current: chosen == null, pick: () => pick(null) },
    ...(catalog.personas ?? []).map((p) => ({
      title: personaName(p),
      desc: p.problem ? t('persona_bad') : p.summary ?? '',
      tip: p.problem ? catalog.problemOf('persona', p).map((x) => problemText(ctx, x)).join('\n') : undefined,
      current: p.persona === chosen && !p.problem,
      off: !!p.problem,
      action: p.problem ? undefined : editAction('persona', p.persona, reopen, before),
      pick: () => pick(p.persona),
    })),
  ];

  /**
   * 菜单里这一行算不算现在选的：无工具的老会话（`false`）在新核心上算「无功能」那一行（P-17）。
   * @param {string} id @param {string|false|null} now
   */
  const sameAs = (id, now) => id === now || (now === false && !catalog.noTools && id === catalog.noToolsAs());

  /**
   * 预设右边写的它占多少 token（核心 DM-4 的 `tokens`，估的、不算人格；发版前 check 4，W-1119）：「约 1.2k」，没有这一格的不写。
   * @param {{tokens?: number}} p
   */
  const tokensOf = (p) => {
    const n = presetTokens(p);
    // 「约 1.2k toks」，0 的写「0 tok」（W-1123，同一天验收时项目主人定的样式）
    if (n == null) return undefined;
    return n === 0 ? t('preset_no_tokens') : t('preset_tokens', { n: short(n) });
  };

  /**
   * 预设那一行前面画什么（核心 P-5 的 `icon`，2026-12-06 主人：「预设支持设置图标，但是不显示」）：认得的图标画图标，没有的、认不出的画名字的
   * 第一个字（同编辑预设里图标那一格）
   * @param {any} p
   */
  const presetFace = (p) => (typeof p?.icon === 'string' && hasIcon(p.icon) ? { icon: p.icon } : { glyph: [...presetName(p)][0] ?? '' });

  /**
   * 预设的几行：照 `preset.list`，一行一个名字，下面简单描述（没有的不写，2026-10-23）；写错的暗着。给了 `reopen` 的同人格多一个编辑。
   * 最后一行「无工具」（核心 P-16 下）：选了交 `false`，不能编辑。
   * @param {string|false|null} chosen @param {(preset: string|false) => void} pick @param {() => void} [reopen] @param {() => void} [before]
   */
  const presetRows = (chosen, pick, reopen, before) => [
    ...(catalog.presets ?? []).map((p) => ({
      ...presetFace(p),
      title: presetName(p),
      desc: p.problem ? t('preset_bad') : p.summary ?? '',
      tip: p.problem ? catalog.problemOf('preset', p).map((x) => problemText(ctx, x)).join('\n') : undefined,
      side: p.problem ? undefined : tokensOf(p),
      current: sameAs(p.preset, chosen) && !p.problem,
      off: !!p.problem,
      action: p.problem ? undefined : editAction('preset', p.preset, reopen, before),
      pick: () => pick(p.preset),
    })),
    ...(catalog.noTools ? [{ ...presetFace(catalog.noTools), title: presetName(catalog.noTools), desc: catalog.noTools.summary ?? '', side: tokensOf(catalog.noTools), current: chosen === false, pick: () => pick(false) }] : []),
  ];

  /** 核心拒了换目录的原因写给人看的一句（`fs.list`、`session.set_workspace` 同一套原因码）。 @param {any} err */
  const refused = (err) => err?.reason === 'path_forbidden' ? t('forbidden') : err?.reason === 'not_a_directory' ? t('not_a_dir')
    : err?.reason === 'path_unreadable' ? t('not_dir') : err?.message ?? String(err);

  /**
   * 换到这个目录：空会话改选的工作区（选了默认的也记着，按钮上换成它的目录名，2026-10-08 项目主人；开会话时核心才判，这里先问
   * `fs.list` 能不能用）；开着的会话交给核心换
   * （`session.set_workspace`，核心 9-7：会话记着、别的头跟着换，不在、不是目录、在数据根里的当场拒）。成了记进最近用过的。
   * 交回一句错，成了是 `null`。
   * @param {string} path
   */
  const use = async (path) => {
    const session = chat.current();
    const def = chat.defaultWorkdir();
    try {
      if (!session) {
        await ctx.core.request('fs.list', { cwd: path, dir: '' });
        chat.setDraft({ cwd: path });
      } else {
        // 换成了的正文里多一行「工作区：路径」（照核心推来的 `session.workspace_changed`），这里不再另提示；太宽退回了工作区的，
        // `workdir.adjusted` 那边提示
        await chat.setWorkdir(session, path);
      }
    } catch (err) {
      return refused(err);
    }
    ctx.storage.set(RECENT, remember(recent(), path, def, 5));
    return null;
  };
  /** 菜单里点一项：错了写进提示。 @param {string} path */
  const pickDir = (path) => use(path).then((why) => { if (why) ctx.composer.say(why); });

  /** `/workspace 路径` 写的路径：先认写法，再换；交回一句错，成了是 `null`。 @param {string} text */
  const check = async (text) => {
    const path = readPath(text);
    return path ? use(path) : t('relative');
  };

  /**
   * 工作区的菜单：默认工作区、最近用过的、「选择文件夹…」（2026-10-08 项目主人：不要手写路径的框；要写路径用 `/workspace 路径`）。
   * 给了 `back` 的（「选项」菜单翻进来的）标题前面一个返回，选了换好回到那一屏，不收菜单。
   * @param {HTMLElement} anchor @param {boolean} below @param {() => void} [back]
   */
  const openWorkspaces = (anchor, below, back) => {
    const def = chat.defaultWorkdir();
    // 开着的会话的「默认」是它自己的那一个（核心 5-14 中）；点了照旧交账号的工作区，核心换成这个会话自己的
    const own = chat.current() ? chat.defaultWorkdirOf?.(chat.current()) ?? null : null;
    const now = chat.current() ? chat.workdir() : chat.draft().cwd ?? def;
    const others = recent().filter((p) => p !== def && p !== own);
    const which = below ? infoMenu : menu;
    // 选了一个：翻进来的换好了回到上一屏（菜单不收），不然照旧收起
    const pick = (/** @type {string} */ path) => (back ? pickDir(path).then(() => { if (which.open) back(); }) : pickDir(path));
    which.show(anchor, {
      title: t('set_workspace'),
      back,
      // 选文件夹：标题右边一个图标（2026-10-09 项目主人：做成右上角的一个图标，不占一行）
      action: { icon: 'folder-open', title: t('folders.open_short'), run: () => browse(ctx, which, anchor, below, now, pickDir, (p) => tilde(p, home())) },
      below,
      rows: [
        { title: t('default_workspace'), desc: tilde(own ?? def, home()), current: now === def || (!!own && now === own), keep: !!back, pick: () => pick(def) },
        ...(others.length ? [{ section: t('recent') }] : []),
        ...others.map((p) => ({ title: dirName(tilde(p, home())), desc: tilde(p, home()), current: now === p, keep: !!back, pick: () => pick(p) })),
      ],
    });
  };

  /**
   * 「选项」里人格、预设那一行的软盘图标（`options.js` 的 `optionsView`）：跟默认的不一样才给（`model.js` 的 `unsavedDefaults`）。
   * 点了一条 `config.set` 写成默认（「无人格」写成删掉这一项，同设置页「默认人格」），重读列表、重画这一屏；拒了写进提示。
   * @param {(o?: {still?: boolean}) => void} redraw
   */
  const saveDefaults = (redraw) => {
    const diff = unsavedDefaults(inUse(), catalog.personaDefault, catalog.presetDefault, catalog.personas ?? []);
    /** @param {string} key @param {string|null|undefined} value */
    const save = (key, value) => async () => {
      try {
        await ctx.core.request('config.set', { layer: 'system', changes: [value == null ? { key, unset: true } : { key, value }] });
      } catch (err) {
        return ctx.composer.say(/** @type {any} */ (err)?.message ?? String(err));
      }
      await catalog.load().catch(() => {});
      // 原地重画、不淡入：软盘不画了，别的不动
      if (menu.open) redraw({ still: true });
    };
    return {
      savePersona: 'persona' in diff ? save('persona.default', diff.persona) : null,
      savePreset: 'preset' in diff ? save('preset.default', diff.preset) : null,
    };
  };

  /** 人格写给人看的名字（无人格的写「无人格」） @param {string|null} id */
  const personaLabel = (id) => (id ? nameOf(id) : t('no_persona'));
  /**
   * 「选项」小菜单（`options.js` 的 `optionsView`）：三行人格、预设、工作区，照空会话现在选的、默认的写；点一行翻进那一页，选了改草稿、回到三行。
   * 人格、预设那一页同左上角会话信息卡里换人格、换预设的那一页（每行右边一个编辑）；工作区那一页桌面上同工作区的菜单，手机上开大块的卡片。
   */
  const openOptionsMenu = () => {
    const keep = (/** @type {any[]} */ rows) => rows.map((r) => ({ ...r, keep: true }));
    const main = (/** @type {{still?: boolean}} */ o = {}) => menu.show(optsBtn, optionsView({
      t,
      personas: !!catalog.personas,
      presets: !!catalog.presets,
      persona: () => personaLabel(chat.draft().persona === false ? null : inUse().persona ?? null),
      preset: () => presetNameOf(chat.draft().preset ?? inUse().preset ?? null) || t('choose_preset'),
      workspace: () => {
        const cwd = chat.draft().cwd ?? chat.defaultWorkdir();
        return cwd === chat.defaultWorkdir() ? t('default_workspace') : dirName(tilde(cwd, home()));
      },
      openPersona: personas,
      openPreset: presets,
      ...saveDefaults(main),
      openWorkspace: () => {
        if (!touchFirst()) return openWorkspaces(optsBtn, false, main);
        menu.close();
        openWorkspaceCard(workspaceDeps());
      },
    }), { still: !!o?.still });
    const personas = () => menu.show(optsBtn, {
      title: t('options.persona'), back: main,
      rows: keep(personaRows(inUse().persona ?? null, (p) => { chat.setDraft({ persona: p ?? false }); main(); }, personas, () => menu.close())),
    });
    const presets = () => menu.show(optsBtn, {
      title: t('options.preset'), back: main,
      rows: keep(presetRows(inUse().preset ?? null, (p) => { chat.setDraft({ preset: p }); main(); }, presets, () => menu.close())),
    });
    main();
  };

  /** 工作区的卡片要的（`options.js` 的 `openWorkspaceCard`）：空会话照草稿、开着的会话照它现在的工作区 @returns {import('./options.js').Deps} */
  const workspaceDeps = () => ({
    t,
    workspaces: () => {
      const def = chat.defaultWorkdir();
      const own = chat.current() ? chat.defaultWorkdirOf?.(chat.current()) ?? null : null;
      const now = chat.current() ? chat.workdir() : chat.draft().cwd ?? def;
      return [
        { path: def, title: t('default_workspace'), desc: tilde(own ?? def, home()), current: now === def || (!!own && now === own) },
        ...recent().filter((p) => p !== def && p !== own).map((p) => ({ path: p, title: dirName(tilde(p, home())), desc: tilde(p, home()), current: now === p })),
      ];
    },
    now: () => (chat.current() ? chat.workdir() : chat.draft().cwd ?? chat.defaultWorkdir()),
    use,
    readPath,
    show: (p) => tilde(p, home()),
    list: async (dir) => {
      const got = await listDirs(ctx, dir);
      return got.note || got.bad || got.dirs.length ? got : { ...got, note: t('folders.empty') };
    },
    parent: (dir) => parentDir(ctx, dir),
    // 桌面上照旧开系统的选目录对话框；手机上（主要指针是手指）卡片里浏览
    ask: touchFirst() ? null : (start) => askDir(ctx, start),
  });

  ctx.slots.mount('composer.above', { id: 'setup', order: 90, render: () => row });
  // 设置页：「人格」「预设」两页；通用页的「默认人格」「默认预设」照列表给下拉的选项（只有一个也列，2026-10-07 项目主人）
  const personaPage = new ListPage(ctx, catalog, 'persona');
  const presetPage = new ListPage(ctx, catalog, 'preset');
  ctx.slots.mount('settings.section', { id: 'personas', name: t('page.title'), render: (kit) => personaPage.render(kit) });
  ctx.slots.mount('settings.section', { id: 'presets', name: t('presets.title'), render: (kit) => presetPage.render(kit) });
  // 左上角的头像（事件 `persona.open`，2026-10-10 项目主人）：直接在页面上开这个会话用的人格（空会话照选的、默认的）的编辑卡片，不先开设置页；
  // 无人格的左上角不画头像、点不了
  ctx.on('persona.open', async () => {
    const session = chat.current();
    const id = session ? chat.persona(session) ?? null : inUse().persona ?? null;
    if (!id || !ctx.settings) return;
    if (!catalog.personas) await catalog.load().catch(() => {});
    editPersona(ctx, catalog, id, ctx.settings.kit);
  });
  // 新建项目、项目设置（整页的左栏、项目页发来，蓝图「会话整理和项目」第 8 条）：人格、预设、工作区的选法和新会话的一样
  ctx.on('project.edit', (/** @type {any} */ what) => editProject(ctx, catalog, what, { recent, recentKey: RECENT }));
  ctx.slots.mount('settings.editor', {
    id: 'setup-persona',
    key: 'persona.default',
    // 「无人格」：新会话默认不带人格（写成删掉这一项）
    options: () => [{ value: null, name: t('default_none') }, ...(catalog.personas ?? []).filter((p) => !p.problem).map((p) => ({ value: p.persona, name: personaName(p) }))],
  });
  ctx.slots.mount('settings.editor', {
    id: 'setup-preset',
    key: 'preset.default',
    options: () => (catalog.presets ?? []).filter((p) => !p.problem).map((p) => ({ value: p.preset, name: presetName(p) })),
  });
  // 终端会话（核心 8-33，给 shellhook 开的会话）用哪个人格、预设：不写是跟随默认人格、默认预设（没有单独的无人格）；那一项写
  // 「跟随新会话设置」（发版前 check 第 21 条，2026-11-09 项目主人，同终端）
  ctx.slots.mount('settings.editor', {
    id: 'setup-terminal-persona',
    key: 'terminal.persona',
    options: () => [{ value: null, name: t('follow_default') }, ...(catalog.personas ?? []).filter((p) => !p.problem).map((p) => ({ value: p.persona, name: personaName(p) }))],
  });
  ctx.slots.mount('settings.editor', {
    id: 'setup-terminal-preset',
    key: 'terminal.preset',
    options: () => [{ value: null, name: t('follow_default') }, ...(catalog.presets ?? []).filter((p) => !p.problem).map((p) => ({ value: p.preset, name: presetName(p) }))],
  });
  ctx.slots.mount('stage.info', { id: 'setup', order: 10, render: () => infoWrap });
  ctx.on('view.changed', () => draw());
  ctx.on('draft.changed', () => draw());
  ctx.on('session.opened', (id) => { if (id === null) load(); else draw(); });
  ctx.on('session.created', () => draw());
  // 核心照「工作目录太宽」退回了工作区：照实际的提示一句，用不了的那个不留在最近用过里
  // 工作目录设成了很大的目录（根目录这类）：照人选的用着，提醒一句能随便改的只有这个会话的默认工作区（核心 9-7 补；工作区那一级权限
  // LV-3 起没了，原来那句说的是它，2026-11-15 照核心 sessions.md 的 `wide` 改）
  ctx.on('workdir.wide', ({ cwd }) => ctx.composer.say(t('workspace_wide', { path: tilde(cwd ?? '', home()) })));
  ctx.on('workdir.adjusted', ({ asked, cwd }) => {
    ctx.storage.set(RECENT, recent().filter((p) => p !== asked));
    ctx.composer.say(t('workspace_adjusted', { asked: tilde(asked, home()), path: tilde(cwd, home()) }));
    draw(true);
  });
  /**
   * 几行选项交给输入框上面的列表（同 `/language`、会话列表那一个位置那一个样子：`↑` `↓` 选、`Enter` 定、`Esc` 关）。
   * @param {string} title @param {{title: string, desc?: string, side?: string, current?: boolean, off?: boolean, action?: any, pick: () => void}[]} rows
   */
  const listOf = (title, rows) => ctx.composer.pick({
    // 有编辑的列表（人格、预设）提示里多「E 编辑」
    title, hint: t(rows.some((r) => r.action) ? 'picker_hint_edit' : 'picker_hint'), note: t('picker_current'),
    // 预设右边的 token 数（W-1123：`/preset` 的列表原来没带上）
    items: rows.map((r) => ({ label: r.title, desc: r.desc || '', off: !!r.off, ...(r.side ? { side: r.side } : {}), ...(r.action ? { action: r.action } : {}) })),
    current: rows.findIndex((r) => r.current),
    choose: (/** @type {number} */ i) => rows[i]?.pick(),
  });

  /**
   * 换之前问一句（同会话信息卡片里的那一句），也在输入框上面的列表里问：「确认切换」「取消」。确认了发 `session.configure`。
   * @param {string} session @param {{persona?: string|null, preset?: string}} change
   */
  const confirmInList = (session, change) => (ctx.chat.compactable?.(session) === false
    // 没有能压缩的：不问、直接换（同会话信息卡片里的）
    ? ctx.core.request('session.configure', { session, ...change }).catch((/** @type {any} */ err) => ctx.composer.say(err?.message ?? String(err)))
    : listOf(t('info.switch_confirm'), [
    { title: t('info.confirm_switch'), pick: async () => {
      try {
        await ctx.core.request('session.configure', { session, ...change });
      } catch (err) {
        ctx.composer.say(/** @type {any} */ (err)?.message ?? String(err));
      }
    } },
    { title: t('info.cancel'), pick: () => {} },
  ]));

  /**
   * `/persona`、`/preset`（2026-10-20 项目主人：网页还不支持，加上；不开左上角的卡片，用列表就行——要的是输入框上面那种列表）：空会话里列人格、预设，
   * 选的是新会话用的（同「选择人格」「选择预设」）；开着的会话列换人格、换预设（现在的写「当前」，选了别的先问一句再换，核心 P-13）。
   * 在项目里的会话人格、预设由项目定，不换。
   * @param {'persona'|'preset'} kind
   */
  const pickFor = async (kind) => {
    if (!catalog.personas || !catalog.presets) await catalog.load().catch(() => {});
    const session = chat.current();
    if (!session) {
      if (kind === 'persona') listOf(t('choose_persona'), personaRows(inUse().persona ?? null, (p) => chat.setDraft({ persona: p ?? false }), () => pickFor('persona')));
      else listOf(t('choose_preset'), presetRows(inUse().preset ?? null, (p) => chat.setDraft({ preset: p }), () => pickFor('preset')));
      return;
    }
    if (chat.projectOf?.(session)) {
      ctx.composer.say(t('project_fixed'));
      return;
    }
    if (kind === 'persona') {
      const now = chat.persona(session);
      listOf(t('info.switch_persona'), personaRows(now, (p) => { if (p !== now) confirmInList(session, { persona: p }); }, () => pickFor('persona')));
    } else {
      const now = chat.preset(session);
      listOf(t('info.switch_preset'), presetRows(now, (p) => { if (p !== now) confirmInList(session, { preset: p === false ? null : p }); }, () => pickFor('preset')));
    }
  };
  ctx.commands.register({ name: 'persona', session: true, summary: t('command_persona') }, () => pickFor('persona'));
  ctx.commands.register({ name: 'preset', session: true, summary: t('command_preset') }, () => pickFor('preset'));
  ctx.commands.register({ name: 'workspace', session: true, summary: t('command'), args: true }, async (words) => {
    const text = (words ?? '').trim();
    // 空会话里没写路径：开工作区的卡片（输入框上面不再有工作区按钮，W-1209）
    if (!text) return chat.current() ? openWorkspaces(pathBtn ?? info, true) : void openWorkspaceCard(workspaceDeps());
    const why = await check(text);
    if (why) ctx.composer.say(why);
  });
  ctx.effect(() => () => {
    menu.close();
    infoMenu.close();
    ctx.composer.lock(null);
  });
  load();
}
