// @ts-check
//! 框里的模型按钮（蓝图 `web.md`「输入框」的「模型按钮」，2026-12-07 主人：「空间这么大，完全可以放在输入框里面……模型有 logo，有模型名，
//! 设置了 effort 的话有 effort」）：框里下面一排左边、`+` 后面，桌面、手机同一个。供应商图标（同换模型的菜单那一行，`logoEl`）、
//! 模型名、设了思考强度的暗字写那一档（默认的不写）、一个小的向下箭头；放不下时只截模型名，图标、档位、箭头不缩。
//! 点了开换模型的菜单（`ModelMenu`，贴着这个按钮往上开）。原来在框下面那一行（手机上再挪进框里，`model-place.js`，已拿掉）。

import { h, icon, replace } from './dom.js';
import { t } from '../util/res.js';
import { logoEl } from '../lib/logo.js';

/**
 * @typedef {{model?: string|null, effort?: string|null, full?: string|null, logo?: {logo: any, brand: string, pkg: string|null}|null}} Shown
 *   画什么：模型的显示名（没有模型的 `null`）、思考强度那一档的写法（默认的 `null`）、悬停写的完整 `供应商/模型`、供应商图标（`modelLogo`）
 */

export class ModelButton {
  /** @param {() => void} onclick */
  constructor(onclick) {
    /** 第一次照模型画以前不露（页面刚起来还不知道用哪个） */
    this.el = h('button.composer-model', { type: 'button', hidden: true, title: t('model_menu.tip'), 'aria-haspopup': 'menu', onclick });
    /** 上一次画的（没变不重画：每画一次对话区都来一次） */
    this.sig = '';
  }

  /** 照模型画；没变的不动。 @param {Shown} shown */
  draw(shown) {
    const { model = null, effort = null, full = null, logo = null } = shown;
    const sig = JSON.stringify([model, effort, full, logo?.brand ?? null, logo?.pkg ?? null, logo?.logo?.svg ?? null]);
    if (sig === this.sig && !this.el.hidden) return;
    this.sig = sig;
    this.el.title = full ?? t('model_menu.tip');
    // 还没有模型（引导里跳过了、配了供应商还没设默认模型）：照样画，暗字「选择模型」，点了开同一个菜单（2026-12-01 主人）
    replace(this.el, model
      ? [logo ? logoEl(logo.logo, logo.brand, logo.pkg) : null, h('span.composer-model-name', model), effort ? h('span.composer-model-effort', effort) : null]
      : h('span.composer-model-none', t('model_menu.choose')), icon('chevron-down'));
    this.el.hidden = false;
  }
}
