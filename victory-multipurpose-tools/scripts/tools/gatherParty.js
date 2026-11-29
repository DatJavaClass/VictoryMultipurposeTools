/* Gather Party: characters around one square, players pulled. */
import { L } from '../core.js';

/* One snapped canvas click; right click cancels. */
const pick = (hint) => new Promise((done) => {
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

const LOG = 'VMT Gather |'; /* console prefix */
const RINGS = 50; /* ring search cap */

const size = (n) => Math.max(1, Math.ceil(n ?? 1)); /* grid units to cells */

const tokenOf = (scene, actor) => scene.tokens.find((t) => t.actorId === actor.id); /* first token of actor */

const cells = (x, y, w, h) => { const out = []; for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push(`${x + i},${y + j}`); return out; }; /* in: footprint, out: keys */

const fresh = (doc, pos) => { const d = doc.toObject(); delete d._id; return { ...d, ...pos }; }; /* new id, new spot */

/* First token of actor on another scene. */
const elsewhere = (scene, actor) => { for (const s of game.scenes) { const t = s !== scene && tokenOf(s, actor); if (t) return t; } return null; }; /* in: scenes, out: token */

/* Ring walk outward, claims first free cell. */
function spot(held, cx, cy, w, h, rect, g) {
  const inside = (x, y) => x * g >= rect.x && y * g >= rect.y && (x + w) * g <= rect.right && (y + h) * g <= rect.bottom; /* footprint within scene */

  for (let r = 1; r <= RINGS; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) { /* in: ring r cells, out: first free */
    const x = cx + dx, y = cy + dy, keys = cells(x, y, w, h);
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !inside(x, y) || keys.some((k) => held.has(k))) continue; /* in: inner, outside, or held, out: next */
    keys.forEach((k) => held.add(k));
    return { x: x * g, y: y * g };
  }
  return null;
}

/* Pick a square, place or move, pull players. */
async function gather() {
  if (!canvas.scene) return ui.notifications.warn(L('GatherParty.NoScene')); /* in: no scene, out: warn */

  const at = await pick('GatherParty.ClickMap');
  if (!at) return ui.notifications.info(L('GatherParty.Cancelled')); /* in: cancelled, out: info */

  const scene = canvas.scene, g = canvas.grid.size, rect = canvas.dimensions.sceneRect, cx = at.x / g, cy = at.y / g;
  const players = game.users.filter((u) => !u.isGM), actors = [...new Set(players.map((u) => u.character).filter(Boolean))];
  const plan = actors.map((a) => { const here = tokenOf(scene, a); return { a, here, from: here ? null : elsewhere(scene, a) }; });
  const moving = new Set(plan.map((p) => p.here?.id).filter(Boolean)), held = new Set([`${cx},${cy}`]), add = [], move = [], drop = new Map();

  for (const t of scene.tokens) if (!moving.has(t.id)) cells(Math.floor(t.x / g), Math.floor(t.y / g), size(t.width), size(t.height)).forEach((k) => held.add(k)); /* in: still tokens, out: held cells */

  for (const { a, here, from } of plan) { /* in: each party actor, out: write lists */
    const src = here ?? from ?? a.prototypeToken, pos = spot(held, cx, cy, size(src.width), size(src.height), rect, g);
    if (!pos) { console.warn(LOG, 'no room for', a.name); continue; } /* in: no free cell, out: skip actor */
    if (here) move.push({ _id: here.id, ...pos }); /* on scene: move, else create */
    else add.push(fresh(from ?? await a.getTokenDocument(), pos));
    if (from?.actorLink) drop.set(from.parent, [...(drop.get(from.parent) ?? []), from.id]); /* in: linked source, out: queued delete */
  }

  try {
    if (add.length) await scene.createEmbeddedDocuments('Token', add); /* in: new tokens, out: created */
    if (move.length) await scene.updateEmbeddedDocuments('Token', move, { animate: false }); /* in: on scene, out: moved */
    for (const [s, ids] of drop) await s.deleteEmbeddedDocuments('Token', ids); /* in: linked sources, out: deleted */
  } catch (e) { console.error(LOG, 'write failed', e); return ui.notifications.error(L('GatherParty.Failed', { msg: e.message })); } /* failure: notify and log */

  const pulled = players.filter((u) => u.active);
  if (typeof scene.pullUsers === 'function') scene.pullUsers(pulled); /* v13 pullUsers, else v12 socket */
  else pulled.forEach((u) => game.socket.emit('pullToScene', scene.id, u.id));
  ui.notifications.info(L('GatherParty.Done', { tokens: add.length + move.length, players: pulled.length }));
}

export const tool = { id: 'gather-party', title: 'VMT.GatherParty.Title', hint: 'VMT.GatherParty.Hint', icon: 'fa-users', group: 'VMT.Group.Scenes', gm: true, open: gather };
