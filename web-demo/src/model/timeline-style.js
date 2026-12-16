// @ts-check
//! 时间线的样式（蓝图 `web.md`「时间线」的「样式」，2026-12-15 主人定）：网页软件包清单 `webui/package.toml` 的 `web.timeline_style`
//! 三选一——单行显示（`line`，默认）、每步都显示（`steps`）、限制显示区域（`limited`）；`steps` 露「默认展开」那一节（展开思考、命令、
//! 编辑），`steps`、`limited` 露「预览」那一节（做完收起、思考预览行数、命令预览行数，行数 0 为不预览）。终端不分样式，照旧画（2026-12-16 主人）。
//! 这里只算：核心配置里写了的盖过 `timeline.json` 的出厂值，交回时间线要用的那几格（`ui/app.js` 读、改了重读，盖到 `res.timeline` 上）。

/** 要读的键（`config.get`）；改了哪一个都重读（`config.changed`）。 */
export const STYLE_KEYS = [
  'web.timeline_style',
  'web.timeline_steps.expand_thought',
  'web.timeline_steps.expand_command',
  'web.timeline_steps.expand_edit',
  'web.timeline_preview.fold',
  'web.timeline_preview.thought_rows',
  'web.timeline_preview.command_rows',
];

const STYLES = ['line', 'steps', 'limited'];

/**
 * 出厂值（`timeline.json`）加核心配置（`config.get` 的回应，读不到的是 `null`）算出时间线用的几格。
 * 单行：进行中只画一行、做完一律收起，点开的步不带预览（`noPreview`，不看默认展开）。限制显示区域：进行中那一段限高、里面的步点不开。
 * 写错的（类型不对、样式不认得、行数是负数）照出厂的。
 * @param {{style?: string, fold: boolean, expand: {thought: boolean, command: boolean, edit: boolean}, thinking_rows: number, command_rows: number}} base
 * @param {any} got
 * @returns {{style: string, line: boolean, limit: boolean, fold: boolean, expand: {thought: boolean, command: boolean, edit: boolean}, thinking_rows: number, command_rows: number}}
 */
export function timelineStyle(base, got) {
  const items = got?.items ?? {};
  /** @param {string} key @param {'boolean'|'number'} type @param {any} fallback */
  const read = (key, type, fallback) => {
    const v = items[key]?.value;
    return typeof v === type && (type !== 'number' || (Number.isInteger(v) && v >= 0)) ? v : fallback;
  };
  const asked = items['web.timeline_style']?.value;
  const style = STYLES.includes(asked) ? asked : STYLES.includes(base.style ?? '') ? /** @type {string} */ (base.style) : 'line';
  const line = style === 'line';
  return {
    style,
    line,
    limit: style === 'limited',
    // 单行的一段做完一律收成摘要那一行
    fold: line ? true : read('web.timeline_preview.fold', 'boolean', base.fold),
    expand: {
      thought: read('web.timeline_steps.expand_thought', 'boolean', base.expand.thought),
      command: read('web.timeline_steps.expand_command', 'boolean', base.expand.command),
      edit: read('web.timeline_steps.expand_edit', 'boolean', base.expand.edit),
    },
    thinking_rows: read('web.timeline_preview.thought_rows', 'number', base.thinking_rows),
    command_rows: read('web.timeline_preview.command_rows', 'number', base.command_rows),
  };
}
