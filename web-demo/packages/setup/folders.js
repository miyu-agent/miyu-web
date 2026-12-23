// @ts-check
//! 选文件夹（蓝图 `web.md`「人格、预设、工作区」第 4 条）：先照宿主的 `files.pickDir()` 开系统的选目录对话框（2026-10-08 项目主人：
//! 选择文件夹应该打开目录选择器；浏览器经桥开，桌面端自己开），点了取消就算了；开不了的（交 `null`：页面开在别的机器上、那台机器上
//! 没有对话框程序）在菜单里画一个文件夹浏览器，列核心那台机器上的目录（`fs.list`，路径都照核心给的，
//! 哪个系统都一样）：顶上是现在的目录，一行一个子目录，点进去；「上一级」照 `fs.realpath` 的 `..`；「选这个目录」交出去。点开的点
//! 文件夹不收起菜单。以点开头的隐藏目录不列（要用的直接写路径）。
//! 等系统的对话框回来时菜单里写「正在打开…」，下面「取消」「手动选择」（对话框开在别的窗口后面、看不见的时候照样能选，W-1134），等的时候
//! 再点不另发；网页软件说已经开着一个的菜单里写那一句（2026-10-30 桌面端：Windows 上框开在后面看不见，点了十几次）。

import { h } from '../../src/lib/dom.js';
import { plainPath } from './model.js';

/**
 * 列一个目录里的子目录（`fs.list`，以点开头的不列），照名字排；列不了的写为什么（`bad`）。文件夹浏览器和手机上的「选项」共用。
 * @param {any} ctx @param {string} dir
 * @returns {Promise<{dirs: {name: string, full: string}[], note: string, bad: boolean}>}
 */
export async function listDirs(ctx, dir) {
  const t = (/** @type {string} */ key) => ctx.text(key);
  try {
    const got = await ctx.core.request('fs.list', { cwd: dir, dir: '' });
    const name = (/** @type {any} */ x) => x.path.replace(/[\\/]+$/, '');
    const dirs = (got?.items ?? []).filter((/** @type {any} */ x) => x.dir && !x.path.startsWith('.'))
      .map((/** @type {any} */ x) => ({ name: name(x), full: x.full })).sort((a, b) => a.name.localeCompare(b.name));
    return { dirs, note: got?.partial ? t('folders.partial') : '', bad: false };
  } catch (err) {
    return { dirs: [], note: /** @type {any} */ (err)?.reason === 'path_forbidden' ? t('forbidden') : t('not_dir'), bad: true };
  }
}

/** 上一级目录（`fs.realpath` 的 `..`）；问不到的是 `null`。 @param {any} ctx @param {string} dir @returns {Promise<string|null>} */
export const parentDir = (ctx, dir) => ctx.core.request('fs.realpath', { path: '..', cwd: dir }).then((/** @type {any} */ r) => r?.path ?? null, () => null);

/** 正在等系统的选目录对话框回来 */
let waiting = false;

/**
 * 开系统的选目录对话框（宿主的 `files.pickDir()`，浏览器经桥开，桌面端自己开），等它回来：交回选的路径、`false`（取消了）、
 * `{busy: true}`（已经开着一个）；开不了（宿主没有、页面开在别的机器上）是 `null`。菜单里的文件夹浏览器、「选项」卡片共用。
 * @param {any} ctx @param {string} start @returns {Promise<any>}
 */
export async function askDir(ctx, start) {
  if (waiting) return { busy: true };
  const asking = ctx.host?.files?.pickDir?.({ title: ctx.text('folders.title'), start });
  if (!asking) return null;
  waiting = true;
  try {
    return await asking;
  } catch {
    return null;
  } finally {
    waiting = false;
  }
}

/**
 * 会话信息卡里工作区那一行：点整行更换工作区（2026-11-03 项目主人，W-1072），行末的图标用文件管理器打开现在这一个（2026-12-23 主人：「无法打开会话
 * 工作区文件夹」；原来那个图标也是更换），卡片不收。页面不在这台电脑上、还不知道工作区在哪的没有图标。
 * @param {{t: (key: string) => string, files: import('../../src/lib/open-file.js').FileOpener|undefined, dir: string|null|undefined, title: string, change: () => void}} o
 *   `files` 是服务 `chat` 的 `files`；`dir` 会话的工作区（核心给的），`title` 显示的那一份 @returns {import('./menu.js').Row}
 */
export const workspaceRow = ({ t, files, dir, title, change }) => ({
  label: t('info.workspace'), title, tip: t('info.change_workspace'), wrap: true, keep: true, pick: change,
  ...(dir && files?.local() ? { action: { icon: 'folder-open', title: t('info.open_workspace'), run: () => void files.folder(dir) } } : {}),
});

/**
 * 在菜单里浏览文件夹，从 `start` 开始。
 * @param {any} ctx
 * @param {import('./menu.js').Menu} menu
 * @param {HTMLElement} anchor
 * @param {boolean} below
 * @param {string} from 从哪个目录开始
 * @param {(path: string) => void} done 选定了
 * @param {(path: string) => string} show 路径写给人看的样子（家目录写 `~`）
 */
export async function browse(ctx, menu, anchor, below, from, done, show) {
  const t = (key, fields) => ctx.text(key, fields);
  // Windows 的原样路径（`\\?\C:\…`）先换成平常的写法：对话框、浏览器都认不了它
  const start = plainPath(from);
  const button = (label, primary, onclick, off = false) => h(`button.setup-menu-btn${primary ? '.is-primary' : ''}`, { type: 'button', onclick, disabled: off }, label);
  const go = async (/** @type {string} */ dir, /** @type {string} */ why = '') => {
    const { dirs, note, bad } = await listDirs(ctx, dir);
    const parent = await parentDir(ctx, dir);
    const up = parent && parent !== dir ? () => go(parent) : undefined;
    menu.show(anchor, {
      title: show(dir),
      below,
      back: up,
      note: why || note || (dirs.length ? '' : t('folders.empty')),
      rows: [
        ...(up ? [{ title: t('folders.up'), icon: 'arrow-up', pick: up }] : []),
        ...dirs.map((x) => ({ title: x.name, icon: 'folder', pick: () => go(x.full) })),
      ],
      foot: [button(t('folders.cancel'), false, () => menu.close()), button(t('folders.choose'), true, () => { menu.close(); done(dir); }, bad)],
    });
  };
  // 系统的选目录对话框：等它回来时菜单里写「正在打开…」，下面一个「手动选择」（2026-11-10 项目主人：Mac 上会话标题菜单、新建项目里点了
  // 什么都没有——对话框开在浏览器后面，原来那句提示写在输入框上面，项目框盖着看不见；W-1134）。选了交出去；取消了（`false`）收起菜单；
  // 已经开着一个的照旧在菜单里等；开不了（`null`）的画浏览器、写一句为什么。点了「手动选择」的以后对话框回来什么都不做。
  let here = false;
  const browseHere = () => { here = true; void go(start); };
  const wait = (/** @type {string} */ note) => menu.show(anchor, {
    title: t('folders.title'),
    below,
    note,
    rows: [],
    foot: [button(t('folders.cancel'), false, () => { here = true; menu.close(); }), button(t('folders.here'), true, browseHere)],
  });
  if (waiting) return void wait(t('folders.busy'));
  const asking = ctx.host?.files?.pickDir?.({ title: t('folders.title'), start });
  if (!asking) return void (await go(start));
  waiting = true;
  wait(t('folders.opening'));
  /** @type {any} */
  let picked = null;
  try {
    picked = await asking;
  } catch {
    picked = null;
  } finally {
    waiting = false;
  }
  if (here) return;
  if (typeof picked === 'string') {
    menu.close();
    return done(plainPath(picked));
  }
  if (picked === false) return void menu.close();
  if (picked?.busy) return void wait(t('folders.busy'));
  // 这台电脑上对话框起不来的：画浏览器，下面写一句
  await go(start, t('folders.fallback'));
}
