// Only navigation metadata belongs in browser history. Recipes stay in the app.
const brewNavigation = (() => {
  let current = null, overlay = null, restoring = false;
  const database = () => DB?.name || '';
  const route = () => ({
    screen: CURSCR,
    batch: BRSW?.b.id || null,
    tool: CURSCR === 'calcs' ? OUTCAT : null
  });
  const same = (a, b) => a.screen === b.screen && a.batch === b.batch && a.tool === b.tool;
  const write = (entry, replace) => {
    history[replace ? 'replaceState' : 'pushState']({ omf: entry }, '');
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
    if (!follow && !restoring && current?.layer) history.back();
  }
  function reopen(layer) {
    if (layer.kind === 'recipe') {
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
    restore(initial || { screen: 'conception', db: database(), index: 0 });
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
  return { start, visit, remember, opened, closed };
})();
