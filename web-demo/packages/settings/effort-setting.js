// @ts-check
//! 包的「选思考强度」设置项（核心 PC-5，`config.schema` 里 `type: "effort"`、带 `model`；蓝图 `web.md`「设置页」第 13 条子条目）：
//! 画成下拉，档位跟着同一个包里那个选模型的项现在的值走。档位的来源同对话里换模型菜单那个思考强度控件（`lib/efforts.js`），池没有档位；
//! 档位名照原样写、照目录给的先后，同模型那一页的「思考程度」一行（`model-effort.js`）。纯的。

import { effortLevels } from '../../src/lib/efforts.js';

/** 档位名照核心规整（`miyu_models::effort::normalize`）：`none`、`disabled` 读成 `off`。 @param {string} name */
const norm = (name) => (name === 'none' || name === 'disabled' ? 'off' : name);

/**
 * 指着的那个选模型的项现在选的模型：配置里的最终值；没有的照它在清单里的 `default`；都没有是 `null`。
 * @param {string|undefined} key 那一项的完整键（effort 项的 `model`）
 * @param {{items?: {key: string, default?: any}[]}|null} schema `config.schema` 的回应
 * @param {{items?: Record<string, {value?: any}>}|null} got `config.get` 的回应
 * @returns {string|null}
 */
export function followedModel(key, schema, got) {
  if (typeof key !== 'string' || !key) return null;
  const value = got?.items?.[key]?.value;
  if (typeof value === 'string' && value) return value;
  const fallback = schema?.items?.find((i) => i.key === key)?.default;
  return typeof fallback === 'string' && fallback ? fallback : null;
}

/**
 * 下拉的几项：第一项空值（跟随模型自己的设置，选了从配置里删掉），后面是那个模型的档位（照原样、照目录的先后，规整、重复的只留一个）；
 * 存着、但不在档位里的值照原样多列一项，不丢。
 * @param {string|null} ref 指着的那一项现在选的模型（`followedModel`）
 * @param {any} list `model.list` 的回应；还没读到的是 `null`
 * @param {any} value 这一项存着的值
 * @param {string} unsetName 空值那一项的名字
 * @returns {{value: string|null, name: string}[]}
 */
export function effortOptions(ref, list, value, unsetName) {
  /** @type {{value: string|null, name: string}[]} */
  const options = [{ value: null, name: unsetName }];
  for (const raw of effortLevels(list, ref)) {
    const level = typeof raw === 'string' ? norm(raw) : '';
    if (level && !options.some((o) => o.value === level)) options.push({ value: level, name: level });
  }
  if (typeof value === 'string' && value && !options.some((o) => o.value === value)) options.push({ value, name: value });
  return options;
}

/**
 * 空值那一项叫什么：这一项清单里自己写了 `default` 的（核心 PC-5 允许），删掉以后用的是那个默认、不是跟随模型，写「默认（off）」；
 * 没写的写「跟随模型的设置」（2026-12-17 直播线实测：直播包写的 `default = "off"`）。
 * @param {{default?: any}} item @param {(path: string, fields?: any) => string} text 设置包的字
 */
export function unsetName(item, text) {
  const own = item?.default;
  return typeof own === 'string' && own ? text('effort_default', { value: own }) : text('effort_unset');
}
