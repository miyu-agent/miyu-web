// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timelineStyle, STYLE_KEYS } from '../src/model/timeline-style.js';

const base = { style: 'line', fold: true, expand: { thought: false, command: false, edit: false }, thinking_rows: 10, command_rows: 8 };
/** @param {Record<string, any>} values */
const got = (values) => ({ items: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])) });

test('时间线样式三选一（2026-12-15 主人）：没读到配置照出厂的单行；单行一律做完收起', () => {
  const s = timelineStyle(base, null);
  assert.equal(s.style, 'line');
  assert.equal(s.line, true);
  assert.equal(s.limit, false);
  assert.equal(timelineStyle(base, got({ 'web.timeline_preview.fold': false })).fold, true, '单行不看 fold');
});

test('每步都显示、限制显示区域：照配置的展开、折叠、预览行数；写错的照出厂', () => {
  const steps = timelineStyle(base, got({
    'web.timeline_style': 'steps', 'web.timeline_steps.expand_thought': true, 'web.timeline_preview.fold': false,
    'web.timeline_preview.thought_rows': 4, 'web.timeline_preview.command_rows': 'x',
  }));
  assert.deepEqual([steps.line, steps.limit, steps.fold, steps.expand.thought, steps.thinking_rows, steps.command_rows], [false, false, false, true, 4, 8]);
  const limited = timelineStyle(base, got({ 'web.timeline_style': 'limited' }));
  assert.deepEqual([limited.line, limited.limit, limited.fold], [false, true, true]);
  assert.equal(timelineStyle(base, got({ 'web.timeline_style': 'zigzag' })).style, 'line', '不认得的样式照出厂');
});

test('预览行数可以是 0（不预览），负数照出厂', () => {
  const zero = timelineStyle(base, got({ 'web.timeline_preview.thought_rows': 0, 'web.timeline_preview.command_rows': -1 }));
  assert.deepEqual([zero.thinking_rows, zero.command_rows], [0, 8]);
});

test('要读的键都写在网页软件包清单里（设置页照清单画，清单里没有的改不了）', () => {
  const toml = readFileSync(new URL('../../webui/package.toml', import.meta.url), 'utf8');
  for (const key of STYLE_KEYS) {
    const [, ...rest] = key.split('.');
    const table = rest.length === 1 ? `[settings.${rest[0]}]` : `[settings.${rest[0]}.${rest[1]}]`;
    assert.ok(toml.includes(table), `${key} 没写进清单`);
  }
  assert.match(toml, /shown_when = \{ timeline_style = "steps" \}/);
  assert.match(toml, /shown_when = \{ timeline_style = \["steps", "limited"\] \}/);
});
