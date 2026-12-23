// @ts-check
//! 打开一个本机文件、在文件管理器里选中它、打开一个文件夹、复制路径，做完提示哪一句（蓝图 `web.md`「读本机文件」第 4 条）：只写这一份，
//! 回答里的路径、时间线的差异、右侧边栏、会话信息卡、只给路径的附件共用。请这台电脑做的事都经宿主（服务 `host` 的 `files`）；开不了的（页面开在
//! 别的设备上、没有能开它的程序）退回复制路径。

/** 接在路径后面的行号：`:12`、`:12:3`、`:12-20`、`#L12`、`#12`、`#L12-L20` */
const LINE = /(?::\d+(?:[-:]\d+)?|#L?\d+(?:-L?\d+)?)$/i;

/** 接在 `名字.后缀` 后面的小节：`README.md#安装` */
const SECTION = /([^\\/]\.[a-z0-9]+)#[^\\/]*$/i;

/** 去掉路径末尾的行号、小节；没有的照原样 @param {string} path */
export const lineless = (path) => path.replace(LINE, '').replace(SECTION, '$1');

/**
 * @typedef {{icon: string, label: string, run: () => void}} FileAction 一个按钮：图标、写在悬停和读屏里的字、点了做什么
 * @typedef {ReturnType<typeof fileOpener>} FileOpener
 */

/**
 * @param {object} by
 * @param {any} by.files 宿主的 `files`：`local`、`open`、`reveal`
 * @param {(path: string) => string|null} by.resolve 写的样子（`~/…`、相对工作目录的）换成绝对路径；不是本机路径的是 `null`
 * @param {(path: string) => Promise<any>|void} by.copy 复制路径并提示
 * @param {(text: string, good?: boolean) => void} by.say 提示
 * @param {(key: string, fields?: Record<string, string>) => string} by.t 页面的字（`files.*`）
 */
export function fileOpener({ files, resolve, copy, say, t }) {
  /** 正在请的：点快了不请两次 @type {Set<string>} */
  const busy = new Set();
  /** @param {'open'|'reveal'} how @param {string[]} paths 一个个试，不在的试下一个 @param {string} missing 都不在的说哪一句 */
  const ask = async (how, paths, missing) => {
    const tries = [...new Set(paths.map((p) => resolve(p)))].filter((p) => p != null);
    const key = `${how} ${tries[0]}`;
    if (busy.has(key)) return;
    busy.add(key);
    try {
      /** @type {any} */
      let got = null;
      let at = paths[0];
      for (const path of tries) {
        at = path;
        got = await Promise.resolve(files?.[how]?.(path)).catch(() => null);
        if (!got?.missing) break;
      }
      if (got?.ok) return;
      if (got?.revealed) say(t('files.revealed'), true);
      else if (got?.missing) say(t(missing, { path: at }));
      // 请不了这台电脑的，复制去掉行号、小节的（悬停看到的那个）
      else await copy(got ? at : tries.at(-1) ?? at);
    } finally {
      busy.delete(key);
    }
  };
  const self = {
    /** 能不能请这台电脑做这些事 */
    local: () => !!files?.local?.(),
    /** 写的样子换成绝对路径（悬停写它）；换不成的照原样 @param {string} path */
    full: (path) => resolve(path) ?? path,
    /** 照默认程序打开；路径后面接着行号、小节的先照原样，没有这个文件再去掉 @param {string} path */
    open: (path) => ask('open', [path, lineless(path)], 'files.missing'),
    /** 在文件管理器里选中 @param {string} path */
    reveal: (path) => ask('reveal', [path, lineless(path)], 'files.missing'),
    /** 用文件管理器打开一个文件夹 @param {string} path */
    folder: (path) => ask('reveal', [path], 'files.folder_missing'),
    /** 复制路径 @param {string} path */
    copy: (path) => copy(resolve(path) ?? path),
    /**
     * 一个文件的几个按钮：打开文件、打开所在文件夹、复制路径（`copy` 为真的才有）；请不了这台电脑的只有复制路径。
     * @param {string} path @param {{copy?: boolean}} [opts] @returns {FileAction[]}
     */
    actions: (path, opts = {}) => [
      ...(self.local() ? [
        { icon: 'external-link', label: t('files.open'), run: () => void self.open(path) },
        { icon: 'folder-open', label: t('files.reveal'), run: () => void self.reveal(path) },
      ] : []),
      ...(opts.copy ? [{ icon: 'copy', label: t('files.copy_path'), run: () => void self.copy(path) }] : []),
    ],
  };
  return self;
}

/**
 * 点了就打开的一截字带的属性：键盘能到、按 Enter 同点一下，悬停写全路径。不给地址：浏览器打不开 `file://`，中键、Ctrl+点会跳到一张空页。
 * 拖选了字的不算点。@param {string} path @param {() => void} run
 */
export const pathAttrs = (path, run) => ({
  role: 'link',
  tabindex: '0',
  title: path,
  onclick: (/** @type {MouseEvent} */ e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!String(globalThis.getSelection?.() ?? '')) run();
  },
  onkeydown: (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  },
});
