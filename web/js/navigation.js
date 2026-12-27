// Only navigation metadata belongs in browser history. Recipes stay in the app.
const brewNavigation = (() => {
  let current = null, overlay = null, restoring = false;
  const pages = {
    conception:'designer', biblio:'recipes', brassins:'batches', malts:'malts', hops:'hops',
    yeasts:'yeasts', eaux:'water', styles:'styles', ings:'ingredients', conso:'supplies',
    html:'html', labels:'labels', sheet:'sheet', calcs:'tools', params:'settings', doc:'documentation'
  };
  function recordPath(kind, id, name = '') {
    const slug = String(name).normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').slice(0, 72).replace(/^-|-$/g, '');
    const label = kind === 'batches' && ['sheet','labels'].includes(slug) ? 'batch-' + slug : slug;
    return '/' + kind + '/' + encodeURIComponent(id) + (label ? '/' + label : '');
  }
  function link(kind, id, name) {
    const text = hh(name || 'Sans nom');
    return id ? `<a data-record="${kind}" data-id="${esc(id)}" href="${esc(recordPath(kind,id,name))}">${text}</a>` : text;
  }
  function plain(e) {
    if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
    e.preventDefault();
    return true;
  }
  function path({screen,batch,tool,layer}) {
    if (layer?.kind === 'newParent') return '/recipes/new/parti-gyle';
    if (layer?.kind === 'parent') return recordPath('recipes',layer.id)+'/pg~'+encodeURIComponent(layer.secondary);
    if (layer?.kind === 'recipe') {
      const item = S.biblio.find(r => r.id === layer.id);
      if (item) return recordPath('recipes', item.id, item.name);
    }
    if (layer?.kind === 'pair' && brById(layer.ids[0])?.recipe?.pgLink)
      return recordPath('partigyle', layer.ids[0]);
    if (batch) {
      const base = recordPath('batches', batch);
      if (screen === 'sheet' || screen === 'labels') return base + '/' + screen;
      const name = brById(batch)?.name || '';
      return recordPath('batches', batch, name);
    }
    if (screen === 'calcs' && tool) return '/tools/' + encodeURIComponent(tool);
    return '/' + (pages[screen] || 'batches');
  }
  function resolve(url) {
    let parts;
    try {
      parts = url.split('/').filter(Boolean).map(decodeURIComponent);
    } catch { return {screen:'conception'}; }
    const [page,id,suffix] = parts;
    if (page === 'batches' && id) {
      if (!brById(id)) return {screen:'brassins'};
      return {screen:['sheet','labels'].includes(suffix) ? suffix : 'brassin', batch:id};
    }
    if (page === 'recipes' && id === 'new' && suffix === 'parti-gyle')return {screen:'biblio',layer:{kind:'newParent'}};
    if (page === 'recipes' && id && suffix?.startsWith('pg~'))
      return {screen:'biblio',layer:{kind:'parent',id,secondary:suffix.slice(3)}};
    if (page === 'recipes' && id)
      return {screen:'biblio', layer:{kind:'recipe',id}};
    if (page === 'partigyle' || page === 'brewing') {
      const found = PartiGyle.pairs(brList()).filter(pair => page === 'brewing'
        ? pair[0].recipe.date === id : pair.some(b => b.id === id));
      return {screen:'brassins', layer:found.length===1 ? {kind:'pair',ids:found[0].map(b=>b.id)} : null};
    }
    if (page === 'tools') return {screen:'calcs',tool:C2CATS.some(c=>c[0]===id) ? id : null};
    if (page === 'equipment') return {screen:'params'};
    return {screen:Object.keys(pages).find(key=>pages[key]===page) || 'conception'};
  }
  const database = () => DB?.name || '';
  const route = () => ({
    screen: CURSCR,
    batch: BRSW?.b.id || null,
    tool: CURSCR === 'calcs' ? OUTCAT : null
  });
  const same = (a, b) => a.screen === b.screen && a.batch === b.batch && a.tool === b.tool;
  const write = (entry, replace) => {
    history[replace ? 'replaceState' : 'pushState']({ omf: entry }, '', path(entry));
    current = entry;
  };
  function remember() {
    if (!current || restoring) return;
    write({ ...current, y: window.scrollY, list: main.querySelector('.scr')?.scrollTop || 0 }, true);
  }
  function visit(layer = null) {
    if (restoring || !current) return;
    const dest = route();
    const reset = current.db !== database();
    if (!reset && !layer && !current.layer && same(current, dest)) return;
    write({ ...dest, db: database(), layer, index: reset ? 0 : current.index + 1 }, reset);
    if (!layer) window.scrollTo(0, 0);
  }
  // Closing a dialog consumes its entry. Following a link from it keeps it in
  // the trail, so Back can reopen it without replaying the original click.
  function opened(layer, close, canLeave = () => true) {
    remember();
    overlay = { close, canLeave };
    visit(layer);
  }
  function closed(follow = false) {
    if (!overlay) return;
    overlay = null;
    if (!follow && !restoring && current?.layer) {
      // A shared link can open a dialog in the very first history entry.
      if (current.index === 0) write({...current, layer:null}, true);
      else history.back();
    }
  }
  function reopen(layer) {
    if (layer.kind === 'newParent') PartiGyle.editParent();
    else if (layer.kind === 'parent') PartiGyle.editParent(layer.id,layer.secondary);
    else if (layer.kind === 'recipe') {
      const i = S.biblio.findIndex(r => r.id === layer.id);
      if (i >= 0) rvOpen(i);
    } else if (layer.kind === 'pair') {
      const pair = layer.ids.map(brById);
      if (pair.every(Boolean)) PartiGyle.open(pair);
    } else if (layer.kind === 'picker') {
      PartiGyle.choose();
    } else if (layer.kind === 'timer' && BRRUN && BRRUN.b === BRSW?.b) {
      brRunShow();
    }
  }
  function restore(entry) {
    if (entry.db !== database() || !Object.hasOwn(SCR, entry.screen)) {
      entry = { db: database(), screen: 'conception', batch: null, tool: null, index: entry.index };
    }
    const batch = entry.batch && brById(entry.batch);
    if ((entry.batch || entry.screen === 'brassin') && !batch) {
      entry = { ...entry, screen: 'brassins', batch: null, layer: null };
    }
    restoring = true;
    try {
      if (overlay) {
        const previous = overlay;
        overlay = null;
        previous.close();
      }
      if (!current || !same(route(), entry)) {
        if (entry.screen === 'calcs') OUTCAT = entry.tool;
        if (batch) brOpen(batch, entry.screen);
        else show(entry.screen);
      }
      if (entry.layer) reopen(entry.layer);
      write({ ...entry, ...route(), layer: overlay ? entry.layer : null }, true);
      const list = main.querySelector('.scr');
      if (list) list.scrollTop = entry.list || 0;
      window.scrollTo(0, entry.y || 0);
    } finally {
      restoring = false;
    }
  }
  function start() {
    history.scrollRestoration = 'manual';
    const initial = history.state?.omf;
    restore(initial || { ...resolve(window.location?.pathname || '/'), db: database(), index: 0 });
    window.addEventListener('click', e => {
      const a = e.target.closest?.('a[data-record]');
      if (!a || !plain(e)) return;
      const id = a.dataset.id;
      if (a.dataset.record === 'recipes') rvOpen(S.biblio.findIndex(r=>r.id===id));
      else if (brById(id)) brOpen(brById(id));
    });
    window.addEventListener('popstate', e => {
      const entry = e.state?.omf;
      if (!entry || restoring || entry.index === current.index) return;
      if (overlay && !overlay.canLeave()) {
        history.go(current.index - entry.index);
        return;
      }
      restore(entry);
    });
  }
  return { start, visit, remember, opened, closed, plain, path, resolve, recordPath, link };
})();
