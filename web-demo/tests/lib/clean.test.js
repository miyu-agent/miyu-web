// @ts-check
//! 命令的输出给人看之前洗一遍（`src/lib/clean.js`，照终端 `src/jobs/clean.rs` 的用例；2026-12-06 主人：「`!` 运行命令要有一块持续刷新的
//! 输出预览」——跑着时读到的是原样的字节）。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '../../src/lib/clean.js';

test('颜色去掉；一行里回车覆盖的只留最后一段（进度条）；\\r\\n 照换行；换行、制表符留着', () => {
  assert.equal(clean('\x1b[31merror\x1b[0m: x\n'), 'error: x\n', '颜色去掉');
  assert.equal(clean('10%\r50%\r100%\ndone'), '100%\ndone', '进度条只留最后一段');
  assert.equal(clean('a\r\nb\r\n'), 'a\nb\n');
  assert.equal(clean('10%\r'), '10%', '末尾的回车：后面的字还没来，先照终端上看到的留着');
  assert.equal(clean('a\tb'), 'a\tb', '制表符留给 pre 自己排');
  assert.equal(clean('\x1b]0;title\x07ok\x1b]8;;http://x\x1b\\link'), 'oklink', '标题、链接去掉');
  assert.equal(clean('bell\x07 back\x08'), 'bell back', '别的控制字符去掉');
  assert.equal(clean('中文 ✓'), '中文 ✓', '平常的字原样');
});

test('字串型的转义（kitty 的图 APC、sixel 的 DCS）整段去掉；8 位的 CSI 同 7 位的', () => {
  assert.equal(clean('\x1b_Ga=T,f=100;iVBORw0KGgo=\x1b\\ok'), 'ok');
  assert.equal(clean('\x1bPq#0;2;0;0;0~-\x1b\\ok'), 'ok');
  assert.equal(clean('\u009b31mred\u009b0m'), 'red');
});

test('字串没收尾就碰上下一段 ESC：从它起认下一段（终端审计 #064）', () => {
  assert.equal(clean('\x1b]0;title\x1b[31mred\x1b[0m'), 'red');
  assert.equal(clean('\u009d0;title\x1b[31mred'), 'red', '8 位的字串同样');
  assert.equal(clean('\x1b]0;a\x1b]0;b\x1b[1mok'), 'ok', '一串没收尾的字串一段段认');
  // 很长一串没收尾的字串：不递归，不会把栈用完
  assert.equal(clean('\x1b]0;a'.repeat(50000) + '\x1b[1mok'), 'ok');
});

test('半截的转义（读到一半）不留下参数：末尾没收尾的 CSI、字串整段吃掉', () => {
  assert.equal(clean('ok\x1b[3'), 'ok');
  assert.equal(clean('ok\x1b]0;tit'), 'ok');
});
