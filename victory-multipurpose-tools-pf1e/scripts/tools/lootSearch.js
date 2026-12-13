/*
File Name: lootSearch.js
Creator: Victor S. (DatJavaClass)
Associated Files: pf1e.js, vmtp.css, en.json
Exposed Vars: none
Exposed Funcs: default (tool factory)
Desc: Loot Search. Catalogs scene token inventories by item name. The GM sees every token, loot and features, and can copy or pick up one item into the Hand and put it down on another token. Players see only the Item Piles they can reach.
*/
export default (vmt) => {
  const { App, adapter, ui: { esc, on, btn, i18n } } = vmt, L = i18n('VMTP');
  const PILES = 'item-piles'; /* Item Piles module id */

  const log = (m, err) => (err ? console.error(`VMTP LootSearch | ${m}`, err) : console.log(`VMTP LootSearch | ${m}`));

  const warn = (k, d) => ui.notifications.warn(L(`LootSearch.${k}`, d)), info = (k, d) => ui.notifications.info(L(`LootSearch.${k}`, d));

  const hasPiles = () => !!game.modules.get(PILES)?.active;

  const live = (id) => canvas.tokens?.get(id) ?? null; /* token may have left */

  const push = (map, k, v) => (map.get(k) ?? map.set(k, []).get(k)).push(v);

  /* Player reach: piles, open or unlocked containers, LIMITED. */
  const reachable = (t) => { const d = t.actor.getFlag(PILES, 'data'); return !!d?.enabled && (d.type === 'pile' || (d.type === 'container' && (d.opened || d.locked === false)) || t.actor.testUserPermission(game.user, 'LIMITED')); };

  /* Pan to the owner token and select it. */
  async function view(o) {
    const t = live(o.tokenId);
    if (!t) return warn('TokenGone'); // exit: token gone

    const d = t.document, g = canvas.grid.size;

    await canvas.animatePan({ x: d.x + (d.width * g) / 2, y: d.y + (d.height * g) / 2, scale: 1.5, duration: 500 });
    t.control({ releaseOthers: true });
    info('Viewing', { name: o.actorName });
  }

  class LootSearchApp extends App {
    static DEFAULT_OPTIONS = { id: 'vmtp-loot-search', window: { title: 'VMTP.LootSearch.Title' }, position: { width: 700, height: 720 } };

    constructor(...args) { super(...args); this.gm = game.user.isGM; this.cat = { loot: new Map(), features: new Map() }; this.count = 0; this.mode = 'loot'; this.q = ''; this.sel = null; this.hand = null; }

    /* Catalog every reachable token, false when nothing found. */
    scan() {
      const { physical, features, quantity } = adapter.get(), tokens = (canvas.tokens?.placeables ?? []).filter((t) => t.actor && (this.gm || reachable(t)));

      this.cat = { loot: new Map(), features: new Map() }; this.count = tokens.length; this.sel = null; this.q = '';

      if (!tokens.length) { warn(this.gm ? 'NoTokens' : 'NoPiles'); return false; } // exit: nothing reachable

      for (const t of tokens) for (const item of t.actor.items) { // in: tokens and items, out: catalog buckets
        const bucket = this.gm ? (features.includes(item.type) ? 'features' : 'loot') : physical.includes(item.type) ? 'loot' : null; /* in: item, out: bucket */
        if (bucket) push(this.cat[bucket], item.name, { tokenId: t.id, actorName: t.actor.name, itemId: item.id, qty: foundry.utils.getProperty(item, quantity) || 1, img: item.img, type: item.type }); // in: bucket set, out: owner row pushed
      }

      log(`Found ${this.cat.loot.size} unique loot items${this.gm ? ` and ${this.cat.features.size} unique features` : ''} on ${tokens.length} tokens`);

      return true;
    }

    owners() { return this.cat[this.mode].get(this.sel) ?? []; }

    names() { const q = this.q.toLowerCase(); return [...this.cat[this.mode].keys()].sort().filter((n) => n.toLowerCase().includes(q)); }

    /* Item rows for the current filter. */
    rows() {
      const names = this.names(), none = this.gm ? (this.mode === 'loot' ? 'LootSearch.NoLoot' : 'LootSearch.NoFeatures') : 'LootSearch.NoItems'; // in: mode, out: key
      if (!names.length) return `<p class="empty">${L(none)}</p>`; // exit: empty notice

      return names.map((n) => { const o = this.cat[this.mode].get(n), qty = o.reduce((s, x) => s + x.qty, 0); return `<div class="card act ${n === this.sel ? 'sel' : ''}" data-act="pick" data-name="${esc(n)}"><img class="pic" src="${esc(o[0].img)}"><span class="grow">${esc(n)}</span><span class="muted">${L(o.length > 1 ? 'LootSearch.Sources' : 'LootSearch.Source', { n: o.length, qty })}</span></div>`; }).join(''); // in: names, out: card html
    }

    /* Owner rows for the selected name. */
    ownerRows() {
      const acts = (i) => `${btn('copy', `<i class="fas fa-copy"></i> ${L('LootSearch.Copy')}`, `data-i="${i}" title="${L('LootSearch.CopyTip')}"`)}${btn('grab', `<i class="fas fa-hand-rock"></i> ${L('LootSearch.PickUp')}`, `data-i="${i}" title="${L('LootSearch.PickUpTip')}"`)}`;

      return this.owners().map((o, i) => `<div class="card act" data-act="view" data-i="${i}"><b class="grow">${esc(o.actorName)}</b><span class="qty">${L('LootSearch.Qty', { n: o.qty })}</span>${this.gm ? acts(i) : ''}</div>`).join('');
    }

    /* Hand rail: held item, put down, drop. */
    rail() {
      const h = this.hand, off = h ? '' : 'disabled';
      const held = h ? `<div class="card hand"><img src="${esc(h.data.img)}"><div><b>${esc(h.data.name)}</b><span class="hint">${L('LootSearch.From', { name: esc(h.from) })}</span><span class="qty">${L(h.action === 'copy' ? 'LootSearch.Copied' : 'LootSearch.PickedUp')}</span></div></div>` : `<p class="empty">${L('LootSearch.HandEmpty')}</p>`;

      return `<aside class="rail"><h3>${L('LootSearch.Hand')}</h3>${held}${btn('put', `<i class="fas fa-hand-holding"></i> ${L('LootSearch.PutDown')}`, `class="gold" title="${L('LootSearch.PutDownTip')}" ${off}`)}${btn('drop', `<i class="fas fa-trash"></i> ${L('LootSearch.Drop')}`, `class="red" ${off}`)}</aside>`;
    }

    html() {
      const n = { loot: this.cat.loot.size, features: this.cat.features.size, tokens: this.count }, stats = L(this.gm ? 'LootSearch.StatsGm' : 'LootSearch.StatsPlayer', n);

      const radio = (v, k) => `<label class="check"><input type="radio" name="mode" value="${v}" ${this.mode === v ? 'checked' : ''}>${L(k)}</label>`;

      return `<div class="cols"><div class="main">
        <p class="hint">${esc(stats)}</p>
        ${this.gm ? `<div class="row">${radio('loot', 'LootSearch.ModeLoot')}${radio('features', 'LootSearch.ModeFeatures')}</div>` : ''}
        <div class="row"><input type="text" name="q" value="${esc(this.q)}" placeholder="${L('LootSearch.Filter')}">${btn('rescan', `<i class="fas fa-sync"></i> ${L('LootSearch.Rescan')}`)}</div>
        <div class="list" data-keep="names">${this.rows()}</div>
        ${this.sel ? `<div class="owners"><h3>${L(this.gm ? 'LootSearch.OwnersGm' : 'LootSearch.OwnersPlayer', { name: esc(this.sel) })}</h3><div class="list" data-keep="owners">${this.ownerRows()}</div></div>` : ''}
      </div>${this.gm ? this.rail() : ''}</div>`;
    }

    /* Live filter swaps the list, search keeps focus. */
    bind(root) {
      super.bind(root);
      on(root, 'input', '[name="q"]', (el) => { this.q = el.value; this.sel = null; root.querySelector('[data-keep="names"]').innerHTML = this.rows(); root.querySelector('.owners')?.remove(); });
      on(root, 'change', '[name="mode"]', (el) => { this.mode = el.value; this.q = ''; this.sel = null; this.render(); });
    }

    async act(a, ds) {
      const o = this.owners()[Number(ds.i)];
      const acts = {
        rescan: () => { this.scan(); this.render(); },
        pick: () => { this.sel = ds.name; this.render(); },
        view: () => view(o),
        copy: () => this.take(o, 'copy'),
        grab: () => this.take(o, 'grab'),
        put: () => this.put(),
        drop: () => { if (!this.hand) return warn('HandEmpty'); info('Dropped', { name: this.hand.data.name }); this.hand = null; this.render(); }, // in: hand empty, warn, else drop
      };

      return acts[a]?.();
    }

    /* Copy or pick up into the Hand. */
    async take(o, action) {
      if (this.hand) return warn('HandFull'); // exit: hand occupied

      const item = live(o.tokenId)?.actor?.items.get(o.itemId);
      if (!item) return warn('ItemGone'); // exit: item gone

      const hand = { data: item.toObject(), from: o.actorName, action };

      if (action === 'grab') { // in: pick up, out: source item deleted
        try { await item.actor.deleteEmbeddedDocuments('Item', [item.id]); } catch (err) { log(`Pick up failed on ${o.actorName}`, err); return ui.notifications.error(L('LootSearch.PickUpFail')); }
        this.forget(o);
      }

      this.hand = hand;
      info(action === 'copy' ? 'CopiedMsg' : 'PickedUpMsg', { name: item.name, actor: o.actorName });
      this.render();
    }

    /* Owner entry leaves the catalog after pick up. */
    forget(o) {
      const map = this.cat[this.mode], list = map.get(this.sel).filter((x) => x !== o);
      if (list.length) map.set(this.sel, list); else { map.delete(this.sel); this.sel = null; } // in: owners left, else drop name
    }

    /* Put the held item on the selected token. */
    async put() {
      if (!this.hand) return warn('HandEmpty'); // exit: hand empty

      const c = canvas.tokens.controlled, t = c[0];
      if (c.length !== 1) return warn(c.length ? 'OnlyOne' : 'SelectOne'); // exit: not exactly one token

      try { await t.actor.createEmbeddedDocuments('Item', [this.hand.data]); } catch (err) { log(`Put down failed on ${t.name}`, err); return ui.notifications.error(L('LootSearch.PutDownFail')); }
      info('PutDownDone', { name: this.hand.data.name, token: t.name });
      this.hand = null;
      this.render();
    }
  }

  let app = null;

  return { id: 'loot-search', title: 'VMTP.LootSearch.Title', hint: 'VMTP.LootSearch.Hint', icon: 'fa-search-dollar', group: 'VMTP.Group.Inventory', gm: false, open: () => { if (!game.user.isGM && !hasPiles()) return warn('NeedPiles'); app ??= new LootSearchApp(); if (app.scan()) app.render(true); } }; // exit: player without piles, else open
};
