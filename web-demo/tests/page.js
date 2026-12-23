// @ts-check
//! 测试用的假页面：够 `lib/dom.js` 的 `h`、`icon` 造节点，够照类名找、点、按键、比两棵树一样不一样。不排版、不算样式。
//! 只在 node 里跑，`withPage` 装上、跑完拆掉。

/** @type {(name: string) => string} 属性名在 `dataset` 里的写法 */
const camel = (name) => name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase());

export class FakeNode {
  constructor(type = 1) {
    this.nodeType = type;
    /** @type {FakeNode[]} */
    this.childNodes = [];
    /** @type {any} */
    this.parentNode = null;
  }

  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get parentElement() { return this.parentNode instanceof FakeElement ? this.parentNode : null; }
  get isConnected() {
    /** @type {any} */
    let at = this;
    while (at.parentNode) at = at.parentNode;
    return at === /** @type {any} */ (globalThis.document)?.body;
  }

  remove() {
    if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }

  /** @param {any} node @param {any} ref */
  insertBefore(node, ref) {
    const list = node.nodeType === 11 ? [...node.childNodes] : [node];
    for (const n of list) {
      n.remove();
      const at = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
      this.childNodes.splice(at, 0, n);
      n.parentNode = this;
    }
    return node;
  }

  /** @param {any[]} kids */
  append(...kids) {
    for (const k of kids) this.insertBefore(k instanceof FakeNode ? k : new FakeText(String(k)), null);
  }

  /** @param {any[]} kids */
  replaceChildren(...kids) {
    for (const k of [...this.childNodes]) k.remove();
    this.append(...kids);
  }

  /** @param {any[]} nodes */
  replaceWith(...nodes) {
    const parent = this.parentNode;
    const next = this.nextSibling;
    this.remove();
    for (const n of nodes) parent.insertBefore(n instanceof FakeNode ? n : new FakeText(String(n)), next);
  }

  /** @param {any} other */
  contains(other) {
    for (let at = other; at; at = at.parentNode) if (at === this) return true;
    return false;
  }

  get textContent() { return this.childNodes.map((k) => k.textContent).join(''); }
  set textContent(v) { this.replaceChildren(...(v === '' ? [] : [new FakeText(String(v))])); }

  /** @param {any} other @returns {boolean} */
  isEqualNode(other) {
    return this.nodeType === other.nodeType && this.childNodes.length === other.childNodes.length
      && this.childNodes.every((k, i) => k.isEqualNode(other.childNodes[i]));
  }
}

export class FakeText extends FakeNode {
  /** @param {string} data */
  constructor(data) {
    super(3);
    this.data = data;
  }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  /** @param {any} other */
  isEqualNode(other) { return other.nodeType === 3 && other.data === this.data; }
}

/** 一段简单的选择器（`tag.a.b[x="y"]:not(.c)`）对不对得上 @param {FakeElement} el @param {string} sel */
function matchOne(el, sel) {
  const nots = [...sel.matchAll(/:not\(([^)]*)\)/g)].map((m) => m[1]);
  const bare = sel.replace(/:not\([^)]*\)/g, '');
  const tag = /^[a-z][\w-]*/i.exec(bare)?.[0];
  if (tag && tag.toUpperCase() !== el.tagName) return false;
  for (const m of bare.matchAll(/\.([\w-]+)/g)) if (!el.classList.contains(m[1])) return false;
  for (const m of bare.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) if (!el.hasAttribute(m[1]) || (m[2] != null && el.getAttribute(m[1]) !== m[2])) return false;
  return nots.every((n) => !el.matches(n));
}

export class FakeElement extends FakeNode {
  /** @param {string} tag */
  constructor(tag) {
    super(1);
    this.tagName = tag.toUpperCase();
    /** @type {Map<string, string>} */
    this.attrs = new Map();
    /** @type {Map<string, ((e: any) => void)[]>} */
    this.on = new Map();
    this.inert = false;
    this.scrollTop = 0;
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.scrollHeight = 0;
    this.style = /** @type {any} */ ({ setProperty() {}, removeProperty() {} });
    const el = this;
    this.dataset = /** @type {any} */ (new Proxy({}, {
      get: (_, k) => el.getAttribute(`data-${String(k).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`) ?? undefined,
      set: (_, k, v) => { el.setAttribute(`data-${String(k).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, String(v)); return true; },
      deleteProperty: (_, k) => { el.removeAttribute(`data-${String(k).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`); return true; },
      ownKeys: () => [...el.attrs.keys()].filter((k) => k.startsWith('data-')).map(camel),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }));
    const names = () => (el.attrs.get('class') ?? '').split(' ').filter(Boolean);
    const put = (/** @type {string[]} */ list) => el.attrs.set('class', [...new Set(list)].join(' '));
    this.classList = {
      add: (/** @type {string[]} */ ...c) => put([...names(), ...c]),
      remove: (/** @type {string[]} */ ...c) => put(names().filter((x) => !c.includes(x))),
      contains: (/** @type {string} */ c) => names().includes(c),
      toggle: (/** @type {string} */ c, /** @type {boolean|undefined} */ yes) => { const on = yes ?? !names().includes(c); put(on ? [...names(), c] : names().filter((x) => x !== c)); return on; },
    };
  }

  get children() { return /** @type {FakeElement[]} */ (this.childNodes.filter((k) => k instanceof FakeElement)); }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get className() { return this.attrs.get('class') ?? ''; }
  set className(v) { this.attrs.set('class', v); }
  get hidden() { return this.attrs.has('hidden'); }
  set hidden(v) { if (v) this.attrs.set('hidden', ''); else this.attrs.delete('hidden'); }
  get title() { return this.attrs.get('title') ?? ''; }
  set title(v) { this.attrs.set('title', v); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
  get open() { return this.attrs.has('open'); }
  set open(v) { if (v) this.attrs.set('open', ''); else this.attrs.delete('open'); }
  /** @param {string} k */
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  /** @param {string} k */
  hasAttribute(k) { return this.attrs.has(k); }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  /** @param {string} k */
  removeAttribute(k) { this.attrs.delete(k); }

  /** @param {any} other @returns {boolean} */
  isEqualNode(other) {
    return super.isEqualNode(other) && this.tagName === other.tagName && this.attrs.size === other.attrs.size
      && [...this.attrs].every(([k, v]) => other.attrs.get(k) === v);
  }

  /** 逗号分开的几个、空格隔开的上下级 @param {string} sel @returns {boolean} */
  matches(sel) {
    return sel.split(',').some((one) => {
      const parts = one.trim().split(/\s+(?![^(]*\))/);
      if (!matchOne(this, /** @type {string} */ (parts.pop()))) return false;
      /** @type {any} */
      let at = this.parentNode;
      while (parts.length) {
        const want = /** @type {string} */ (parts.pop());
        while (at && !(at instanceof FakeElement && matchOne(at, want))) at = at.parentNode;
        if (!at) return false;
        at = at.parentNode;
      }
      return true;
    });
  }

  /** @param {string} sel */
  closest(sel) {
    for (let at = /** @type {any} */ (this); at instanceof FakeElement; at = at.parentNode) if (at.matches(sel)) return at;
    return null;
  }

  /** @param {string} sel @returns {FakeElement[]} */
  querySelectorAll(sel) {
    return this.children.flatMap((k) => [...(k.matches(sel) ? [k] : []), ...k.querySelectorAll(sel)]);
  }

  /** @param {string} sel */
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }

  /** @param {string} type @param {(e: any) => void} fn */
  addEventListener(type, fn) { this.on.set(type, [...(this.on.get(type) ?? []), fn]); }
  /** @param {string} type @param {(e: any) => void} fn */
  removeEventListener(type, fn) { this.on.set(type, (this.on.get(type) ?? []).filter((f) => f !== fn)); }

  /** 发一个事件，照样往上冒；交回那个事件（看拦没拦） @param {string} type @param {Record<string, any>} [fields] */
  fire(type, fields = {}) {
    const e = /** @type {any} */ ({
      type, target: this, defaultPrevented: false, stopped: false, button: 0, ctrlKey: false, metaKey: false, shiftKey: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...fields,
    });
    for (let at = /** @type {any} */ (this); at && !e.stopped; at = at.parentNode) {
      e.currentTarget = at;
      for (const fn of at.on?.get(type) ?? []) fn(e);
    }
    return e;
  }

  /** @param {any} e */
  dispatchEvent(e) { return !this.fire(e.type, { detail: e.detail }).defaultPrevented; }
  click() { return this.fire('click'); }
  focus() {}
  scrollIntoView() {}
  getAnimations() { return []; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}

/** 假的 `IntersectionObserver`：`see(el)` 当它滚进来了 */
export class FakeObserver {
  /** @type {FakeObserver[]} 这一回造的全部 */
  static all = [];
  /** @param {(list: any[], me: any) => void} fn */
  constructor(fn) {
    this.fn = fn;
    /** @type {Set<any>} */
    this.watched = new Set();
    FakeObserver.all.push(this);
  }
  /** @param {any} el */
  observe(el) { this.watched.add(el); }
  /** @param {any} el */
  unobserve(el) { this.watched.delete(el); }
  disconnect() { this.watched.clear(); }
  /** 这几个滚进来了 @param {any[]} els */
  static see(...els) {
    for (const o of FakeObserver.all) {
      const list = els.filter((el) => o.watched.has(el)).map((target) => ({ target, isIntersecting: true }));
      if (list.length) o.fn(list, o);
    }
  }
}

/**
 * 装上假的页面跑一段，跑完拆掉。`body` 是放进去就算在页面上的那一块。
 * @template T @param {(page: {body: FakeElement}) => T|Promise<T>} run @param {Record<string, any>} [more] 另外要换的全局
 */
export async function withPage(run, more = {}) {
  const body = new FakeElement('body');
  FakeObserver.all = [];
  const listeners = { addEventListener() {}, removeEventListener() {} };
  /** @type {Record<string, any>} */
  const fakes = {
    Node: Object.assign(FakeNode, { TEXT_NODE: 3, ELEMENT_NODE: 1 }),
    HTMLElement: FakeElement,
    Element: FakeElement,
    document: {
      body, documentElement: new FakeElement('html'), activeElement: null, ...listeners,
      createElement: (/** @type {string} */ tag) => new FakeElement(tag),
      createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeElement(tag),
      createTextNode: (/** @type {string} */ text) => new FakeText(text),
      createDocumentFragment: () => new FakeNode(11),
      querySelectorAll: (/** @type {string} */ sel) => body.querySelectorAll(sel),
    },
    IntersectionObserver: FakeObserver,
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (/** @type {() => void} */ fn) => setTimeout(fn, 0),
    ...more,
  };
  const keep = Object.fromEntries(Object.keys(fakes).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(fakes)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  try {
    return await run({ body });
  } finally {
    for (const [k, d] of Object.entries(keep)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[/** @type {any} */ (k)];
    }
  }
}

/** 等晾着的 `Promise` 都走完 */
export const settle = () => new Promise((r) => setTimeout(r, 0));
