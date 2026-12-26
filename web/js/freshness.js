// A focus check reads only response headers. Never merge a remote snapshot
// into the current form, navigate away, or start a save from this listener.
const brewFreshness = (() => {
  let loadedBuild;
  function revision(response) {
    loadedBuild ??= response.headers.get('X-OpenMaltForge-Build');
    return response.headers.get('X-OpenMaltForge-Revision');
  }
  let timer, checking = false, dismissed = null;
  function warn(token, updatedBuild) {
    if (dismissed === token) return;
    let box = document.getElementById('omf-version-warning');
    if (!box) {
      box = document.createElement('aside');
      box.id = 'omf-version-warning';
      box.className = 'noprint';
      box.setAttribute('role','alert');
      box.innerHTML = '<span></span>' +
        '<button type="button" aria-label="Dismiss warning">×</button>';
      document.body.append(box);
    }
    box.querySelector('span').textContent = (updatedBuild ? 'OpenMaltForge has been updated. ' : 'Newer data is available. ') +
      'Reload to see changes. Saving from this tab may overwrite them. Keep a copy of your edits first.';
    box.querySelector('button').onclick = () => { dismissed = token; box.remove(); };
    // Place the notice inside a modal when one is open so it is accessible.
    const modal = document.querySelector('dialog[open]');
    (modal || document.body).append(box);
    if (modal) modal.addEventListener('close', () => {
      if (box.parentNode === modal) document.body.append(box);
    }, {once:true});
  }
  async function check() {
    if (checking || document.hidden || !READY || !DB?.revision) return;
    const baseline = DB;
    checking = true;
    try {
      const res = await api('/api/etat', {method:'HEAD'});
      if (baseline !== DB || document.hidden) return;
      const latest = res.headers.get('X-OpenMaltForge-Revision');
      const build = res.headers.get('X-OpenMaltForge-Build');
      const updatedBuild = loadedBuild && build && build !== loadedBuild;
      const path = res.headers.get('X-OpenMaltForge-Path');
      if (updatedBuild || (latest && latest !== baseline.revision) || (path && decodeURIComponent(path) !== baseline.path))
        warn([path, latest, build].join(':'), updatedBuild);
    } catch {
      // Offline or server restarting. Retry on the next focus event.
    } finally {
      checking = false;
    }
  }
  function start() {
    const schedule = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(check, 200);
    };
    window.addEventListener('focus', schedule);
    window.addEventListener('pageshow', schedule);
    document.addEventListener('visibilitychange', schedule);
  }
  return {start, revision, check};
})();
