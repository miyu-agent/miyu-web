// @ts-check
//! 写成 Markdown 链接的本机路径（蓝图 `web.md`「她的回答：Markdown」第 2～4 条；2026-12-23 用户反馈：引用的文件打不开）：`[使用说明](docs/guide.md)`
//! 原来方括号原样露着。照别的链接画、只写标题、点了打开；别的协议、网络位置、不像路径的照原文；不拿去问链接卡片。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRes } from './support.js';
import { withPage, settle, FakeElement, FakeObserver } from './page.js';
import { parse } from '../src/markdown/parse.js';
import { renderMarkdown } from '../src/markdown/render.js';
import { richHooks } from '../src/ui/rich.js';
import { PathLinks } from '../src/ui/path-links.js';
import { useConnection } from '../src/ui/linkcards.js';
import { useOpener } from '../src/core/host.js';
import { fileOpener } from '../src/lib/open-file.js';
import { localPath } from '../src/model/paths.js';
import { t } from '../src/util/res.js';

loadRes();

const WHERE = { session: 's1', home: '/home/me', cwd: '/w', platform: 'linux' };
const WIN = { session: 's1', home: 'C:\\Users\\me', cwd: 'C:\\w', platform: 'windows' };

/** 一条回答画好的样子；记下请这台电脑做过什么、说过什么 @param {{where?: any, there?: string[], local?: boolean}} [o] */
function page({ where = WHERE, there = [], local = true } = {}) {
  const log = /** @type {string[]} */ ([]);
  const asked = /** @type {string[][]} */ ([]);
  const files = { local: () => local, kinds: async (/** @type {string[]} */ p) => { asked.push(p); return p.map(() => null); },
    open: async (/** @type {string} */ p) => { if (!local) return null; log.push(`open ${p}`); return there.includes(p) ? { ok: true } : { missing: true }; } };
  useOpener(fileOpener({ files, resolve: (p) => localPath(p, where), copy: (p) => { log.push(`copy ${p}`); }, say: (s) => { log.push(s); }, t }));
  const hooks = richHooks(where, () => {}, { paths: new PathLinks(files) });
  /** @param {string} text @param {any} [o] */
  const draw = (text, { streaming = false, into = null } = {}) => {
    const el = into ?? new FakeElement('div');
    renderMarkdown(el, text, { streaming, hooks: hooks('1:0', true) });
    return el;
  };
  return { log, asked, draw };
}
/** 一段话解析成的节点；本机路径照原样当绝对的 @param {string} text @returns {any[]} */
const inline = (text) => /** @type {any} */ (parse(text, { local: (p) => p })[0]).kids;
/** 本机路径的链接：写的字、悬停 @param {any} el */
const links = (el) => el.querySelectorAll('a.path-link').map((/** @type {any} */ a) => [a.textContent, a.title]);

test('[字](本机路径)：相对的、~/ 的、绝对的都是链接，只写标题，悬停写全路径，不带地址；点了照默认程序打开', () => withPage(async () => {
  const { log, draw } = page({ there: ['/w/docs/guide.md', '/home/me/a.html', '/home/me/x.toml'] });
  const el = draw('见 [使用说明](docs/guide.md)、[报告](/home/me/a.html) 和 [**配置**](~/x.toml)，[`src/a.rs`](./src/a.rs)。');
  assert.equal(el.textContent, '见 使用说明、报告 和 配置，src/a.rs。');
  assert.deepEqual(links(el), [['使用说明', '/w/docs/guide.md'], ['报告', '/home/me/a.html'], ['配置', '/home/me/x.toml'], ['src/a.rs', '/w/src/a.rs']]);
  for (const a of el.querySelectorAll('a.path-link')) {
    assert.deepEqual([a.getAttribute('href'), a.getAttribute('role'), a.getAttribute('tabindex')], [null, 'link', '0']);
    a.click();
    await settle();
  }
  assert.deepEqual(log, ['open /w/docs/guide.md', 'open /home/me/a.html', 'open /home/me/x.toml', 'open /w/src/a.rs', '找不到这个文件：/w/src/a.rs']);
}));

test('带空格的 <> 括起来或写 %20；转义解开再用；带标题的照旧悬停看全路径；引用式、独占一行的「标题（地址）」也认', () => withPage(() => {
  const { draw } = page();
  assert.deepEqual(links(draw('[甲](<my docs/a b.md>) [乙](my%20docs/%E8%AF%B4%E6%98%8E.md) [丙](docs/a.md "标题") [丁](docs/a_(1).md) [戊](docs/100%.md)')),
    [['甲', '/w/my docs/a b.md'], ['乙', '/w/my docs/说明.md'], ['丙', '/w/docs/a.md'], ['丁', '/w/docs/a_(1).md'], ['戊', '/w/docs/100%.md']]);
  const refs = draw('看 [说明][doc]、[doc][] 和 [DOC]。\n\n[doc]: <my docs/a b.md> "标题"');
  assert.equal(refs.textContent, '看 说明、doc 和 DOC。');
  assert.deepEqual(links(refs).map((/** @type {any} */ x) => x[1]), Array(3).fill('/w/my docs/a b.md'));
  assert.deepEqual(links(draw('- 使用说明（docs/guide.md）\n- 报告 (~/out/a.html)')), [['使用说明（docs/guide.md）', '/w/docs/guide.md'], ['报告 (~/out/a.html)', '/home/me/out/a.html']]);
}));

test('没括起来又带空格的照原文；没有别处用到的 `[名字]: 路径` 不从正文里拿走', () => {
  assert.deepEqual(inline('[甲](my docs/a b.md)'), ['[甲](my docs/a b.md)']);
  assert.deepEqual(parse('[INFO]: /var/log/app.log', { local: (p) => p }), [{ type: 'para', kids: ['[INFO]: /var/log/app.log'] }]);
  assert.deepEqual(parse('[c]\n\n```\n[c]: a/b.md\n```', { local: (p) => p })[0], { type: 'para', kids: ['[c]'] }, '代码里的不算');
});

test('末尾的行号、小节：悬停不写，打开时去掉；文件名里真带 # 的先照原样', () => withPage(async () => {
  const { log, draw } = page({ there: ['/w/src/a.rs', '/w/README.md', '/w/notes#1.md'] });
  const el = draw('[甲](src/a.rs:12) [乙](src/a.rs#L12-L20) [丙](README.md#安装) [丁](notes#1.md) [戊](a.rs:3:4)');
  assert.deepEqual(links(el).map((/** @type {any} */ x) => x[1]), ['/w/src/a.rs', '/w/src/a.rs', '/w/README.md', '/w/notes#1.md', '/w/a.rs']);
  for (const a of el.querySelectorAll('a.path-link').slice(0, 4)) { a.click(); await settle(); }
  assert.deepEqual(log, ['open /w/src/a.rs', 'open /w/src/a.rs#L12-L20', 'open /w/src/a.rs', 'open /w/README.md#安装', 'open /w/README.md', 'open /w/notes#1.md']);
}));

test('别的协议、网络位置、页内锚点照原文：大小写混写、前后夹空白和控制字符、转义过的也一样', () => withPage(() => {
  for (const { draw } of [page(), page({ where: WIN })]) {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)//a.js', '<  javascript:alert(1)//a.js >', '<\u0001javascript:alert(1)//a.js>', '<java\tscript:alert(1)//a.js>', '<java script:alert(1)//a.js>',
      '\u200bjavascript:alert(1)//a.js', 'javascript%3Aalert(1)//a.js', '%01javascript:alert(1)//a.js', 'data:text/html,a/b.html', 'DATA:text/html;base64,a/b', 'vbscript:msgbox/a.b', 'mailto:me@a.com', 'mailto:me@a.com:12',
      'ftp://a.com/b.txt', 'ssh://host/x', 'vscode:/a/b.rs', 'file:/etc/x.conf', 'C:evil.md', '//host/x.md', '/%2Fhost/x.md', '\\\\server\\x.md', '%5C%5Cserver%5Cx.md', '\\\\?\\C:\\x.md', '/\\host/x.md', 'a/b%00.md',
      '#小节', '#a/b.md', '?q=a/b', 'www.example.com/a']) {
      const text = `见 [x](${bad}) 。`;
      const el = draw(text);
      assert.equal(el.querySelectorAll('a').length, 0, JSON.stringify(bad));
      // 反斜杠转义照旧：原文的 `\\\\` 写成一个
      assert.equal(el.textContent, text.replaceAll('\\\\', '\\'), JSON.stringify(bad));
    }
    for (const def of ['javascript:alert(1)//a.js', '//host/x.md', '\\\\server\\x.md', 'data:text/html,a/b.html']) assert.equal(draw(`[x]\n\n[x]: ${def}`).querySelectorAll('a').length, 0, def);
    for (const line of ['标题（javascript:a/b.js）', '标题（//host/a/x.md）']) assert.equal(draw(line).querySelectorAll('a').length, 0, line);
  }
}));

test('盘符开头的：核心在 Windows 上的是路径，别的系统上是协议、照原文', () => withPage(async () => {
  const text = '[甲](C:\\w\\a.md) [乙](<C:/my docs/a.md:3>) [丙](src/a.rs)';
  const win = page({ where: WIN, there: ['C:\\w\\a.md'] });
  const el = win.draw(text);
  assert.deepEqual(links(el), [['甲', 'C:\\w\\a.md'], ['乙', 'C:\\my docs\\a.md'], ['丙', 'C:\\w\\src\\a.rs']]);
  el.querySelector('a.path-link').click();
  await settle();
  assert.deepEqual(win.log, ['open C:\\w\\a.md']);
  const linux = page().draw(text);
  assert.equal(linux.textContent, '[甲](C:\\w\\a.md) [乙](<C:/my docs/a.md:3>) 丙');
  assert.equal(page().draw('[**甲**][a]\n\n[a]: C:/a.md').textContent, '[甲][a][a]: C:/a.md');
  assert.equal(page().draw('标题（C:/w/a.md）').textContent, '标题（C:/w/a.md）');
}));

test('字和地址一模一样的（去掉反引号）、只有 . 和 .. 的也算路径；端口号、占位的 ...、下标后面的不算', () => withPage(() => {
  const { draw } = page();
  assert.deepEqual(links(draw('[LICENSE](LICENSE) [`Makefile`](Makefile) [src](src) [我的 目录](<我的 目录>) [my dir](my%20dir) [目录](../) [这里](.) [上级](..) [再上](../..) [也是](./)')),
    [['LICENSE', '/w/LICENSE'], ['Makefile', '/w/Makefile'], ['src', '/w/src'], ['我的 目录', '/w/我的 目录'], ['my dir', '/w/my dir'], ['目录', '/'], ['这里', '/w'], ['上级', '/'], ['再上', '/'], ['也是', '/w']]);
  const text = '[a](b) [许可](LICENSE) [license](LICENSE) arr[0](x) f[x](x) f[0](.) [...](...) [localhost:3000](localhost:3000) [#a](#a) [javascript:a](javascript:a) [//h](//h)';
  const el = draw(text);
  assert.deepEqual([el.querySelectorAll('a').length, el.textContent], [0, text]);
}));

test('不误伤：不像路径的、下标后面接括号的照原文；前面别的方括号不吃进链接的字里', () => {
  for (const same of ['arr[0](x)', '[a](b)', 'handlers[type](event.data) 之后', 'f(x)[0](a.b)', '[ ](docs/a.md', '[](docs/a.md)']) assert.deepEqual(inline(same), [same]);
  // 「见」这样的汉字紧挨着的照旧是链接；挨着的两个链接都认
  assert.deepEqual(inline('见[甲](a.md)[乙](b.md)').map((n) => (typeof n === 'string' ? n : /** @type {any} */ (n).path)), ['见', 'a.md', 'b.md']);
  for (const [url, key, to] of [['docs/a.md', 'path', 'docs/a.md'], ['https://a.com/x', 'href', 'https://a.com/x']]) {
    const [text, node] = /** @type {any[]} */ (inline(`arr[0] 见 [说明](${url})`));
    assert.deepEqual([text, node.kids, node[key]], ['arr[0] 见 ', ['说明'], to]);
  }
  assert.deepEqual(/** @type {any} */ (inline('[取 a[0] 的值](docs/a.md)')[0]).kids, ['取 a[0] 的值']);
  // 套着图的：图照旧画出来
  assert.equal(inline('[![图](out/a.png)](docs/a.md)').filter((n) => typeof n !== 'string' && n.type === 'image').length, 1);
});

test('不误伤：独占一行的「标题（…）」只认带目录、带后缀的，「速度（km/h）」「后端（Node.js）」「清空（/clear）」照原文', () => {
  for (const same of ['速度（km/h）', '读写 (I/O)', '后端（Node.js）', '前端 (React.js/Vue.js)', '清空（/clear）', '用户接口（/api/users）', '改了 src/a.rs（src/b.rs）', '先看文档。再看（docs/a.md）', '见 (docs/a.md) 和', '框架（React/Next.js）', '读取 load(src/a.rs)']) assert.deepEqual(inline(same), [same]);
});

test('她在写的时候：半截的照原文，收齐了才成链接，之后不再变；一次都不问在不在', () => withPage(async () => {
  const { asked, draw } = page();
  const el = new FakeElement('div');
  for (const url of ['docs/guide.md', 'https://a.com/guide']) {
    const text = `见 [使用说明](${url}) 这一份`;
    const seen = [];
    for (let i = 1; i <= text.length; i += 1) {
      draw(text.slice(0, i), { streaming: true, into: el });
      seen.push(el.querySelectorAll('a').filter((/** @type {any} */ a) => a.textContent === '使用说明').length);
      if (!seen.at(-1) && url.startsWith('docs')) assert.equal(el.textContent, text.slice(0, i));
    }
    const at = text.indexOf(')');
    assert.deepEqual(seen, [...text].map((_, i) => (i >= at ? 1 : 0)), '本机的和网上的同一刻变成链接');
    FakeObserver.see(el);
  }
  // 「标题（地址）」独占一行：这一行还没写完的不算，后面再来字不会从链接变回去
  const line = '- 使用说明（docs/guide.md）\n- 报告（docs/a.md），先看它';
  for (let i = 1; i <= line.length; i += 1) {
    draw(line.slice(0, i), { streaming: true, into: el });
    assert.deepEqual(links(el), i > line.indexOf('\n') ? [['使用说明（docs/guide.md）', '/w/docs/guide.md']] : [], line.slice(0, i));
  }
  assert.equal(links(draw(line.slice(0, line.indexOf('\n')))).length, 1, '写完了就是');
  await settle();
  assert.deepEqual(asked, []);
  const whole = draw('见 [使用说明](docs/guide.md) 这一份');
  FakeObserver.see(whole);
  await settle();
  assert.deepEqual(asked, [], '链接不问在不在，点了才知道');
}));

test('链接卡片、段尾的小标签、图片：本机路径不拿去请 link.preview', () => withPage(async () => {
  const sent = /** @type {any[]} */ ([]);
  useConnection(/** @type {any} */ ({ request: async (/** @type {string} */ m, /** @type {any} */ p) => { sent.push([m, p.url]); return { card: null, why: 'no_preview' }; } }));
  const { draw } = page();
  const el = draw('[使用说明](docs/guide.md)\n\n看这一份 [报告](/home/me/a.html)\n\n| 来源 |\n| --- |\n| [配置](~/x.toml) |\n\n标题（docs/b.md）\n\n![本机的网页](out/x.html)\n\n看图 ![说明](out/x.md)\n\n看这个网页 [网页](https://preview.example/x)');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(links(el).length, 6);
  assert.deepEqual([...new Set(sent.map((x) => x[1]))].filter((u) => !/^https:\/\/preview\.example\//.test(u)), []);
  assert.equal(el.querySelectorAll('.link-chip').length, 1, '段尾的小标签只有网上那一个');
  assert.ok(sent.length, '网上的照旧问，这条测试才说明得了问题');
  useConnection(/** @type {any} */ (null));
}));

test('页面开在别的设备上：点了复制路径', () => withPage(async () => {
  const { log, draw } = page({ local: false });
  draw('[使用说明](docs/guide.md#安装)').querySelector('a').click();
  await settle();
  assert.deepEqual(log, ['copy /w/docs/guide.md']);
}));

test('没接这台电脑的地方（知识库的文档：路径不是照会话的工作目录写的）照原文；预览的文档照它自己的目录找', () => withPage(async () => {
  page();
  const el = new FakeElement('div');
  renderMarkdown(/** @type {any} */ (el), '[另一篇](b.md)');
  assert.deepEqual([el.textContent, el.querySelectorAll('a').length], ['[另一篇](b.md)', 0]);
  const doc = new FakeElement('div');
  renderMarkdown(/** @type {any} */ (doc), '[另一篇](../b.md)', { hooks: richHooks(/** @type {any} */ ({ ...WHERE, base: '/w/docs/zh' }), () => {})('artifact') });
  assert.deepEqual(links(doc), [['另一篇', '/w/docs/b.md']]);
}));
