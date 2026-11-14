/* Tayyib TV Remote — phone app. Talks to the TV through ntfy.sh topics named after the TV's pairing code:
   <code>-c  phone → TV commands      <code>-s  TV → phone status (TV publishes only on change or when we say hello). */
(() => {
  const RELAY = 'https://ntfy.sh/';
  const LIST_CHANNEL = 'UCrSjcc6s8NUsoF-q2L5n5Iw';           // the Tayyib list account (public subscriptions = approved channels)
  const API = 'https://www.googleapis.com/youtube/v3/';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const ls = { get: (k, d) => { try { const v = localStorage.getItem('ttr.' + k); return v ? JSON.parse(v) : d; } catch { return d; } }, set: (k, v) => localStorage.setItem('ttr.' + k, JSON.stringify(v)) };
  let cfg = ls.get('cfg', { code: '', name: '', key: '' });
  let st = ls.get('status', null), lastAt = st ? st.at : 0, es = null;
  let toastT; const toast = (m) => { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); };

  // ---------- relay ----------
  const code = () => (cfg.code || '').replace(/\s+/g, '').toLowerCase();
  async function send(msg) {
    if (!code()) { toast('Pair with the TV first'); showTab('settings'); return; }
    msg.from = 'phone'; msg.name = cfg.name || 'Parent';
    try { const r = await fetch(RELAY + code() + '-c', { method: 'POST', body: JSON.stringify(msg) }); if (r.status === 429) toast('Relay is busy, try again in a minute'); }
    catch { toast('No internet?'); }
  }
  function onStatus(s) { if (!s || s.t !== 'status') return; st = s; lastAt = s.at; ls.set('status', s); renderAll(); }
  async function connect() {
    if (es) es.close(); if (!code()) { setConn('off', 'Not paired'); return; }
    try { // latest cached status first, so the screen isn't empty
      const r = await fetch(RELAY + code() + '-s/json?poll=1&since=12h'); const lines = (await r.text()).trim().split('\n').filter(Boolean);
      for (const l of lines) { const o = JSON.parse(l); if (o.event === 'message') try { onStatus(JSON.parse(o.message)); } catch {} }
    } catch {}
    es = new EventSource(RELAY + code() + '-s/sse');
    es.onmessage = (e) => { try { const o = JSON.parse(e.data); if (o.event && o.event !== 'message') return; onStatus(JSON.parse(o.message)); } catch {} };
    es.onerror = () => setConn('off', 'Reconnecting…');
    es.onopen = () => { send({ t: 'hello' }); };
  }
  function setConn(cls, text) { const c = $('conn'); c.className = 'conn ' + cls; c.textContent = text; }
  function connText() {
    if (!code()) return setConn('off', 'Not paired');
    if (!lastAt) return setConn('', 'Waiting for the TV…');
    const ago = (Date.now() - lastAt) / 1000;
    setConn(ago < 90 ? 'on' : '', ago < 90 ? 'TV connected' : 'Last seen ' + (ago < 3600 ? Math.round(ago / 60) + ' min ago' : new Date(lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
  }
  setInterval(() => { connText(); renderNowProgress(); }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && code()) send({ t: 'hello' }); });

  // ---------- tabs ----------
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'watch' || name === 'channels') loadLibrary();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
  $('btn-settings').onclick = () => showTab('settings');

  // ---------- NOW ----------
  function pos() { const p = st && st.playing; if (!p) return 0; return Math.min(p.secs, p.pos + (p.state === 1 ? (Date.now() - st.at) / 1000 : 0)); }
  function renderNow() {
    const c = $('now-card');
    if (!st) { c.innerHTML = '<div class="idle"><b>Not connected yet</b>Pair with the TV in ⚙️ Settings, then open Tayyib TV on the TV.</div>'; return; }
    if (st.locked) { c.innerHTML = `<div class="locked"><b>🔒 TV is locked</b>${esc(st.lockMsg)}<br><br><button class="btn" id="now-unlock">Unlock</button></div>`; $('now-unlock').onclick = () => send({ t: 'lock', on: false }); return; }
    const p = st.playing;
    if (!p) { c.innerHTML = `<div class="idle"><b>Nothing playing</b>The kids are browsing Tayyib TV.<br>Pick something in <b>Watch</b> to play it on the TV.</div>`; return; }
    c.innerHTML = `<div class="art" style="background-image:url('${esc(p.thumb)}')"><div class="bar"><div id="now-bar"></div></div></div>
      <div class="info"><b>${esc(p.title)}</b><span>${esc(p.channel)} · <span id="now-time"></span></span></div>
      <div class="ctrls"><button class="round" data-cmd="rw">⏪</button><button class="big" data-cmd="toggle">${p.state === 1 ? '❚❚' : '▶'}</button><button class="round" data-cmd="ff">⏩</button><button class="round" data-cmd="stop">⏹</button></div>`;
    c.querySelectorAll('[data-cmd]').forEach((b) => b.onclick = () => {
      const k = b.dataset.cmd; if (k === 'rw') send({ t: 'seek', by: -10 }); else if (k === 'ff') send({ t: 'seek', by: 10 }); else send({ t: k });
      if (k === 'toggle' && st && st.playing) { // optimistic: flip now, the TV's status confirms a second later
        st.playing.pos = pos(); st.at = Date.now(); st.playing.state = st.playing.state === 1 ? 2 : 1; b.textContent = st.playing.state === 1 ? '❚❚' : '▶'; }
    });
    renderNowProgress();
  }
  function renderNowProgress() { const p = st && st.playing; if (!p || !$('now-bar')) return; const t = pos(); $('now-bar').style.width = (t / p.secs * 100) + '%'; $('now-time').textContent = fmt(t) + ' / ' + fmt(p.secs); }
  document.querySelectorAll('[data-key]').forEach((b) => b.onclick = () => { send({ t: 'key', k: +b.dataset.key }); if (navigator.vibrate) navigator.vibrate(10); });
  $('btn-home').onclick = () => send({ t: 'stop' });
  document.querySelectorAll('[data-vol]').forEach((b) => b.onclick = () => send({ t: 'vol', op: b.dataset.vol }));
  function renderVol() { const v = st && st.vol; $('vol-val').textContent = v ? (v.m ? 'Muted' : v.v) : '–'; }
  document.querySelectorAll('[data-msg]').forEach((b) => b.onclick = () => { send({ t: 'msg', text: b.dataset.msg }); toast('Sent to the TV'); });
  $('msg-form').onsubmit = (e) => { e.preventDefault(); const t = $('msg-text').value.trim(); if (!t) return; send({ t: 'msg', text: t }); $('msg-text').value = ''; toast('Sent to the TV'); };

  // ---------- RULES ----------
  const LIMITS = [0, 30, 45, 60, 90, 120, 180];
  function renderRules() {
    const r = (st && st.rules) || {}, u = (st && st.usage) || { mins: 0 }, locked = st && st.locked;
    $('lock-card').innerHTML = `<div class="txt"><b>${locked ? '🔒 TV is locked' : '🔓 TV is unlocked'}</b><span>${locked ? esc(st.lockMsg) : 'Lock shows a friendly "break time" screen and pauses the video.'}</span></div>
      <button class="btn ${locked ? '' : 'danger'}" id="btn-lock">${locked ? 'Unlock' : 'Lock now'}</button>`;
    $('btn-lock').onclick = () => { send({ t: 'lock', on: !locked }); toast(locked ? 'Unlocking…' : 'Locking…'); };
    const lim = r.dailyMinutes || 0;
    $('usage-bar').style.width = lim ? Math.min(100, u.mins / lim * 100) + '%' : '0';
    $('usage-text').textContent = `${u.mins || 0} min watched today` + (lim ? ` of ${lim} min` : ' (no daily limit)');
    $('seg-limit').innerHTML = LIMITS.map((m) => `<button class="chip ${m === lim ? 'on' : ''}" data-lim="${m}">${m ? (m >= 60 && m % 60 === 0 ? m / 60 + ' h' : m + ' min') : 'No limit'}</button>`).join('');
    $('seg-limit').querySelectorAll('button').forEach((b) => b.onclick = () => { send({ t: 'rules', rules: { dailyMinutes: +b.dataset.lim } }); toast('Saved'); });
    if (document.activeElement !== $('h-from')) $('h-from').value = r.from || '';
    if (document.activeElement !== $('h-to')) $('h-to').value = r.to || '';
    const cc = st && st.playing ? st.playing.cc : false;
    $('seg-cc').innerHTML = `<button class="chip ${!cc ? 'on' : ''}" data-cc="0">Off</button><button class="chip ${cc ? 'on' : ''}" data-cc="1">On</button>`;
    $('seg-cc').querySelectorAll('button').forEach((b) => b.onclick = () => send({ t: 'cc', on: b.dataset.cc === '1' }));
  }
  $('btn-hours').onclick = () => { send({ t: 'rules', rules: { from: $('h-from').value, to: $('h-to').value } }); toast('Saved'); };
  $('btn-hours-off').onclick = () => { send({ t: 'rules', rules: { from: '', to: '' } }); toast('Hours removed'); };
  $('btn-reset').onclick = () => { send({ t: 'resetUsage' }); toast('Reset'); };

  // ---------- library (Watch + Channels) ----------
  let lib = ls.get('lib', null), libFilter = 'all', loading = false;
  const yt = async (path, params) => { params.key = cfg.key; const r = await fetch(API + path + '?' + new URLSearchParams(params)); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j; };
  const secs = (iso) => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
  const best = (t = {}) => (t.medium || t.high || t.default || {}).url || '';
  async function loadLibrary(force) {
    if (loading) return; if (!cfg.key) { renderWatch(); renderChannels(); return; }
    if (!force && lib && Date.now() - lib.at < 30 * 60e3) { renderWatch(); renderChannels(); return; }
    loading = true; renderWatch();
    try {
      const subs = []; let tok = '';
      do { const j = await yt('subscriptions', { part: 'snippet', channelId: LIST_CHANNEL, maxResults: 50, ...(tok ? { pageToken: tok } : {}) }); j.items.forEach((i) => subs.push(i.snippet.resourceId.channelId)); tok = j.nextPageToken || ''; } while (tok);
      const local = (st && st.local) || []; local.forEach((c) => { if (!subs.includes(c.id)) subs.push(c.id); });
      const chans = {};
      for (let i = 0; i < subs.length; i += 50) { const j = await yt('channels', { part: 'snippet,contentDetails', id: subs.slice(i, i + 50).join(','), maxResults: 50 }); j.items.forEach((c) => chans[c.id] = { id: c.id, title: c.snippet.title, thumb: best(c.snippet.thumbnails), uploads: c.contentDetails.relatedPlaylists.uploads, videos: [] }); }
      const ids = (await Promise.all(Object.values(chans).map((c) => yt('playlistItems', { part: 'contentDetails', playlistId: c.uploads, maxResults: 50 }).then((j) => j.items.map((i) => i.contentDetails.videoId)).catch(() => [])))).flat();
      const vids = [];
      for (let i = 0; i < ids.length; i += 50) { const j = await yt('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: 50 }); j.items.forEach((v) => { const s = secs(v.contentDetails.duration); if (!v.status.embeddable || v.snippet.liveBroadcastContent !== 'none' || s < 75) return; vids.push({ id: v.id, title: v.snippet.title, ch: v.snippet.channelId, thumb: best(v.snippet.thumbnails), secs: s, at: v.snippet.publishedAt }); }); }
      vids.sort((a, b) => (a.at < b.at ? 1 : -1)); vids.forEach((v) => chans[v.ch] && chans[v.ch].videos.push(v));
      lib = { at: Date.now(), order: subs.filter((id) => chans[id]), chans, vids }; ls.set('lib', lib);
    } catch (e) { toast('YouTube: ' + e.message); }
    loading = false; renderWatch(); renderChannels();
  }
  function renderWatch() {
    const box = $('videos'), chips = $('chips');
    if (!cfg.key) { chips.innerHTML = ''; box.innerHTML = '<div class="card"><h3>Add the YouTube key</h3><p class="dim">Open ⚙️ Settings and paste the Tayyib TV YouTube key to browse videos here.</p></div>'; return; }
    if (!lib) { box.innerHTML = '<p class="dim center">Loading videos…</p>'; return; }
    const hidden = (st && st.hidden) || [];
    chips.innerHTML = `<button class="chip ${libFilter === 'all' ? 'on' : ''}" data-f="all">All</button>` + lib.order.map((id) => `<button class="chip ${libFilter === id ? 'on' : ''}" data-f="${id}">${esc(lib.chans[id].title)}</button>`).join('');
    chips.querySelectorAll('button').forEach((b) => b.onclick = () => { libFilter = b.dataset.f; renderWatch(); });
    const list = (libFilter === 'all' ? lib.vids : lib.chans[libFilter].videos).filter((v) => !hidden.includes(v.ch)).slice(0, 80);
    box.innerHTML = list.map((v) => `<div class="vid"><div class="th" style="background-image:url('${esc(v.thumb)}')"><span>${fmt(v.secs)}</span></div><div class="tx"><b>${esc(v.title)}</b><small>${esc((lib.chans[v.ch] || {}).title)}</small></div><button class="play" data-v="${v.id}" aria-label="Play on TV">▶</button></div>`).join('') || '<p class="dim center">No videos.</p>';
    box.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { const i = list.findIndex((v) => v.id === b.dataset.v); send({ t: 'play', id: b.dataset.v, list: list.slice(i, i + 25).map((v) => v.id) }); toast('Playing on the TV'); showTab('now'); });
  }
  function renderChannels() {
    $('yt-link').href = 'https://www.youtube.com/channel/' + LIST_CHANNEL + '/channels';
    const box = $('chan-list'), hidden = (st && st.hidden) || [], local = (st && st.local) || [];
    if (!lib) { box.innerHTML = cfg.key ? '<p class="dim center">Loading…</p>' : ''; }
    else box.innerHTML = lib.order.map((id) => { const c = lib.chans[id], on = !hidden.includes(id), isLocal = local.some((l) => l.id === id);
      return `<div class="chan"><img src="${esc(c.thumb)}" alt=""><div class="tx"><b>${esc(c.title)}</b><small>${c.videos.length} videos${isLocal ? ' · added on TV' : ''} · ${on ? 'shown' : 'hidden'} on TV</small></div><button class="switch ${on ? 'on' : ''}" data-hide="${id}" aria-label="Show on TV"></button></div>`; }).join('');
    box.querySelectorAll('[data-hide]').forEach((b) => b.onclick = () => { const id = b.dataset.hide, on = b.classList.contains('on'); b.classList.toggle('on'); send({ t: 'hide', id, on }); });
    $('local-list').innerHTML = local.map((c) => `<div class="chan"><div class="tx"><b>${esc(c.title)}</b><small>Added on this TV</small></div><button class="pill" data-rm="${c.id}">Remove</button></div>`).join('');
    $('local-list').querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => send({ t: 'removeChannel', id: b.dataset.rm }));
  }
  $('btn-refresh').onclick = () => { send({ t: 'refresh' }); loadLibrary(true); toast('Refreshing'); };
  $('add-form').onsubmit = async (e) => {
    e.preventDefault(); const text = $('add-text').value.trim(); if (!text) return; if (!cfg.key) return toast('Add the YouTube key in Settings');
    try {
      const m = /(UC[\w-]{22})/.exec(text), h = /@([\w.\-]+)/.exec(text);
      const j = await yt('channels', m ? { part: 'snippet', id: m[1] } : { part: 'snippet', forHandle: '@' + (h ? h[1] : text.replace(/^@/, '')) });
      if (!j.items || !j.items.length) return toast('Channel not found');
      const c = j.items[0]; send({ t: 'addChannel', ch: { id: c.id, title: c.snippet.title, thumb: best(c.snippet.thumbnails) } }); $('add-text').value = ''; toast('Added ' + c.snippet.title);
      setTimeout(() => loadLibrary(true), 4000);
    } catch (err) { toast(err.message); }
  };

  // ---------- settings ----------
  $('s-code').value = cfg.code; $('s-name').value = cfg.name; $('s-key').value = cfg.key;
  $('pair-form').onsubmit = (e) => {
    e.preventDefault(); cfg = { code: $('s-code').value.trim(), name: $('s-name').value.trim(), key: $('s-key').value.trim() }; ls.set('cfg', cfg);
    st = null; lastAt = 0; ls.set('status', null); renderAll(); connect(); toast('Saved'); showTab('now');
  };

  function renderAll() { renderNow(); renderVol(); renderRules(); if (lib) { renderWatch(); renderChannels(); } connText(); }
  renderAll(); connect();
  if (!code()) showTab('settings');
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.TTR = { send, get st() { return st; }, loadLibrary };
})();
