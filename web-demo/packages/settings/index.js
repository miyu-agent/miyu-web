// @ts-check
//! 设置页（软件包 `settings`，蓝图 `web.md`「设置页」、`web/architecture.md`「设置页」）：页面正中的弹窗，核心的配置和网页自己的
//! 设置都在这里改。打开：左栏底下的齿轮、`/settings`、`/config`（直接到「模型」）、`/pkg`（直接到「软件包」）、`Ctrl+,`（macOS `⌘,`）。
//! 声明 `settings.section`（多一页：桌面端的设置以后挂这里；人格那一页由软件包 `setup` 挂）、`settings.editor`（keyed，照配置项的键：
//! `{options(): [{value, name}], hidden(): boolean}`，给这一项下拉的选项、没得选时藏了这一行；默认人格由软件包 `setup` 给）。

import { h, icon } from '../../src/lib/dom.js';
import { SettingsDialog } from './dialog.js';
import { ProviderFlow } from './onboard/flow.js';
import { sectionKit } from './kit.js';
import { settingsOf, without, ACCESS } from '../../src/lib/launch.js';
import { lanCard } from './lan-card.js';
import { withEye } from './account.js';
import { Downloads } from './downloads.js';

/** @param {any} ctx */
export function apply(ctx) {
  ctx.slots.declare('settings.section', 'list');
  ctx.slots.declare('settings.editor', 'keyed');
  // 网页包的设置页里包自己画的一块（keyed，键是包编号；蓝图 web.md「设置页」第 13 条：右侧边栏的「卡片」）
  ctx.slots.declare('settings.package', 'keyed');
  /** @type {SettingsDialog|null} */
  let dialog = null;
  /** 打开、到 `page` 那一页（`null` 是上次看的）；点名了一组的（`group`：「访问」）滚到那一组 @param {string|null} page @param {string|null} [group] */
  const open = (page, group = null) => {
    if (dialog?.isOpen) {
      if (page) dialog.show(page);
      if (group) dialog.reveal(group);
      return;
    }
    dialog = new SettingsDialog(ctx);
    dialog.downloads = downloads;
    dialog.open(page, group);
  };
  ctx.effect(() => () => dialog?.close());
  // 下载队列（`downloads.js`）：设置包自己的一份，关了设置框照样在办；进度照核心推来的记。入口只在「下载软件」页的工具栏（2026-12-06 主人：
  // 对话区右上角那个按钮去掉，「只放在设置里」）
  const downloads = new Downloads();
  const onProgress = (/** @type {string} */ method, /** @type {any} */ params) => { downloads.push(method, params); };
  ctx.core.onPush(onProgress);
  ctx.effect(() => () => ctx.core.pushes?.delete(onProgress));
  // 设置框关着时办完一件：输入框上面说一句（开着的设置里照旧看得到状态、装好的提示）
  let ended = 0;
  downloads.listen((what) => {
    if (what !== 'change') return;
    const n = downloads.finished.length;
    const end = n > ended ? downloads.finished[0] : null;
    ended = n;
    if (!end || dialog?.isOpen) return;
    const t = (/** @type {string} */ k, /** @type {any} */ f) => ctx.text(k, f);
    const said = end.ok ? t('downloads.said', { state: t(`downloads.done_${end.kind}`), name: end.name }) : t('downloads.said_failed', { name: end.name, why: end.why ?? '' });
    ctx.composer?.say(said, end.ok);
  });
  // 主题那几套换了（换了壁纸、人格的头像）：开着的设置页重画「主题」一组（卡片的小样、「主色」）
  ctx.slots.watch('theme.palettes', () => {
    if (dialog?.isOpen) dialog.refreshLook?.();
  });
  // 皮肤包来了、走了：「皮肤」那一行跟着变
  ctx.slots.watch('skin.packs', () => {
    if (dialog?.isOpen) dialog.refreshLook?.();
  });
  // 给第一次引导的（蓝图「第一次引导」第 12 条）：和设置页一个样子的控件、接一家供应商的几屏（设置页的「＋ 添加供应商」也是它）
  ctx.provide('settings', {
    /** 控件画在 `panel` 里（菜单开在它上面），提示交给 `toast`。 @param {HTMLElement} panel @param {(text: string) => void} toast */
    kit: (panel, toast) => sectionKit({ panel, ctx, toast }),
    /** @param {import('./onboard/flow.js').Host} host */
    providers: (host) => new ProviderFlow(ctx, host, 'welcome'),
    /** 打开设置、到某一页（别的包挂的页：记忆页的 `/memory`、人格详情的「记忆 N 条」） @param {string|null} [page] */
    open: (page) => open(page ?? null),
    /** 关上（记忆详情里点出处打开那个会话） */
    close: () => dialog?.close(),
    /**
     * 第一次引导「在别的设备上用」那一屏（W-1086）：`card` 是别的设备打开的那张卡（地址、复制、二维码，同「访问」一组），`secret` 给访问密码框
     * 右边加一个眼睛（同「访问」那一格）
     */
    lan: {
      /** @param {string} url */
      card: (url) => lanCard(ctx, url),
      /** @param {HTMLInputElement} input */
      secret: (input) => withEye(input, (k) => ctx.text(k)),
    },
  });
  // 「默认界面」（`ui.head`，核心 9-3）：下拉的选项照核心的软件包清单（界面包），名字照清单
  ctx.slots.mount('settings.editor', {
    id: 'settings-head',
    key: 'ui.head',
    options: () => (dialog?.heads ?? []).map((p) => ({ value: p.package, name: p.name ?? p.package })),
  });
  ctx.commands.register({ name: 'settings', summary: ctx.text('command_settings') }, () => open(null));
  ctx.commands.register({ name: 'config', summary: ctx.text('command_config') }, () => open('models'));
  ctx.commands.register({ name: 'pkg', summary: ctx.text('command_pkg') }, () => open('packages'));
  ctx.commands.register({ name: 'market', summary: ctx.text('command_market') }, () => open('market'));

  // 打开时点名开设置（`miyu web --settings [<分页>]`，W-1085：托盘程序的「设置…」「在手机上打开…」）：空的到上次看的那一页（同点齿轮），
  // `access` 到「通用」里「访问」那一组，别的到那一页；读完从地址栏抹掉
  const nav = ctx.host.route;
  const hash = nav?.current() ?? '';
  const asked = settingsOf(hash);
  if (without(hash, ['settings']) !== hash) nav.replace(without(hash, ['settings']));
  if (asked !== null) open(asked === ACCESS ? 'general' : asked || null, asked === ACCESS ? ACCESS : null);

  const gear = h('button.icon-button.set-gear', { type: 'button', title: ctx.text('open'), 'aria-label': ctx.text('open'), onclick: () => open(null) }, icon('settings'), h('i.set-gear-dot', { 'aria-hidden': 'true' }));
  ctx.slots.mount('sidebar.actions', {
    id: 'settings',
    order: 10,
    render: () => gear,
  });

  // `Ctrl+,`（macOS `⌘,`）：照系统软件打开偏好设置的习惯；浏览器不占这个键
  const onKey = (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== ',' || e.altKey || e.shiftKey) return;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    if (mac ? !e.metaKey : !e.ctrlKey) return;
    e.preventDefault();
    open(null);
  };
  ctx.effect(() => {
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
}
