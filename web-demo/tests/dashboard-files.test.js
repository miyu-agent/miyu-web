// @ts-check
//! 文件修改能定位到文件（`packages/dashboard/`，蓝图 `web.md`「仪表盘」第 4、5 条；2026-12-23 主人）：卡片、放大看左边的一行悬停时行尾浮出
//! 「打开文件」「打开所在文件夹」，平时不占位置，行里别的一像素不挪；放大看右边、展示文件那一页的头一行；时间线里点开的差异，头上的路径能点。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRes } from './support.js';
import { withPage, settle, FakeElement } from './page.js';
import { fileChanges } from '../packages/dashboard/model.js';
import { Dashboard } from '../packages/dashboard/view.js';
import { fileOpener } from '../src/lib/open-file.js';
import { localPath } from '../src/model/paths.js';
import { useOpener } from '../src/core/host.js';
import { t } from '../src/util/res.js';
import { details } from '../src/model/words.js';

loadRes();

/** 假的这台电脑：什么都在；记下请过什么、复制了什么 @param {boolean} [local] */
function desk(local = true) {
  const asked = /** @type {string[]} */ ([]);
  const ask = (/** @type {string} */ how) => async (/** @type {string} */ path) => { asked.push(`${how} ${path}`); return { ok: true }; };
  const files = fileOpener({ files: { local: () => local, open: ask('open'), reveal: ask('reveal') }, resolve: (p) => localPath(p, { home: '/home/me', cwd: '/w' }),
    copy: (p) => { asked.push(`copy ${p}`); }, say: () => {}, t });
  return { files, asked };
}

const FILES = [
  { path: 'src/a.rs', full: '/w/src/a.rs', added: 12, removed: 3, calls: ['c1'], created: false, trashed: false },
  { path: '/w/new.md', added: 1, removed: 0, calls: ['c2'], created: true, trashed: false },
  { path: '/w/old.txt', added: 0, removed: 0, calls: [], created: false, trashed: true },
];

/** 一个右侧边栏，文件修改那张卡挂着 @param {any} files */
function dashboard(files) {
  const body = new FakeElement('div');
  /** @type {any} */
  let shown = null;
  const dash = new Dashboard((k) => k, { tick_ms: 1000, preview_lines: 10 }, /** @type {any} */ ({
    files, where: () => ({ workdir: '/w', home: '/home/me' }), detail: async () => null, layout: { get: () => 'tree', set() {} },
    present: (/** @type {any} */ spec) => { shown = spec; }, leave() {}, enter() {}, step: () => null,
  }));
  const card = /** @type {any} */ ({ el: new FakeElement('section'), title() {}, link() {}, show() {}, head() {}, size() {}, gap: () => new FakeElement('span'), maxRows: () => Infinity,
    body: (/** @type {any[]} */ ...kids) => body.replaceChildren(...kids.flat(Infinity).filter(Boolean)) });
  dash.attach('files', card);
  dash.update({ tree: [], files: FILES, current: null, shown: [], panel: 0 });
  return { dash, body, big: () => shown };
}
const names = (/** @type {any} */ el) => el.querySelectorAll('button').map((/** @type {any} */ b) => [b.querySelector('.icon').getAttribute('data-icon'), b.title]);

test('卡片里的一行：点行进差异页；点图标打开、选中那个文件，不进差异页；按钮不套在按钮里；删掉的没有', () => withPage(async () => {
  const { files, asked } = desk();
  const { dash, body } = dashboard(files);
  const went = /** @type {string[]} */ ([]);
  dash.openBig = (/** @type {any} */ of, /** @type {any} */ pick) => { went.push(`${of} ${pick}`); };
  const [a, , gone] = body.querySelectorAll('.dash-file');
  assert.deepEqual([a.tagName, a.getAttribute('role'), a.getAttribute('tabindex')], ['DIV', 'button', '0']);
  assert.deepEqual(names(a), [['external-link', '打开文件'], ['folder-open', '打开所在文件夹']]);
  assert.deepEqual(names(gone), []);
  const [open, reveal] = a.querySelectorAll('button');
  open.click();
  reveal.click();
  reveal.fire('keydown', { key: 'Enter' });
  await settle();
  assert.deepEqual(asked, ['open /w/src/a.rs', 'reveal /w/src/a.rs'], '照核心给的真实位置');
  assert.deepEqual(went, []);
  a.click();
  a.fire('keydown', { key: 'Enter' });
  a.fire('keydown', { key: ' ' });
  assert.deepEqual(went, Array(3).fill('files src/a.rs'));
}));

test('放大看：左边一行同卡片，右边头一行最右有打开、所在文件夹、复制路径；换一个照新的；删掉的一样都没有', () => withPage(async () => {
  const { files, asked } = desk();
  const { dash, big } = dashboard(files);
  dash.openBig('files', 'src/a.rs');
  const page = big().body;
  const head = () => page.querySelector('.dash-big-head');
  assert.deepEqual(names(page.querySelector('.dash-big-list .dash-file')), [['external-link', '打开文件'], ['folder-open', '打开所在文件夹']]);
  assert.deepEqual(names(head()), [['external-link', '打开文件'], ['folder-open', '打开所在文件夹'], ['copy', '复制路径']]);
  assert.equal(head().children.at(-1).querySelectorAll('button').length, 3, '在最右边');
  page.querySelectorAll('.dash-big-list .dash-file')[1].click();
  for (const b of head().querySelectorAll('button')) b.click();
  await settle();
  assert.deepEqual(asked, ['open /w/new.md', 'reveal /w/new.md', 'copy /w/new.md']);
  dash.openBig('files', '/w/old.txt');
  assert.deepEqual(names(head()), []);
}));

test('页面不在这台电脑上：行里没有图标，头一行只留复制路径', () => withPage(async () => {
  const { dash, body, big } = dashboard(desk(false).files);
  assert.deepEqual(names(body), []);
  dash.openBig('files', 'src/a.rs');
  assert.deepEqual(names(big().body.querySelector('.dash-big-head')), [['copy', '复制路径']]);
  await settle();
}));

const css = readFileSync(new URL('../packages/dashboard/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2].trim()]);

test('图标不占位置：一行里原来的几样和没有图标的一行一样排，图标接在最后；绝对定位、浮在行尾', () => withPage(() => {
  const kids = (/** @type {any} */ row) => row.children.map((/** @type {any} */ k) => k.className);
  const [a] = dashboard(desk().files).body.querySelectorAll('.dash-file');
  const [plain] = dashboard(desk(false).files).body.querySelectorAll('.dash-file');
  assert.deepEqual(kids(plain), ['dash-kind', 'dash-file-name', 'dash-file-dir', 'dash-gap', 'dash-lines']);
  assert.deepEqual(kids(a), [...kids(plain), 'dash-file-acts'], '不套一层，不改原来几样的先后');
  const acts = rules.find(([sel]) => sel === '.dash-file-acts')?.[1] ?? '';
  assert.match(acts, /position:\s*absolute/, '不进这一行的排版：平时名字、目录、计数照旧，窄栏里不被挤断');
  assert.doesNotMatch(css, /\.dash-file-end/);
}));

test('图标底下垫的和这一行现在的底色一样、不透明，左边一小段渐隐：盖着的字不透出来', () => {
  const of = (/** @type {string} */ sel) => rules.find(([s]) => s === sel)?.[1] ?? '';
  assert.match(of('.dash-file-acts'), /background:[^;]*var\(--row-tint, transparent\)[^;]*,\s*var\(--surface-1\)/, '这一行的底色叠在卡片的实底上');
  assert.match(of('.dash-file-acts::before'), /background:\s*inherit;[^]*mask:\s*linear-gradient\(to right, transparent/);
  // 真浏览器里看出来的：渐隐那一截画在上面时，盖掉键盘停在第一个图标上那一圈的左边
  assert.match(of('.dash-file-acts'), /isolation:\s*isolate/);
  assert.match(of('.dash-file-acts::before'), /z-index:\s*-1/);
  // 行自己的底色和垫的用同一个变量：悬停的、选中的两种都是
  for (const sel of ['.dash-row:hover', '.dash-big-list .dash-row.is-picked']) assert.match(of(sel), /--row-tint:\s*color-mix\([^;]*;\s*background:\s*var\(--row-tint\)/, sel);
});

test('悬停、键盘停在上面时一像素不挪：露、藏只换看不看得见，不改大小位置', () => {
  const acts = rules.find(([sel]) => sel === '.dash-file-acts');
  assert.match(acts?.[1] ?? '', /opacity:\s*0;.*pointer-events:\s*none/, '藏着的点不到，点的是这一行');
  // 真浏览器里试出来的：图标用 visibility 藏，从行上按 Tab 过去的那一刻行先丢了键盘、图标跟着藏回去，浏览器就把键盘退回整页
  assert.doesNotMatch(acts?.[1] ?? '', /visibility|display:\s*none/, '藏着的键盘也走得到');
  const live = rules.filter(([sel]) => /\.dash-file(?![\w-])[^,{]*:(hover|focus|has)|\.dash-file-act(?![\w-])[^,{]*:(hover|focus)/.test(sel));
  assert.ok(live.length >= 2, '找得到悬停、键盘的规矩');
  // 也是真浏览器里试出来的：计数用透明度藏会自成一层、盖在图标上面，点图标点到的是它
  const lines = live.filter(([sel]) => sel.endsWith('.dash-lines'));
  assert.equal(lines.length, 2);
  for (const [sel, body] of lines) assert.match(body, /^visibility:\s*hidden;$/, sel);
  assert.ok(live.some(([sel]) => /:has\(:focus-visible\).*\.dash-file-acts/.test(sel)), '键盘停在图标上时照样露着');
  for (const [sel, body] of live) {
    assert.doesNotMatch(body, /(^|[\s;])(width|min-width|max-width|height|margin[\w-]*|padding[\w-]*|display|flex[\w-]*|order|position|left|right|inset|gap|font[\w-]*|border|transform)\s*:/, `${sel} 改了位置、大小`);
  }
});

test('文件修改的真实位置照核心给的（写的是相对路径、会话后来换了工作区也找得到）；和写的一样的不另记', () => {
  const step = (/** @type {string} */ path, /** @type {any[]} */ files) => ({ kind: 'tool', state: 'ok', call: 'c', args: { file_path: path }, diff: { added: 1, removed: 0 }, files });
  const got = fileChanges([step('src/a.rs', [{ path: '/w/src/a.rs', action: 'changed' }]), step('/w/b.rs', [{ path: '/w/b.rs', action: 'changed' }]), step('~/c.rs', [])]);
  assert.deepEqual(got.map((f) => [f.path, f.full]), [['src/a.rs', '/w/src/a.rs'], ['/w/b.rs', undefined], ['~/c.rs', undefined]]);
});

test('展示文件那一页的头一行：打开文件、打开所在文件夹排在复制、下载前面；页面不在这台电脑上的没有', () => withPage(async () => {
  const { Artifacts } = await import('../src/ui/artifacts.js');
  const show = { id: 'b1.0', kind: 'tool', name: 'show', call: 'c1', state: 'ok', turn: 1, shown: { path: '/w/r.md', name: 'r.md', media_type: 'text/markdown', size: 3, modified: '2026-12-23T00:00:00Z' } };
  for (const local of [true, false]) {
    const { files, asked } = desk(local);
    useOpener(files);
    const work = new Artifacts(/** @type {any} */ (new FakeElement('div')), () => {}, () => {}, /** @type {any} */ ({ storage: { get: (/** @type {string} */ _k, /** @type {any} */ d) => d, set() {} }, shownState: async () => 'file_gone' }));
    work.update([show], { session: 's1', home: null, cwd: '/w' });
    work.reveal('/w/r.md');
    await settle();
    const buttons = /** @type {any} */ (work.el).querySelectorAll('.artifact-actions .artifact-file-action');
    const icons = buttons.map((/** @type {any} */ b) => b.querySelector('.icon').getAttribute('data-icon'));
    assert.deepEqual(icons, local ? ['external-link', 'folder-open', 'copy', 'download'] : ['copy', 'download']);
    if (!local) continue;
    buttons[0].click();
    buttons[1].click();
    await settle();
    assert.deepEqual(asked, ['open /w/r.md', 'reveal /w/r.md']);
  }
  useOpener(/** @type {any} */ (null));
}, { innerWidth: 1600, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) }));

test('差异卡片交出能打开的那个文件：照核心给的真实位置，没给的照写的；改知识库的文档没有', () => {
  const step = (/** @type {string} */ name, /** @type {any} */ parsed, /** @type {any[]} */ files) => ({ kind: 'tool', name, status: 'ok', output: '', parsed, args: JSON.stringify(parsed), files });
  const card = (/** @type {any} */ s) => /** @type {any} */ (details(s)[0]);
  assert.equal(card(step('edit', { file_path: 'src/a.rs', edits: [{ old_string: 'a', new_string: 'b' }] }, [{ path: '/w/src/a.rs', action: 'changed' }])).file, '/w/src/a.rs');
  assert.equal(card(step('write', { file_path: '~/b.md', content: 'x' }, [])).file, '~/b.md');
  assert.equal(card(step('kb_edit', { kb: 'notes', path: 'fruit.md', old: 'a', new: 'b' }, [])).file, undefined);
});

test('时间线里点开的差异：头上的路径能点，悬停写全路径，点了不收起这一步；进了回收站的、没写路径的只是字', () => withPage(async () => {
  const { diffHead } = await import('../src/ui/steps.js');
  const { files, asked } = desk();
  useOpener(files);
  const head = /** @type {any} */ (diffHead({ op: '修改', created: false, path: 'src/a.rs', file: '/w/src/a.rs' }, true));
  const ref = head.querySelector('.diff-path .path-ref');
  assert.deepEqual([ref.textContent, ref.title, ref.getAttribute('role')], ['src/a.rs', '/w/src/a.rs', 'link']);
  assert.ok(ref.click().stopped);
  await settle();
  assert.deepEqual(asked, ['open /w/src/a.rs']);
  // 知识库的文档（没有 `file`）：不是工作区里的文件
  for (const [path, file, there] of /** @type {[string, string|undefined, boolean][]} */ ([['src/a.rs', '/w/src/a.rs', false], ['', '', true], ['fruit.md', undefined, true]])) {
    const plain = /** @type {any} */ (diffHead({ op: '修改', created: false, path, file }, there));
    assert.deepEqual([plain.querySelectorAll('.path-ref').length, plain.querySelector('.diff-path').textContent], [0, path]);
  }
  useOpener(/** @type {any} */ (null));
}));
