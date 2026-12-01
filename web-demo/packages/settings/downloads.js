// @ts-check
//! 下载队列（蓝图 `web.md`「设置页」第 12a 条「下载队列」；2026-12-01 主人：点了一个「安装」以后别的「安装」全灰了，要有个地方看正在下载的）：
//! 「下载软件」页点的装、升级、卸载都排进这里，一个一个办（同一时刻只办一件，核心一件件装也稳），排着的可以取消。办的那一件照核心推来的
//! `package.progress` 记进度，办完记成功还是没成、没成的原因。这一份是设置包自己的（不挂在设置框上）：关了设置框照样在办，右上角的下载按钮、
//! 弹窗（`downloads-view.js`）和「下载软件」页都照它画。不碰页面，好测。

/**
 * @typedef {'install'|'upgrade'|'remove'} Kind
 * @typedef {{id: string, kind: Kind, name: string, call: () => Promise<any>, settle?: (got: any) => Promise<void>|void,
 *   done?: (got: any) => void, problem: (err: any) => string}} Job 一件事：`call` 发请求，`settle` 办完以后、记成功以前等的（重读列表），
 *   `done` 记了成功以后（提示一句），`problem` 把拒的话换成给人看的一句
 * @typedef {{id: string, kind: Kind, name: string, ok: boolean, why: string|null}} Finished
 * @typedef {{package: string, done: number, total: number}} Progress
 */

export class Downloads {
  constructor() {
    /** 在办的那一件 @type {(Job & {progress: Progress|null})|null} */
    this.running = null;
    /** 排着的，照先后 @type {Job[]} */
    this.queue = [];
    /** 这次打开页面以后办完的，新的在前 @type {Finished[]} */
    this.finished = [];
    /** 办完的里头还没人看过的有几件（弹窗开过一次清零；右上角的按钮照它留着） */
    this.unseen = 0;
    /** 没成的原因，照编号（卡片、详情下面写） @type {Record<string, string>} */
    this.problems = {};
    /** 刚装好的那一个（鼠标还停在按钮上，移开过一次才悬停变「卸载」） @type {string|null} */
    this.just = null;
    /** 变了就叫：`what` 是 `progress`（只是进度换了数）或 `change` @type {Set<(what: 'progress'|'change') => void>} */
    this.listeners = new Set();
  }

  /** @param {(what: 'progress'|'change') => void} fn @returns {() => void} 不听了 */
  listen(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** @param {'progress'|'change'} what */
  emit(what) {
    for (const fn of [...this.listeners]) fn(what);
  }

  /** 这个编号在办还是排着；都不是的 `null` @param {string} id @returns {'running'|'queued'|null} */
  status(id) {
    if (this.running?.id === id) return 'running';
    return this.queue.some((j) => j.id === id) ? 'queued' : null;
  }

  /** 有没有在办、排着的 */
  get active() {
    return !!this.running || this.queue.length > 0;
  }

  /** 右上角的按钮写几：在办的加排着的 */
  get count() {
    return (this.running ? 1 : 0) + this.queue.length;
  }

  /** 排进来；同一个编号已经在办、排着的不再排。交回排上了没有 @param {Job} job */
  add(job) {
    if (this.status(job.id)) return false;
    delete this.problems[job.id];
    this.queue.push(job);
    this.emit('change');
    this.next();
    return true;
  }

  /** 取消排着的（在办的停不了：核心不认中途停） @param {string} id */
  cancel(id) {
    const before = this.queue.length;
    this.queue = this.queue.filter((j) => j.id !== id);
    if (this.queue.length !== before) this.emit('change');
  }

  /** 弹窗开过了：办完的都算看过 */
  seen() {
    if (!this.unseen) return;
    this.unseen = 0;
    this.emit('change');
  }

  /** 清掉办完的（弹窗里「清除已完成」） */
  clear() {
    this.finished = [];
    this.unseen = 0;
    this.emit('change');
  }

  /** 核心推来的：在办的那一件的下载进度（先下依赖的，`package` 是依赖的编号） @param {string} method @param {any} params */
  push(method, params) {
    if (method !== 'package.progress' || !this.running) return false;
    this.running.progress = { package: String(params?.package ?? ''), done: Number(params?.done ?? 0), total: Number(params?.total ?? 0) };
    this.emit('progress');
    return true;
  }

  /** 没在办的话办排在最前面的那一件；办完接着办下一件 */
  async next() {
    if (this.running || !this.queue.length) return;
    const job = /** @type {Job} */ (this.queue.shift());
    this.running = { ...job, progress: null };
    this.emit('change');
    /** @type {Finished} */
    let end;
    let got = null;
    try {
      got = await job.call();
      await job.settle?.(got);
      end = { id: job.id, kind: job.kind, name: job.name, ok: true, why: null };
      if (job.kind !== 'remove') this.just = job.id;
    } catch (err) {
      end = { id: job.id, kind: job.kind, name: job.name, ok: false, why: job.problem(err) };
      this.problems[job.id] = end.why ?? '';
    }
    this.running = null;
    this.finished.unshift(end);
    this.unseen += 1;
    if (end.ok) job.done?.(got);
    this.emit('change');
    this.next();
  }
}
