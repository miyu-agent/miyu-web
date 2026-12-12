// @ts-check
//! 人格的外观那几行（蓝图 `web.md`「主题」的「跟着人格的外观」第 4、6、8 条；核心 P-5 头像、P-6 主题色和背景图）：人格的编辑卡片里
//! 最上面三行，换、删都当场存（只带这一样的 `persona.set`），不等「保存」。图本身就是按钮（2026-10-11 项目主人定，不要一排字的按钮）：
//! - 头像：圆的图（没有的画名字的第一个字），点它换，悬停盖一层写「更换」；有头像的右上角一个小 × 移除。不是正方形的先裁（`crop.js`）。
//! - 主题色：一排方块：「自动」（照头像取的第一名，就是不存；块上铺那个颜色、写 A）、头像的候选色（核心算好在人格里给的 `seeds`，最多四个，
//!   2026-10-14 项目主人定头像取色归核心；点一下存成这个人格的主色）、
//!   「+」（浏览器的取色器；选的不在那四色里的在「+」前面多画一块）；现在用的那一块上画一个勾。
//! - 背景图：浅色、深色两张 16:9 的小图并排（核心 P-18），各自下面写「浅色」「深色」。每一张没有的是一块底色、写「添加」，点它选图；
//!   有图的悬停盖一层，两个按钮「更换」「焦点」（`focus.js`，改的是这一张的焦点），右上角一个小 ×。没设的那一张画另一张的淡图、写
//!   「同浅色」「同深色」（挑法同铺的时候，`backdrops.js`），点它添加。下面一行「透明度」滑杆，两张共用，拖的时候整页当场跟着变
//!   （`look.preview`），松手存（核心 P-7）。大的先缩小、存成 WebP（存不了的 JPEG，照片存 PNG 太大）。

import { h, icon, replace } from '../../src/lib/dom.js';
import { inkOf } from '../../src/lib/md3/index.js';
import { shrink, store, backgroundBlob, BACKGROUND_ACCEPT } from './avatars.js';
import { cropAvatar } from './crop.js';
import { chooseFocus } from './focus.js';
import { bgPair, mediaEl, busyLayer } from './bg-pair.js';
import { isVideo, stillOf } from '../../src/lib/media-kind.js';

/** 核心收头像、背景图的上限（P-5 头像 1 MiB；P-6 背景图 5 MiB，`blob.put` 收图就封在 5 MiB）：缩小以后还超的再压（`avatars.js` 的 `shrink`） */
const AVATAR_BYTES = 1024 * 1024;
/** 人格没设透明度时画多少（蓝图第 6 条：盖 80% 的底色） */
const OPACITY_DEFAULT = 20;

export class Appearance {
  /**
   * @param {any} ctx @param {import('./form.js').Kit} kit @param {import('./catalog.js').Catalog} catalog @param {string} id
   * @param {{saved: () => void, say: (text: string) => void, name: () => string}} hooks 存了（列表重读）、写一句（出错）、现在的名字（没头像时画第一个字）
   */
  constructor(ctx, kit, catalog, id, hooks) {
    this.ctx = ctx;
    this.kit = kit;
    this.catalog = catalog;
    this.id = id;
    this.hooks = hooks;
    this.t = (/** @type {string} */ key, /** @type {any} */ fields) => ctx.text(key, fields);
    /** `persona.get` 的那三格：头像、背景图的版本，自选的主题色；没有的是 `null` */
    this.avatar = /** @type {string|null} */ (null);
    this.background = /** @type {string|null} */ (null);
    /** 深色背景图的版本（核心 P-18）；没有的是 `null`，深色时用浅色那张 */
    this.backgroundDark = /** @type {string|null} */ (null);
    this.seed = /** @type {string|null} */ (null);
    /** 头像的候选色（核心给的，打分高的在前；没头像的是空的） */
    this.seeds = /** @type {string[]} */ ([]);
    /** 背景图的透明度（0–100）、焦点（`[x, y]`）（核心 P-7）；没设的 `null` */
    this.opacity = /** @type {number|null} */ (null);
    this.focus = /** @type {[number, number]|null} */ (null);
    /** 深色背景图的焦点（核心 P-18）；没设的 `null` */
    this.focusDark = /** @type {[number, number]|null} */ (null);
    /** 背景图的模糊程度（1–100，核心 P-7 补）；没设的 `null` 是不模糊（滑杆上是 0） */
    this.blur = /** @type {number|null} */ (null);
    // 三行各一格（换了、读到了只重画它，不动写了一半的字）
    this.avatarBox = h('div.setup-avatar-box');
    this.seedBox = h('div.setup-seed-box');
    this.backgroundBox = h('div.setup-bg-box');
    /** 背景图那一格最近点的是哪一张（重画以后焦点回到它） @type {'background'|'background_dark'|null} */
    this.focusKind = null;
    /** 在传的那一张背景（核心 P-20）：哪一张、怎么取消、小图上盖的那一层（重画时换新的） */
    this.uploading = /** @type {{kind: string, cancel: () => void, layer: ReturnType<typeof busyLayer>|null}|null} */ (null);
  }

  /** 照 `persona.get` 的回应记下。 @param {any} got */
  set(got) {
    this.avatar = got?.avatar ?? null;
    this.background = got?.background ?? null;
    this.backgroundDark = got?.background_dark ?? null;
    this.seed = got?.seed ?? null;
    this.seeds = Array.isArray(got?.seeds) ? got.seeds : [];
    this.opacity = got?.background_opacity ?? null;
    this.focus = got?.background_focus ?? null;
    this.focusDark = got?.background_dark_focus ?? null;
    this.blur = got?.background_blur ?? null;
  }

  /** 三行都画一遍。 */
  paint() {
    this.paintAvatar();
    this.paintSeed();
    this.paintBackground();
  }

  paintAvatar() {
    const t = this.t;
    const url = this.imageUrl(this.catalog.avatars, this.avatar, () => this.paintAvatar(), this.avatarBox);
    const pick = this.filePicker((file) => this.changeImage('avatar', file));
    this.redraw(this.avatarBox,
      // 没有头像的：一个「添加图片」的记号，不写名字的第一个字（看着像设了头像，2026-10-20 项目主人）
      this.picture('avatar', url ? h('img', { src: url, alt: '' }) : h('span.setup-pic-initial', icon('image-plus')), !!url,
        () => pick.click(), this.avatar ? () => this.setPart('avatar', { unset: true }) : null),
      pick);
  }

  paintSeed() {
    const t = this.t;
    const colors = this.seeds;
    const input = /** @type {HTMLInputElement} */ (h('input.setup-color-input', { type: 'color', value: this.seed ?? colors[0] ?? '#3368c0', tabindex: '-1', 'aria-hidden': 'true' }));
    input.addEventListener('change', () => this.setPart('seed', input.value));
    const open = () => (typeof input.showPicker === 'function' ? input.showPicker() : input.click());
    /** 一块：现在用的画一个勾 @param {string} cls @param {string} title @param {boolean} on @param {string|null} fill @param {any} mark @param {() => void} act */
    const block = (cls, title, on, fill, mark, act) => h(`button.setup-swatch${cls}${on ? '.is-on' : ''}`, {
      type: 'button', title, 'aria-label': title, 'aria-pressed': String(on), onclick: act,
      style: fill ? `background: ${fill}; color: ${inkOf(fill)}` : '',
    }, on ? icon('check') : mark);
    const choose = (/** @type {string} */ hex) => () => (this.seed === hex ? undefined : this.setPart('seed', hex));
    // 自选的不在头像那几种里的：在「+」前面多画一块，点它再选
    const own = this.seed && !colors.includes(this.seed) ? this.seed : null;
    this.redraw(this.seedBox,
      block('.is-auto', t('edit.seed_auto'), !this.seed, colors[0] ?? null, 'A', () => (this.seed ? this.setPart('seed', { unset: true }) : undefined)),
      colors.map((hex) => block('', hex, this.seed === hex, hex, null, choose(hex))),
      own ? block('', own, true, own, null, open) : null,
      block('.is-pick', t('edit.seed_pick'), false, null, icon('plus'), open),
      input);
  }

  /** 背景图那一格：浅色、深色两张小图并排，下面两张共用的透明度、模糊（核心 P-18）。 */
  paintBackground() {
    const t = this.t;
    const repaint = () => this.paintBackground();
    const urls = {
      background: this.imageEntry(this.catalog.backgrounds, this.background, repaint, this.backgroundBox),
      background_dark: this.imageEntry(this.catalog.backgroundsDark, this.backgroundDark, repaint, this.backgroundBox),
    };
    const picks = {
      background: this.filePicker((file) => this.changeImage('background', file), BACKGROUND_ACCEPT),
      background_dark: this.filePicker((file) => this.changeImage('background_dark', file), BACKGROUND_ACCEPT),
    };
    const pair = bgPair(t, { background: !!this.background, background_dark: !!this.backgroundDark }, urls, {
      image: (kind, media) => this.picture(kind, mediaEl(media), true, () => picks[kind].click(), () => this.setPart(kind, { unset: true }),
        [{ label: t('edit.focus'), act: () => this.pickFocus(kind, media) }]),
      // 有版本、图还没取到的照空的画，× 照样在
      empty: (kind) => this.picture(kind, h('span.setup-pic-empty', icon('image'), t('edit.add_short')), false, () => picks[kind].click(),
        (kind === 'background' ? this.background : this.backgroundDark) ? () => this.setPart(kind, { unset: true }) : null),
      pick: (kind) => picks[kind].click(),
      // 点过哪一张，重画以后焦点回到那一张（不然落到浅色那张上，它的悬停层一直亮着）
      touched: (kind) => { this.focusKind = kind; },
      busy: (kind) => {
        const up = this.uploading;
        if (up?.kind !== kind) return null;
        up.layer = busyLayer(t, up.cancel);
        return up.layer.el;
      },
    });
    const any = !!(urls.background || urls.background_dark);
    this.redraw(this.backgroundBox,
      pair,
      any ? this.opacityRow() : null,
      any ? this.blurRow() : null,
      picks.background, picks.background_dark);
  }

  /** 「透明度」一行：拖的时候整页当场跟着变，松手存。 */
  opacityRow() {
    const value = this.opacity ?? OPACITY_DEFAULT;
    const shown = h('span.setup-opacity-value', `${value}%`);
    const slider = /** @type {HTMLInputElement} */ (h('input.setup-range', { type: 'range', min: '0', max: '100', step: '1', value: String(value), 'aria-label': this.t('edit.opacity') }));
    slider.addEventListener('input', () => {
      shown.textContent = `${slider.value}%`;
      this.ctx.emit('look.preview', { persona: this.id, opacity: Number(slider.value) });
    });
    slider.addEventListener('change', () => this.setPart('background_opacity', Number(slider.value)));
    return h('div.setup-opacity', h('span.setup-opacity-name', this.t('edit.opacity')), slider, shown);
  }

  /**
   * 「模糊」一行：同「透明度」，滑杆 0–100，拖的时候整页当场跟着变，松手存；拖到 0 是不模糊，删掉（2026-10-21 项目主人：不要开关，0 就是关了）。
   */
  blurRow() {
    const value = this.blur ?? 0;
    const shown = h('span.setup-opacity-value', String(value));
    const slider = /** @type {HTMLInputElement} */ (h('input.setup-range', { type: 'range', min: '0', max: '100', step: '1', value: String(value), 'aria-label': this.t('edit.blur') }));
    slider.addEventListener('input', () => {
      shown.textContent = slider.value;
      this.ctx.emit('look.preview', { persona: this.id, blur: Number(slider.value) });
    });
    slider.addEventListener('change', () => {
      const n = Number(slider.value);
      this.setPart('background_blur', n > 0 ? n : { unset: true });
    });
    return h('div.setup-opacity', h('span.setup-opacity-name', this.t('edit.blur')), slider, shown);
  }

  /**
   * 选焦点：开窗口，「确定」存、「居中」删掉。改的是从哪一张开的那一张的焦点（核心 P-18：深色的存 `background_dark_focus`）；整页预览带
   * `kind`，铺着的就是这一张才看得见。
   * 视频（核心 P-19）照它的第一帧选。
   * @param {'background'|'background_dark'} kind @param {import('./bg-pair.js').Media} media
   */
  async pickFocus(kind, media) {
    const url = isVideo(media.type) ? await stillOf(media.url) : media.url;
    if (!url) return;
    const dark = kind === 'background_dark';
    const got = await chooseFocus({
      text: this.t, kit: this.kit, from: this.backgroundBox,
      preview: (focus) => this.ctx.emit('look.preview', focus ? { persona: this.id, focus, kind } : null),
    }, url, dark ? this.focusDark : this.focus);
    const part = dark ? 'background_dark_focus' : 'background_focus';
    if (got === 'center') await this.setPart(part, { unset: true });
    else if (got) await this.setPart(part, got);
  }

  /**
   * 一张图（头像、背景图）：图本身是按钮，点了换；有图的悬停盖一层写「更换」；`remove` 有的右上角一个小 ×。`actions` 有的（背景图），悬停
   * 那一层里是一排按钮：「更换」和它们。
   * @param {'avatar'|'background'|'background_dark'} part @param {Node} inner @param {boolean} shown 有图 @param {() => void} change
   * @param {(() => void)|null} remove @param {Array<{label: string, act: () => void}>} [actions]
   */
  picture(part, inner, shown, change, remove, actions = []) {
    const t = this.t;
    const changeTitle = t(`edit.${part}_change`);
    const removeTitle = t(`edit.${part}_remove`);
    const main = shown && actions.length
      ? h('div.setup-pic-main.has-actions', inner,
        h('span.setup-pic-hover', [{ label: t('edit.change_short'), act: change }, ...actions].map((a) => h('button.setup-pic-action', { type: 'button', onclick: a.act }, a.label))))
      : h('button.setup-pic-main', { type: 'button', title: changeTitle, 'aria-label': changeTitle, onclick: change },
        inner, shown || part === 'avatar' ? h('span.setup-pic-hover', { 'aria-hidden': 'true' }, t('edit.change_short')) : null);
    return h(`div.setup-pic.is-${part}`, main,
      remove ? h('button.setup-pic-remove', { type: 'button', title: removeTitle, 'aria-label': removeTitle, onclick: remove }, icon('x')) : null);
  }

  /**
   * 重画一格。焦点在里面的（刚点的按钮换掉了）放到新画的选中的那一个、没有的第一个按钮上：不然焦点掉到页面上，`Esc` 关不了卡片。
   * @param {HTMLElement} box @param {...any} children
   */
  redraw(box, ...children) {
    const had = box.contains(document.activeElement);
    replace(box, ...children);
    const slot = this.focusKind ? box.querySelector(`.setup-bg-slot[data-kind="${this.focusKind}"] button`) : null;
    if (had) /** @type {HTMLElement|null} */ (slot ?? box.querySelector('button.is-on') ?? box.querySelector('button'))?.focus({ preventScroll: true });
  }

  /**
   * 一张图的地址：缓存里没有的去取，取到了重画这一格（这一格不在页面上了就不画）。
   * @param {import('./avatars.js').PersonaImages} images @param {string|null} version @param {() => void} repaint @param {HTMLElement} box
   */
  imageUrl(images, version, repaint, box) {
    return this.imageEntry(images, version, repaint, box)?.url ?? null;
  }

  /**
   * 同 [`imageUrl`]，连媒体类型一起交（背景图可以是视频，核心 P-19）。
   * @param {import('./avatars.js').PersonaImages} images @param {string|null} version @param {() => void} repaint @param {HTMLElement} box
   */
  imageEntry(images, version, repaint, box) {
    const got = images.entry(this.id, version);
    if (!got && version) {
      const again = () => {
        this.catalog.listeners.delete(again);
        if (box.isConnected) repaint();
      };
      this.catalog.listeners.add(again);
    }
    return got;
  }

  /** 选图的框（藏着，按钮点它）。 @param {(file: File) => void} onPick @param {string} [accept] 收哪几种（背景图另收动图、视频） */
  filePicker(onPick, accept = 'image/png,image/jpeg,image/webp,image/*') {
    const pick = /** @type {HTMLInputElement} */ (h('input', { type: 'file', accept, hidden: true }));
    pick.addEventListener('change', () => {
      const file = pick.files?.[0];
      pick.value = '';
      if (file) onPick(file);
    });
    return pick;
  }

  /** 换成选的这张：大的先缩小，传成 blob，再交给核心。 @param {'avatar'|'background'|'background_dark'} part @param {File} file */
  async changeImage(part, file) {
    const cfg = this.ctx.config;
    try {
      // 头像不是正方形的先裁；取消了就不换
      const source = part === 'avatar' ? await cropAvatar({ text: this.t, kit: this.kit, from: this.avatarBox }, file) : file;
      if (!source) return;
      if (part === 'avatar') {
        const blob = await shrink(source, cfg.avatar_side, { maxBytes: AVATAR_BYTES });
        await this.setPart(part, { blob: await store(this.ctx.core, blob, { chunk: cfg.avatar_chunk_bytes, tries: cfg.avatar_tries }, part) });
        return;
      }
      // 背景（核心 P-20）：照背景的用途传（最大 100 MiB），小图上盖一层进度、能取消
      const blob = await backgroundBlob(source, cfg, this.t);
      const stop = new AbortController();
      this.uploading = { kind: part, cancel: () => stop.abort(), layer: null };
      this.paintBackground();
      const hash = await store(this.ctx.core, blob, {
        chunk: cfg.avatar_chunk_bytes, tries: cfg.avatar_tries, purpose: 'persona_background', signal: stop.signal,
        progress: (/** @type {number} */ n) => this.uploading?.layer?.set(n / Math.max(1, blob.size)),
      }, part);
      this.uploading = null;
      await this.setPart(part, { blob: hash });
    } catch (err) {
      const cancelled = /** @type {any} */ (err)?.name === 'AbortError';
      if (this.uploading) {
        this.uploading = null;
        this.paintBackground();
      }
      this.hooks.say(cancelled ? '' : /** @type {any} */ (err)?.data?.message ?? /** @type {any} */ (err)?.message ?? String(err));
    }
  }

  /**
   * `persona.set` 只带这一样（头像、背景图 `{blob}` 换、`{unset: true}` 删；主题色 `#rrggbb` 设、`{unset: true}` 回到自动；透明度、焦点（P-7）写数、`{unset: true}` 删），存了重读、
   * 重画这三行，叫列表、左上角、对话区跟着换。
   * @param {'avatar'|'background'|'background_dark'|'seed'|'background_opacity'|'background_focus'|'background_dark_focus'|'background_blur'} part
   * @param {any} value
   */
  async setPart(part, value) {
    try {
      await this.ctx.core.request('persona.set', { persona: this.id, [part]: value });
      this.set(await this.ctx.core.request('persona.get', { persona: this.id }));
      this.hooks.say('');
      this.paint();
      this.hooks.saved();
    } catch (err) {
      // 存不了的：整页回到原来的样子（预览收掉）
      this.ctx.emit('look.preview', null);
      this.hooks.say(/** @type {any} */ (err)?.data?.message ?? /** @type {any} */ (err)?.message ?? String(err));
    }
  }
}
