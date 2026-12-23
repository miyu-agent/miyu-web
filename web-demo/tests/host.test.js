// @ts-check
//! 宿主（蓝图 `web/architecture.md`「宿主」「多用户、多终端」）：平台的 API 只在 `src/host/` 里用；浏览器那一份的地址带口令、
//! 下载带名字；这台设备上存的东西按账号分开；连核心只认一条「像 WebSocket」的线，桌面端换一条线就能用。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { urls } from '../src/host/browser.js';
import { ownerStorage } from '../src/kernel/storage.js';
import { Connection, Refusal, LINE_MAX, tooLong, sendTooLong } from '../src/core/connection.js';
import { starting } from '../src/kernel/wait.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 目录下全部 `.js`。 */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
  });
}

/** 平台的 API、写死的桥的地址（「宿主」的「页面自己守的」第 1 条） */
const PLATFORM = [
  /new WebSocket\b/, /\blocation\.hash\b/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bwindow\.open\(/, /\bnavigator\.clipboard\b/,
  /\bdataTransfer\b/, /['"`]\/(ws|upload)\b/, /['"`]\/(file|blob|link-image)\?/,
];

test('平台的 API、桥的地址只在 src/host/ 里用', () => {
  const host = join(ROOT, 'src', 'host');
  const bad = [];
  for (const file of [...files(join(ROOT, 'src')), ...files(join(ROOT, 'packages'))]) {
    if (file.startsWith(host)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      if (/^\s*\*/.test(line)) return;
      for (const re of PLATFORM) if (re.test(code)) bad.push(`${relative(ROOT, file)}:${i + 1} ${re}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('浏览器那一份的地址：带口令，不带会话（核心照账号、照路径给，W-6）；下载的带 download，blob 另带原来的名字', async () => {
  const u = urls('k1');
  const file = new URL(await u.file('/home/a b/x.png'), 'http://x');
  assert.equal(file.pathname, '/file');
  assert.deepEqual(Object.fromEntries(file.searchParams), { k: 'k1', path: '/home/a b/x.png' });
  assert.equal(new URL(await u.file('/x', true), 'http://x').searchParams.get('download'), '1');
  const blob = new URL(await u.blob('sha256:ab', 'application/pdf', { download: true, name: '报告.pdf' }), 'http://x');
  assert.equal(blob.pathname, '/blob');
  assert.deepEqual(Object.fromEntries(blob.searchParams), { k: 'k1', hash: 'sha256:ab', type: 'application/pdf', download: '1', name: '报告.pdf' });
  assert.equal(new URL(await u.blob('sha256:ab', 'image/png'), 'http://x').searchParams.has('name'), false, '不下载的不带名字');
  assert.equal('linkImage' in u, false, '链接卡片的图是 blob，照 /blob 取（核心施工 W-7）');
});

/** 一个假的存法：一张表，`broken` 时读写都抛（隐私窗口、清过数据） */
function fakeStore(broken = false) {
  const table = new Map();
  return {
    table,
    getItem: (k) => { if (broken) throw new Error('no'); return table.get(k) ?? null; },
    setItem: (k, v) => { if (broken) throw new Error('no'); table.set(k, v); },
    removeItem: (k) => { table.delete(k); },
    keys: () => [...table.keys()],
  };
}

test('这台设备上存的（核心 SU-1 起只有主人一份）：键是 miyu.me.<键>；原来按账号分的、更早不分账号的旧键搬过来', () => {
  const store = fakeStore();
  const me = ownerStorage(store);
  me.set('packages', { rail: { disabled: true } });
  assert.equal(store.table.get('miyu.me.packages'), '{"rail":{"disabled":true}}');
  assert.deepEqual(me.get('packages', {}), { rail: { disabled: true } });

  const old = fakeStore();
  old.table.set('miyu.alice.cards', '[1]');
  old.table.set('miyu.admin.cards', '[2]');
  old.table.set('miyu.admin.theme', '"dark"');
  old.table.set('miyu.packages', '{"todo":{"disabled":true}}');
  const moved = ownerStorage(old, { packages: 'miyu.packages' }, ['alice', 'admin']);
  assert.deepEqual(moved.get('cards', null), [1], '先照上次用的那个账号');
  assert.deepEqual(moved.get('theme', null), 'dark', '再照 admin（走桥的）');
  assert.deepEqual(moved.get('packages', {}), { todo: { disabled: true } }, '更早不分账号的旧键');
  assert.equal(old.table.has('miyu.alice.cards'), false);
  assert.equal(old.table.has('miyu.packages'), false);
  // 能列出全部键的：还没读到的键也一次搬完
  const all = fakeStore();
  all.table.set('miyu.alice.later', '5');
  ownerStorage(all, {}, ['alice']);
  assert.equal(all.table.get('miyu.me.later'), '5');
  assert.equal(all.table.has('miyu.alice.later'), false);
});

test('存法读写抛错、存的不是 JSON 的，照没有算，不让页面起不来', () => {
  assert.equal(ownerStorage(fakeStore(true)).get('x', 7), 7);
  ownerStorage(fakeStore(true)).set('x', 1);
  const store = fakeStore();
  store.table.set('miyu.me.x', '{坏的');
  assert.equal(ownerStorage(store).get('x', 7), 7);
});

/** 一条假的线：样子照 WebSocket（`send`、`readyState`、`onopen`、`onmessage`、`onclose`、`onerror`） */
function fakeChannel() {
  const ch = { readyState: 0, sent: /** @type {any[]} */ ([]), onopen: null, onmessage: null, onclose: null, onerror: null,
    send(text) { this.sent.push(JSON.parse(text)); } };
  return ch;
}

test('连核心只认一条像 WebSocket 的线：通了才发，回应对上请求，拒绝是 Refusal，断了等着的都拒掉', async () => {
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const states = [];
  conn.onStatus((s) => states.push(s));
  const up = conn.connect();
  await assert.rejects(conn.request('x'), (e) => e instanceof Refusal && e.reason === 'disconnected');
  ch.readyState = 1;
  ch.onopen();
  await up;
  const got = conn.request('session.list', {});
  const [m] = ch.sent;
  assert.equal(m.method, 'session.list');
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { ok: 1 } }) });
  assert.deepEqual(await got, { ok: 1 });
  const refused = conn.request('session.send', {});
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[1].id, error: { code: -32010, message: '不行', data: { reason: 'turn_running' } } }) });
  await assert.rejects(refused, (e) => e instanceof Refusal && e.reason === 'turn_running');
  const pending = conn.request('slow', {});
  ch.readyState = 3;
  ch.onclose();
  await assert.rejects(pending, (e) => e.reason === 'disconnected');
  assert.deepEqual(states, ['connecting', 'online', 'offline']);
});

test('那一头连核心过了 3 秒还没好（核心 CS-6 的 web.starting、bridge.starting）：状态记成 starting、告诉 onStarting 的，握手照常等；核心回了第一句回到 online，连不上的照旧拒', async () => {
  for (const method of ['web.starting', 'bridge.starting']) {
    const ch = /** @type {any} */ (fakeChannel());
    const conn = new Connection(() => ch);
    const states = [];
    let told = 0;
    conn.onStatus((s) => states.push(s));
    conn.onStarting(() => { told += 1; });
    const pushed = [];
    conn.onPush((m) => pushed.push(m));
    const up = conn.connect();
    ch.readyState = 1;
    ch.onopen();
    await up;
    const hello = conn.request('hello', {});
    ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', method, params: {} }) });
    assert.equal(told, 1);
    assert.equal(conn.state, 'starting');
    assert.deepEqual(pushed, [], '这条通知不当推送交出去');
    ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[0].id, result: { ok: 1 } }) });
    assert.deepEqual(await hello, { ok: 1 });
    assert.deepEqual(states, ['connecting', 'online', 'starting', 'online']);
  }
  // 等了以后还是连不上：照旧拒握手，线关了是离线
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const states = [];
  conn.onStatus((s) => states.push(s));
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  const hello = conn.request('hello', {});
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', method: 'web.starting', params: {} }) });
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', method: 'web.error', params: { message: '起不来' } }) });
  await assert.rejects(hello, (e) => e instanceof Refusal && e.reason === 'core_unreachable' && e.message === '起不来');
  ch.readyState = 3;
  ch.onclose();
  assert.deepEqual(states, ['connecting', 'online', 'starting', 'offline']);
});

test('「正在连接」那一屏：核心还在启动的换成那一句、代理那一行拿掉；没有这一屏的不动', () => {
  const removed = [];
  const line = { textContent: '正在连接…' };
  const classes = new Set();
  const el = {
    classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) },
    querySelector: (sel) => (sel === '.boot-wait-why' ? { remove: () => removed.push(sel) } : null),
    firstElementChild: line,
  };
  const root = /** @type {any} */ ({ querySelector: (sel) => (sel === '.boot-wait' ? el : null) });
  starting(root, '核心还在启动…');
  assert.equal(line.textContent, '核心还在启动…');
  assert.ok(classes.has('is-starting'), '记下了：过 10 秒不再接代理那一行');
  assert.deepEqual(removed, ['.boot-wait-why']);
  starting(/** @type {any} */ ({ querySelector: () => null }), '核心还在启动…');
});

test('断了自己重连：隔一会儿再开一条线，连上了告诉外面（重新握手、补上漏掉的由外面做）；一开始就连不上的不在这里重连', async () => {
  const lines = /** @type {any[]} */ ([]);
  const conn = new Connection(() => { const ch = fakeChannel(); lines.push(ch); return ch; }, [0, 0]);
  const states = [];
  conn.onStatus((s) => states.push(s));
  let reopened = 0;
  conn.onReopen(() => { reopened += 1; });
  const up = conn.connect();
  lines[0].readyState = 1;
  lines[0].onopen();
  await up;
  // 核心重启：桥把线关了
  lines[0].readyState = 3;
  lines[0].onclose();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(lines.length, 2, '又开了一条');
  // 这一次也没连上（核心还没起来）：接着试
  lines[1].onerror();
  lines[1].onclose();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(lines.length, 3, '再试一次');
  lines[2].readyState = 1;
  lines[2].onopen();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(reopened, 1, '连上了告诉外面一次');
  assert.deepEqual(states, ['connecting', 'online', 'offline', 'connecting', 'offline', 'connecting', 'online']);
});

test('重连时口令用不了了（桥重启过）：不再白试，告诉外面一声（对话区顶上挂提示）；口令还对的照常接着试', async () => {
  const lines = /** @type {any[]} */ ([]);
  let key = 'ok';
  const conn = new Connection(() => { const ch = fakeChannel(); lines.push(ch); return ch; }, [0, 0], async () => key);
  let lost = 0;
  conn.onLost(() => { lost += 1; });
  const up = conn.connect();
  lines[0].readyState = 1;
  lines[0].onopen();
  await up;
  lines[0].readyState = 3;
  lines[0].onclose();
  await new Promise((r) => setTimeout(r, 5));
  lines[1].onerror();
  lines[1].onclose();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(lines.length, 3, '口令还对：接着试');
  key = 'bad';
  lines[2].onerror();
  lines[2].onclose();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(lost, 1, '口令用不了了：说一声');
  assert.equal(lines.length, 3, '不再试');
});

/** 照浏览器的样子换掉几个全局（`location`、`history`、`localStorage`、`sessionStorage`……），跑完换回来 @param {Record<string, any>} with_ @param {() => Promise<void>} run */
async function withGlobals(with_, run) {
  const keep = Object.fromEntries(Object.keys(with_).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(with_)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  try {
    await run();
  } finally {
    for (const [k, d] of Object.entries(keep)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}
const fakeStorage = (/** @type {Map<string, string>} */ m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) });
const at = (/** @type {string} */ hash, hostname = '127.0.0.1') => ({ hash, pathname: '/', search: '', protocol: 'http:', host: 'x', hostname, reload: () => {} });
const LATER = '2999-01-01T00:00:00Z';

test('直接连网页软件的那一份（核心 SU-1）：一次性码只交一次；勾了自动登录的令牌存这台浏览器、没勾的只在这个标签页；作废了忘掉；地址带令牌换票据，同一样东西只换一次', async () => {
  const disk = new Map();
  const tab = new Map();
  const calls = [];
  await withGlobals({
    location: at('#setup=abc123'),
    history: { replaceState: (_s, _t, url) => { globalThis.location.hash = String(url).includes('#') ? String(url).slice(String(url).indexOf('#')) : ''; } },
    localStorage: fakeStorage(disk),
    sessionStorage: fakeStorage(tab),
    fetch: async (path, init) => { calls.push([path, init.headers.Authorization, init.body]); return { ok: true, json: async () => ({ url: `/media/t${calls.length}` }) }; },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    assert.equal(location.hash, '', '一次性码从地址栏抹掉');
    assert.deepEqual(host.credential(), { code: 'abc123' });
    assert.equal(host.credential(), null, '码只用一次，没令牌的出「输入访问密码」');
    assert.equal(await host.urls.blob('sha256:ab', 'image/png'), '', '没登录换不到票据');
    host.remember({ token: 'tok', expires: LATER }, true);
    assert.equal(JSON.parse(disk.get('miyu.web.login') ?? '{}').token, 'tok', '勾了自动登录的存这台浏览器');
    assert.deepEqual(host.credential(), { login: 'tok' });
    assert.equal(await host.urls.blob('sha256:ab', 'image/png'), '/media/t1');
    assert.equal(await host.urls.blob('sha256:ab', 'image/png'), '/media/t1', '同一样东西不再换');
    assert.deepEqual([calls[0][0], calls[0][1], JSON.parse(calls[0][2])], ['/media', 'Bearer tok', { blob: 'sha256:ab', type: 'image/png' }]);
    assert.equal(servedHost().credential().login, 'tok', '刷新以后照记着的令牌');
    host.renew({ token: 'tok2', expires: LATER });
    assert.equal(JSON.parse(disk.get('miyu.web.login') ?? '{}').token, 'tok2', '改了访问密码换来的新令牌：存这台浏览器的照旧存');
    assert.deepEqual(host.credential(), { login: 'tok2' });
    assert.equal(tab.has('miyu.web.session'), false);
    host.forget();
    assert.equal(disk.has('miyu.web.login'), false);
    assert.equal(servedHost().credential(), null, '忘掉了的出「输入访问密码」');
    const tabOnly = servedHost();
    tabOnly.remember({ token: 't2', expires: LATER }, false);
    assert.equal(disk.has('miyu.web.login'), false, '没勾的不存这台浏览器');
    assert.equal(JSON.parse(tab.get('miyu.web.session') ?? '{}').token, 't2');
    assert.deepEqual(servedHost().credential(), { login: 't2' }, '同一个标签页刷新照它');
    tabOnly.renew({ token: 't3', expires: LATER });
    assert.equal(disk.has('miyu.web.login'), false, '只放标签页的新令牌照旧只放标签页');
    assert.equal(JSON.parse(tab.get('miyu.web.session') ?? '{}').token, 't3');
    tab.clear();
    assert.equal(servedHost().credential(), null, '关了标签页（新开一个）要再输');
    // 邀请码不认了（核心 SU-1）
    globalThis.location.hash = '#invite=Ab3';
    assert.equal(servedHost().credential(), null);
  });
});

test('原来多账号的表（核心 SU-1 以前）：上次用的那个账号的令牌、头像迁成一份，表删掉；那个账号名交出去给本地存储搬家', async () => {
  const disk = new Map([
    ['miyu.web.accounts', JSON.stringify({ v: 1, current: 'owner1', accounts: [{ account: 'owner1', token: 'o1', expires: LATER, used: '2026-10-27T00:00:00Z' }, { account: 'bob', used: '2026-10-26T00:00:00Z' }] })],
    ['miyu.web.avatars', JSON.stringify({ owner1: { v: 'v1', img: 'data:x' }, bob: { v: 'v2', img: 'data:y' } })],
  ]);
  await withGlobals({ location: at(''), history: { replaceState: () => {} }, localStorage: fakeStorage(disk), sessionStorage: fakeStorage(new Map()) }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    assert.deepEqual(host.credential(), { login: 'o1' });
    assert.equal(host.formerAccount, 'owner1');
    assert.equal(disk.has('miyu.web.accounts'), false);
    assert.equal(disk.has('miyu.web.avatars'), false);
    assert.equal(host.avatar.get(), 'data:x', '那个账号的头像留着');
    assert.equal(servedHost().formerAccount, 'owner1', '本地存储搬完以前一直记着（页面起到一半出错的下次照样搬）');
    host.formerMoved();
    assert.equal(servedHost().formerAccount, null, '搬完了就没有了');
  });
  // 存储整个用不了（隐私窗口、禁了的）：读写都不抛
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
  await withGlobals({ location: at(''), history: { replaceState: () => {} }, localStorage: broken, sessionStorage: broken }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const none = servedHost();
    assert.equal(none.credential(), null);
    none.remember({ token: 't9' }, true);
    assert.deepEqual(none.credential(), { login: 't9' });
  });
});

test('带票过来（#ticket=，miyu web 开的）：记着的令牌先用、作废了再用票；没有的直接用票；票只用一次；原来存在浏览器里的换到了照旧存；片段里的 as 一起抹掉', async () => {
  const disk = new Map([['miyu.web.login', JSON.stringify({ token: 'o1', expires: LATER })]]);
  const tab = new Map();
  await withGlobals({
    location: at('#ticket=' + 'a'.repeat(64) + '&as=owner1&package=im'),
    history: { replaceState: (_s, _t, url) => { globalThis.location.hash = String(url).includes('#') ? String(url).slice(String(url).indexOf('#')) : ''; } },
    localStorage: fakeStorage(disk), sessionStorage: fakeStorage(tab),
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const a = servedHost();
    assert.equal(location.hash, '#package=im', '票、as 抹掉，别的留着');
    assert.deepEqual(a.credential(), { login: 'o1' }, '先用记着的');
    a.forget();
    assert.deepEqual(a.credential(), { ticket: 'a'.repeat(64) }, '作废了再用票');
    a.remember({ token: 'o2', expires: LATER }, false);
    assert.equal(JSON.parse(disk.get('miyu.web.login') ?? '{}').token, 'o2', '原来存在浏览器里的照旧存');
    assert.equal(a.credential().login, 'o2');
    disk.clear();
    globalThis.location.hash = '#ticket=' + 'b'.repeat(64);
    const b = servedHost();
    assert.deepEqual(b.credential(), { ticket: 'b'.repeat(64) });
    assert.equal(b.credential(), null, '票只用一次');
    globalThis.location.hash = '#ticket=' + 'd'.repeat(64);
    const d = servedHost();
    assert.deepEqual(d.credential(), { ticket: 'd'.repeat(64) });
    d.remember({ token: 'b1', expires: LATER }, false);
    assert.equal(JSON.parse(disk.get('miyu.web.login') ?? '{}').token, 'b1', '开在本机地址上的存进浏览器（2026-10-30：miyu web 不逼着设密码，收藏的地址下回直接进）');
    globalThis.location.hash = '#ticket=xyz';
    assert.deepEqual(servedHost().credential(), { login: 'b1' }, '写法不对的票当没有');
  });
  // 从局域网开的：原来没存的只放这个标签页
  const lanDisk = new Map();
  await withGlobals({
    location: at('#ticket=' + 'c'.repeat(64), '192.168.1.5'), history: { replaceState: () => {} },
    localStorage: fakeStorage(lanDisk), sessionStorage: fakeStorage(new Map()),
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const c = servedHost();
    assert.deepEqual(c.credential(), { ticket: 'c'.repeat(64) });
    c.remember({ token: 'c1', expires: LATER }, false);
    assert.equal(lanDisk.has('miyu.web.login'), false, '局域网上原来没存的只放这个标签页');
  });
});

test('本机免密（W-1089）：本机地址上手里没凭据的先 POST /ticket 要票（带 X-Miyu-Local、不带正文），要到了照票握手、令牌存进这台浏览器；一个页面只试一次', async () => {
  const disk = new Map();
  const calls = [];
  const T = 'e'.repeat(64);
  await withGlobals({
    location: at(''), history: { replaceState: () => {} },
    localStorage: fakeStorage(disk), sessionStorage: fakeStorage(new Map()),
    fetch: async (path, init) => { calls.push([path, init]); return { ok: true, json: async () => ({ ticket: T }) }; },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    assert.equal(host.credential(), null, '没凭据');
    assert.equal(await host.localTicket(), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], '/ticket');
    assert.equal(calls[0][1].method, 'POST');
    assert.equal(calls[0][1].headers['X-Miyu-Local'], '1');
    assert.equal(calls[0][1].body, undefined, '不带正文（不是表单）');
    assert.deepEqual(host.credential(), { ticket: T }, '下一次握手交这张票');
    host.remember({ token: 'l1', expires: LATER }, false);
    assert.deepEqual(host.credential(), { login: 'l1' }, '以后照换到的令牌');
    assert.equal(JSON.parse(disk.get('miyu.web.login') ?? '{}').token, 'l1', '本机地址上换到的存进这台浏览器（同 #ticket=）');
    assert.equal(location.hash, '', '地址栏里什么都不留');
    // 令牌作废了：扔掉，同一个页面不再要（只试一次，免得来回），出「输入访问密码」
    host.forget();
    assert.equal(await host.localTicket(), false);
    assert.equal(calls.length, 1, '没再要');
    // 重新载入（新的一个页面）：手里没凭据照样先要一次
    assert.equal(await servedHost().localTicket(), true);
    assert.equal(calls.length, 2);
    // 存着令牌、带着一次性码的不要
    disk.set('miyu.web.login', JSON.stringify({ token: 'l2', expires: LATER }));
    assert.equal(await servedHost().localTicket(), false, '有令牌的先用令牌');
    disk.clear();
    globalThis.location.hash = '#setup=abc123';
    assert.equal(await servedHost().localTicket(), false, '带一次性码的不要');
    assert.equal(calls.length, 2);
  });
});

test('本机免密（W-1089）：令牌作废了在本机地址上也先试一次 /ticket；局域网地址不要票；要不到的（403、503、网络错、回的不是票）退回「输入访问密码」', async () => {
  const disk = new Map([['miyu.web.login', JSON.stringify({ token: 'old', expires: LATER })]]);
  let calls = 0;
  /** @type {() => Promise<any>} */
  let answer = async () => ({ ok: true, json: async () => ({ ticket: 'f'.repeat(64) }) });
  await withGlobals({
    location: at(''), history: { replaceState: () => {} },
    localStorage: fakeStorage(disk), sessionStorage: fakeStorage(new Map()),
    fetch: async () => { calls += 1; return answer(); },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    assert.deepEqual(host.credential(), { login: 'old' });
    assert.equal(await host.localTicket(), false, '有令牌的不要');
    host.forget();
    assert.equal(await host.localTicket(), true, '作废了：先试一次');
    assert.deepEqual(host.credential(), { ticket: 'f'.repeat(64) });
    assert.equal(await host.localTicket(), false, '这张票握手又被拒：不再要，出密码屏');
    assert.equal(calls, 1);
    for (const [why, fails] of /** @type {[string, () => Promise<any>][]} */ ([
      ['403', async () => ({ ok: false, status: 403, json: async () => null })],
      ['503', async () => ({ ok: false, status: 503, json: async () => ({ error: 'core unreachable' }) })],
      ['网络错', async () => { throw new TypeError('Failed to fetch'); }],
      ['回的不是票', async () => ({ ok: true, json: async () => ({ ticket: 'not-hex' }) })],
    ])) {
      answer = fails;
      const one = servedHost();
      assert.equal(await one.localTicket(), false, why);
      assert.equal(one.credential(), null, `${why}：出「输入访问密码」`);
    }
    calls = 0;
    globalThis.location.hostname = '192.168.1.5';
    assert.equal(await servedHost().localTicket(), false);
    assert.equal(calls, 0, '局域网地址上不要票，照旧出密码屏');
  });
});

test('本机地址：127.*、localhost、[::1] 算，局域网地址、名字不算', async () => {
  const { loopbackHost } = await import('../src/host/files.js');
  for (const yes of ['127.0.0.1', '127.1.2.3', 'localhost', 'LOCALHOST', '[::1]', '::1']) assert.equal(loopbackHost(yes), true, yes);
  for (const no of ['192.168.1.5', '0.0.0.0', 'miyu.local', '10.0.0.1', '']) assert.equal(loopbackHost(no), false, no);
});

test('头像（核心 AV-1，只有主人那一张）：版本和记着的一样不取；不一样的取一次、缩成小图记下；握手没带的扔掉；换了叫一声', async () => {
  const disk = new Map();
  let drawn = 0;
  await withGlobals({
    location: at(''), history: { replaceState: () => {} }, localStorage: fakeStorage(disk), sessionStorage: fakeStorage(new Map()),
    createImageBitmap: async () => ({ width: 200, height: 100, close() {} }),
    document: { createElement: () => ({ getContext: () => ({ drawImage: () => { drawn += 1; } }), toDataURL: () => `data:image/webp;base64,T${drawn}` }) },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    let asked = 0;
    const fetch = async () => { asked += 1; return { avatar: 'v2', media_type: 'image/png', data: btoa('png') }; };
    let changed = 0;
    host.avatar.watch(() => { changed += 1; });
    await host.avatar.sync('v2', fetch);
    assert.equal(asked, 1, '没记着的取一次');
    assert.equal(host.avatar.get(), 'data:image/webp;base64,T1');
    assert.equal(host.avatar.version(), 'v2');
    await host.avatar.sync('v2', fetch);
    assert.equal(asked, 1, '版本一样的不取');
    await host.avatar.put('v3', new Blob(['x']));
    assert.equal(host.avatar.version(), 'v3', '自己换了记下新的版本');
    await host.avatar.sync(null, fetch);
    assert.equal(host.avatar.get(), null, '握手没带的扔掉');
    assert.ok(changed >= 3, '换了叫一声');
  });
});

test('一行超过 1 MiB 的请求不发：当场拒 too_large，连接照旧能用（核心一行最长 1 MiB，超了会断掉整条连接）', async () => {
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  await assert.rejects(conn.request('package.call', { data: 'a'.repeat(LINE_MAX) }), (e) => e instanceof Refusal && e.reason === 'too_large');
  assert.equal(ch.sent.length, 0);
  const got = conn.request('session.list', {});
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[0].id, result: { ok: 1 } }) });
  assert.deepEqual(await got, { ok: 1 });
  // 照 UTF-8 算：汉字一个三个字节
  assert.equal(tooLong('汉'.repeat(Math.floor(LINE_MAX / 3))), false);
  assert.equal(tooLong('汉'.repeat(Math.floor(LINE_MAX / 3) + 1)), true);
  assert.equal(tooLong('a'.repeat(LINE_MAX)), false);
  assert.equal(tooLong('a'.repeat(LINE_MAX + 1)), true);
});

test('一行超过上限、核心认不出编号的（核心 YC-5 的 line_too_long，id 是 null）：拒等着的里头最长的那一条，别的照常等；带了编号的照编号拒（W-1138）', async () => {
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  const short = conn.request('session.list', {});
  const long = conn.request('package.call', { data: 'a'.repeat(5000) });
  const said = { code: -32010, message: '消息超过 1 MiB，未接收。较大的内容请用附件发送。', data: { reason: 'line_too_long', limit: 1048576 } };
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: null, error: said }) });
  await assert.rejects(long, (e) => e instanceof Refusal && e.reason === 'line_too_long' && e.message === said.message && e.data.limit === 1048576);
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[0].id, result: { ok: 1 } }) });
  assert.deepEqual(await short, { ok: 1 }, '短的那一条照常等到回应');
  const again = conn.request('session.list', {});
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[2].id, error: said }) });
  await assert.rejects(again, (e) => e instanceof Refusal && e.reason === 'line_too_long');
  // 没有等着的：不出错
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: null, error: said }) });
});

test('请求编号一条一个（核心 YC-7 的 id_reused：同一个编号换了参数再来会被拒）：前缀确认以后重发的也是新编号（W-1138）', async () => {
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  conn.onPrefixAsk = async () => 'keep';
  const sent = conn.request('session.send', { session: 's1', text: '你好' });
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[0].id, error: { code: -32010, message: 'x', data: { reason: 'prefix_changing', files: [] } } }) });
  await new Promise((r) => setTimeout(r, 0));
  assert.notEqual(ch.sent[1].id, ch.sent[0].id, '带 prefix 重发的换了编号');
  ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: ch.sent[1].id, result: {} }) });
  await sent;
  conn.request('session.list', {}).catch(() => {});
  conn.request('session.list', {}).catch(() => {});
  assert.equal(new Set(ch.sent.map((/** @type {any} */ r) => r.id)).size, ch.sent.length, '一条一个编号');
});

test('前缀要变（核心 OV-1 下 prefix_changing）：开轮的那几样问一声，选的带上 prefix 重发同一个请求；取消的拒 prefix_cancelled；别的方法、带了 prefix 的不问', async () => {
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  const asked = [];
  let answer = /** @type {'keep'|'compact'|null} */ ('keep');
  conn.onPrefixAsk = async (data) => { asked.push(data); return answer; };
  const refuse = (/** @type {any} */ req) => ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32010, message: 'x', data: { reason: 'prefix_changing', files: ['home/bob/prompts/a.txt'] } } }) });
  const ok = (/** @type {any} */ req) => ch.onmessage({ data: JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { ok: req.params.prefix } }) });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  // 直接发送：带 prefix: keep 重发同一句
  const sent = conn.request('session.send', { session: 's1', text: '你好' });
  refuse(ch.sent[0]);
  await tick();
  assert.deepEqual(ch.sent[1].params, { session: 's1', text: '你好', prefix: 'keep' });
  ok(ch.sent[1]);
  assert.deepEqual(await sent, { ok: 'keep' });
  assert.deepEqual(asked, [{ reason: 'prefix_changing', files: ['home/bob/prompts/a.txt'] }]);
  // 压缩：带 compact
  answer = 'compact';
  const redo = conn.request('session.redo', { session: 's1' });
  refuse(ch.sent[2]);
  await tick();
  assert.equal(ch.sent[3].params.prefix, 'compact');
  ok(ch.sent[3]);
  assert.deepEqual(await redo, { ok: 'compact' });
  // 取消：不重发
  answer = null;
  const cmd = conn.request('command.run', { session: 's1', text: '/review' });
  refuse(ch.sent[4]);
  await assert.rejects(cmd, (e) => e instanceof Refusal && e.reason === 'prefix_cancelled');
  assert.equal(ch.sent.length, 5);
  // 别的方法照原样拒
  const other = conn.request('session.list', {});
  refuse(ch.sent[5]);
  await assert.rejects(other, (e) => e instanceof Refusal && e.reason === 'prefix_changing');
  assert.equal(asked.length, 3);
});

test('说一句话发不发得出去照整条 session.send 算（施工 YC-11）：输入框放行的，连接一定发得出去；附件、技能一起算', async () => {
  // 正好放得下的最长一句：再多一个字就超
  let lo = 0;
  let hi = LINE_MAX;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (sendTooLong('a'.repeat(mid))) hi = mid - 1;
    else lo = mid;
  }
  assert.equal(sendTooLong('a'.repeat(lo)), false);
  assert.equal(sendTooLong('a'.repeat(lo + 1)), true);
  assert.ok(lo > LINE_MAX - 300, '信封只占一点');
  // 正文刚好不到 1 MiB、加上信封就超的，输入框先拦下
  assert.equal(sendTooLong('a'.repeat(LINE_MAX - 10)), true);
  // 跟着发的也算：同一句带上附件就超
  assert.equal(sendTooLong('a'.repeat(lo), { attachments: [{ blob: 'b'.repeat(64), name: 'x.png' }] }), true);
  // 放行的那一句真发：会话编号、请求编号都是真的样子，连接照样发出去
  const ch = /** @type {any} */ (fakeChannel());
  const conn = new Connection(() => ch);
  const up = conn.connect();
  ch.readyState = 1;
  ch.onopen();
  await up;
  for (let i = 0; i < 12; i++) conn.raw('session.list', {}).catch(() => {});
  conn.raw('session.send', { session: '01a1c2ff-6982-747f-9a04-38bca0005b58', text: 'a'.repeat(lo), prefix: 'compact' }).catch(() => {});
  assert.equal(ch.sent.length, 13);
});

test('找文件在这台电脑上的哪儿（/locate）：查询串带名字、大小、改的时刻；先看的几处一处写一次；没有的、不是数的、空的不写', async () => {
  const { locateQuery, refs, fileTools } = await import('../src/host/files.js');
  const q = locateQuery({ name: '录像 01.mp4', size: 4096.9, modified: 1794378736422, near: ['/home/a/work', '', '/tmp/b'], wait: 10000, exact: true });
  assert.equal(q.toString(), 'name=%E5%BD%95%E5%83%8F+01.mp4&size=4096&modified=1794378736422&wait=10000&near=%2Fhome%2Fa%2Fwork&near=%2Ftmp%2Fb&exact=1');
  assert.equal(locateQuery({ name: 'a.txt', size: null, modified: Number.NaN, wait: -1 }).toString(), 'name=a.txt');
  // 浏览器的文件带上改的时刻（找的时候照它认）
  const [ref] = refs([new File(['abc'], 'a.txt', { type: 'text/plain', lastModified: 1700000000000 })]);
  assert.equal(ref.modified, 1700000000000);
  // 出厂的宿主不能找：桥没有这条路
  const tools = fileTools(/** @type {any} */ ({}));
  assert.equal(tools.local(), false);
  assert.equal(await tools.locate({ name: 'a.txt' }), null);
});

test('问网页软件在听的（GET /listen）：有令牌就带上（别的设备上要它，审计 #078）；没令牌的照样问、不带', async () => {
  const disk = new Map([['miyu.web.login', JSON.stringify({ token: 'tok', expires: LATER })]]);
  const calls = [];
  await withGlobals({
    location: at('', '192.168.1.20'),
    history: { replaceState: () => {} },
    localStorage: fakeStorage(disk),
    sessionStorage: fakeStorage(new Map()),
    fetch: async (path, init) => { calls.push([path, init.method, init.headers.Authorization]); return { ok: true, json: async () => ({ listen: '0.0.0.0', port: 8300, lan: null, lans: [] }) }; },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    assert.equal((await servedHost().listen.get())?.port, 8300);
    disk.clear();
    assert.equal((await servedHost().listen.get())?.port, 8300);
  });
  assert.deepEqual(calls, [['/listen', 'GET', 'Bearer tok'], ['/listen', 'GET', undefined]]);
});

test('网页界面自己的版本（miyu-agent/miyu#108）：问正在跑的网页软件（GET /listen 的 version），不查核心的软件包列表；问不到、没这一项的交 null', async () => {
  /** @type {any} */
  let reply = { ok: true, json: async () => ({ listen: '127.0.0.1', port: 8300, lan: null, lans: [], version: '2026.12.2' }) };
  /** @type {any[]} */
  const asked = [];
  await withGlobals({
    location: at(''), history: { replaceState: () => {} }, localStorage: fakeStorage(new Map()), sessionStorage: fakeStorage(new Map()),
    fetch: async (/** @type {string} */ path, /** @type {any} */ init) => { asked.push([path, init.method]); return reply; },
  }, async () => {
    const { servedHost } = await import('../src/host/served.js');
    const host = servedHost();
    assert.equal(await host.version(), '2026.12.2');
    assert.deepEqual(asked, [['/listen', 'GET']]);
    reply = { ok: true, json: async () => ({ listen: '127.0.0.1', port: 8300, lan: null, lans: [] }) };
    assert.equal(await host.version(), null, '旧网页软件没有这一项');
    reply = { ok: false, json: async () => ({}) };
    assert.equal(await host.version(), null, '被拒的');
  });
});

/** 两份宿主各起一个，问什么都交给 `reply(路径, 查询)`；页面开在 `hostname` 上 @param {string} hostname @param {(path: string, q: URLSearchParams, init: any) => any} reply @param {(files: any, kind: string) => Promise<void>} run */
async function bothHosts(hostname, reply, run) {
  const { servedHost } = await import('../src/host/served.js');
  const { browserHost } = await import('../src/host/browser.js');
  const fetch = async (/** @type {string} */ url, /** @type {any} */ init) => {
    const [path, q] = url.split('?');
    const got = await reply(path, new URLSearchParams(q), init);
    return { ok: true, status: 200, json: async () => got };
  };
  const common = { history: { replaceState: () => {} }, fetch };
  await withGlobals({ ...common, location: at('', hostname), localStorage: fakeStorage(new Map([['miyu.web.login', JSON.stringify({ token: 'tok', expires: LATER })]])), sessionStorage: fakeStorage(new Map()) },
    async () => run(/** @type {any} */ (servedHost()).files, 'served'));
  await withGlobals({ ...common, location: at('', hostname), localStorage: fakeStorage(new Map()), sessionStorage: fakeStorage(new Map([['miyu.web.bridge-key', 'abc']])) },
    async () => run(/** @type {any} */ (browserHost()).files, 'browser'));
}

test('打开文件（/open）、选中它（/reveal）：两份宿主交回一样的几种；页面不在这台电脑上的一次都不请', async () => {
  /** @type {any} */
  let answer = null;
  /** @type {any[]} */
  let asked = [];
  await bothHosts('127.0.0.1', (path, q, init) => { asked.push([path, q.get('path'), q.get('k') ?? init.headers.Authorization]); return answer; }, async (files, kind) => {
    asked = [];
    assert.equal(files.local(), true, kind);
    for (const [got, want] of [[{ ok: true }, { ok: true }], [{ revealed: true }, { revealed: true }], [{ missing: true }, { missing: true }], [{ unavailable: true }, null], [{}, null]]) {
      answer = got;
      assert.deepEqual(await files.open('/w/a b.md'), want, `${kind} ${JSON.stringify(got)}`);
    }
    answer = { ok: true };
    assert.deepEqual(await files.reveal('/w/a.md'), { ok: true });
    const key = kind === 'served' ? 'Bearer tok' : 'abc';
    assert.deepEqual([asked[0], asked.at(-1)], [['/open', '/w/a b.md', key], ['/reveal', '/w/a.md', key]]);
  });
  asked = [];
  await bothHosts('192.168.1.20', (...a) => { asked.push(a); return { ok: true }; }, async (files, kind) => {
    assert.equal(files.local(), false, kind);
    assert.equal(await files.open('/w/a.md'), null);
    assert.deepEqual(await files.kinds(['/w/a.md']), [null]);
  });
  assert.deepEqual(asked, []);
});

test('问在不在（/exists）：一次最多 64 个、查询串不超过桥读得下的，照先后对上；问不到的、回得不对的是 null', async () => {
  /** @type {string[][]} */
  let batches = [];
  let bad = false;
  const reply = (/** @type {string} */ path, /** @type {URLSearchParams} */ q) => {
    assert.equal(path, '/exists');
    const paths = q.getAll('path');
    batches.push(paths);
    assert.ok(paths.length <= 64 && q.toString().length <= 32 * 1024, `${paths.length} 个，查询串 ${q.toString().length}`);
    if (bad) return { kinds: ['file'] };
    return { kinds: paths.map((p) => (p.endsWith('/') ? 'dir' : p.includes('gone') ? null : 'file')) };
  };
  await bothHosts('localhost', reply, async (files, kind) => {
    batches = [];
    bad = false;
    const many = Array.from({ length: 150 }, (_, i) => (i === 70 ? '/w/gone' : i === 149 ? '/w/dir/' : `/w/${i}.md`));
    const got = await files.kinds(many);
    assert.deepEqual(batches.map((b) => b.length), [64, 64, 22], kind);
    assert.deepEqual([got.length, got[0], got[70], got[149]], [150, 'file', null, 'dir']);
    // 长的路径照查询串多长分，不照个数
    batches = [];
    const long = Array.from({ length: 64 }, (_, i) => `/w/${'文'.repeat(200)}${i}${i % 5 === 0 ? '/' : i % 7 === 0 ? 'gone' : '.md'}`);
    assert.deepEqual(await files.kinds(long), long.map((p) => (p.endsWith('/') ? 'dir' : p.endsWith('gone') ? null : 'file')));
    assert.deepEqual(batches.map((b) => b.length), [18, 18, 18, 10]);
    assert.deepEqual(batches.flat(), long);
    // 一条就放不下的当不在，不影响同一批的；放得下的长路径照问
    batches = [];
    assert.deepEqual(await files.kinds(['/w/b', `/w/${'文'.repeat(4000)}`, '/w/a', `/w/${'文'.repeat(1300)}`]), ['file', null, 'file', 'file']);
    assert.deepEqual(batches.map((b) => b.length), [3]);
    assert.deepEqual(await files.kinds([]), []);
    bad = true;
    assert.deepEqual(await files.kinds(['/w/a', '/w/b']), [null, null]);
  });
});
