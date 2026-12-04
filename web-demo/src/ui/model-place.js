// @ts-check
//! 手机上模型挪进框里（2026-12-04 主人：手机上框里附件和麦克风中间空着一大块，把模型放那里；只搬模型，框下面那一行留着权限和用量）：
//! 窄屏（`max-width: 836px`，同别处手机的分界）时把框下面那一行的模型按钮挪到框里附件后面，名字太长的截掉；宽了挪回去。按钮、菜单都是同一个，
//! 只换它挂在哪；挪上去时框下面那一行权限后面的「 · 」不要（`styles/composer.css` 照 `is-model-up`）。

/** 手机的分界：同 `styles/*.css` 的 `@media (max-width: 836px)` */
export const NARROW = '(max-width: 836px)';

/**
 * 照屏幕宽窄放模型按钮，宽窄变了跟着挪。
 * @param {{model: HTMLElement, left: HTMLElement, bar: HTMLElement}} parts `model` 模型按钮、`left` 框下面那一行左边那一截、`bar` 框里那一排
 */
export function placeModel(parts) {
  if (typeof matchMedia !== 'function') return;
  const narrow = matchMedia(NARROW);
  const place = () => {
    const up = narrow.matches;
    const slot = /** @type {HTMLElement|null} */ (parts.bar.querySelector('.composer-left'));
    if (up && slot) slot.append(parts.model);
    else parts.left.append(parts.model);
    parts.left.classList.toggle('is-model-up', up && !!slot);
  };
  narrow.addEventListener('change', place);
  place();
}
