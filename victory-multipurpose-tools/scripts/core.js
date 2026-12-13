/* Shared plumbing for every tool and every extension. */
export const MODULE_ID = 'victory-multipurpose-tools'; /* module id */

export const i18n = (prefix) => (k, data) => data ? game.i18n.format(`${prefix}.${k}`, data) : game.i18n.localize(`${prefix}.${k}`); /* data: format, else localize */

export const L = i18n('VMT');

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const on = (root, evt, sel, fn) => root.addEventListener(evt, (ev) => { const t = ev.target.closest(sel); if (t && root.contains(t)) fn(t, ev); }); /* in: match inside root, out: callback */

export const btn = (act, inner, extra = '') => `<button type="button" data-act="${act}" ${extra}>${inner}</button>`;

export const opt = (pairs, cur) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join(''); /* in: pairs, out: option html */

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* One snapped canvas click, right click cancels. */
export const pick = (hint) => new Promise((done) => {
  ui.notifications.info(L(hint));

  const stop = () => { canvas.stage.off('mousedown', down); document.removeEventListener('keydown', key, true); };

  const down = (ev) => {
    const which = ev.data?.originalEvent?.button ?? ev.button ?? 0;
    if (which === 2) { stop(); return done(null); } /* in: right click, out: cancel */
    if (which !== 0) return; /* other buttons ignored, keep listening */

    const p = (ev.data ?? ev).getLocalPosition(canvas.stage), g = canvas.grid.size;

    stop(); done({ x: Math.floor(p.x / g) * g, y: Math.floor(p.y / g) * g });
  };

  const key = (ev) => { if (ev.key === 'Escape') { stop(); done(null); } }; /* in: Escape, out: cancel */

  canvas.stage.on('mousedown', down); document.addEventListener('keydown', key, true);
});

const { ApplicationV2, DialogV2 } = foundry.applications.api; /* Foundry window classes */

export const confirm = (title, body) => DialogV2.confirm({ window: { title }, content: `<p>${body}</p>`, rejectClose: false });

/* Base window: html() in, [data-act] to act(). */
export class VmtApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ['vmt'], window: { resizable: true, minimizable: true } };

  async _renderHTML() { return this.html(); }

  _replaceHTML(html, content) {
    const keep = [...content.querySelectorAll('[data-keep]')].map((el) => [el.dataset.keep, el.scrollTop]);

    content.innerHTML = html;
    for (const [k, top] of keep) { const el = content.querySelector(`[data-keep="${k}"]`); if (el) el.scrollTop = top; } /* in: saved offsets, out: restored */
  }

  _onFirstRender() { this.bind(this.element); } /* frame persists, content swaps */

  bind(root) { on(root, 'click', '[data-act]', (el) => this.act(el.dataset.act, el.dataset, el)); }

  html() { return ''; }

  act() {}

  val(name) { return this.element.querySelector(`[name="${name}"]`)?.value ?? ''; }

  form() { const o = {}; for (const el of this.element.querySelectorAll('[name]')) o[el.name] = el.type === 'checkbox' ? el.checked : el.value; return o; } /* in: named fields, out: name map */
}

/* World setting per tool, registered on first touch. */
export function store(moduleId, key, def) {
  const reg = () => { if (!game.settings.settings.has(`${moduleId}.${key}`)) game.settings.register(moduleId, key, { scope: 'world', config: false, type: Object, default: def }); }; /* in: unregistered, out: registered */

  const get = () => { reg(); return foundry.utils.deepClone(game.settings.get(moduleId, key)); };

  const set = (v) => { reg(); return game.settings.set(moduleId, key, v); };

  return { get, set, update: async (fn) => { const v = get(); fn(v); await set(v); return v; } };
}

/* Socket relay, emit reaches every client, sender included. */
const handlers = new Map(); /* name to handler */

export const dispatch = ({ name, data } = {}) => handlers.get(name)?.(data);

export const socket = { on: (name, fn) => handlers.set(name, fn), emit: (name, data) => { game.socket.emit(`module.${MODULE_ID}`, { name, data }); dispatch({ name, data }); } };
