// Edit Tools panel for DaVinci Resolve Studio (renderer, Node enabled).
// Same features as Edit Tools for Premiere: Footage Sync with proxy linking, first timeline,
// Interview Enhance, stabilising, automatic updates.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ipcRenderer } = require('electron');
const here = path.dirname(decodeURI(location.pathname));
const rv = require(path.join(here, 'js', 'resolve.js'));
const { scan, pending, isProxy, matchProxies } = require(path.join(here, 'js', 'scan.js'));
const { footageRate } = require(path.join(here, 'js', 'rate.js'));
const enh = require(path.join(here, 'js', 'enhance.js'));
const updater = require(path.join(here, 'js', 'update.js'));

const $ = id => document.getElementById(id);
const nfc = s => s.normalize('NFC');
const LOGFILE = path.join(os.homedir(), 'Library', 'Logs', 'EditTools', 'resolvetools.log');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};

function log(msg) {
  const t = new Date().toLocaleTimeString();
  $('log').textContent = `${t}  ${msg}\n` + $('log').textContent.slice(0, 8000);
  try {
    fs.mkdirSync(path.dirname(LOGFILE), { recursive: true });
    fs.appendFileSync(LOGFILE, `${new Date().toISOString()} ${msg}\n`);
  } catch (e) {}
}

// ---------------------------------------------------------------- updater
// Updates install by themselves: at start and every 3 hours, but only while nothing runs.
$('ver').textContent = 'v' + updater.localVersion();
const UPDATE_EVERY = 3 * 60 * 60 * 1000;
let updating = false;
async function installUpdate(v) {
  if (updating) return;
  updating = true;
  $('upd').hidden = false;
  $('upd').disabled = true;
  $('upd').textContent = `Update v${v} …`;
  try {
    const now = await updater.install();
    // No reload: re-initialising Resolve's bridge in a reloaded page hangs. The new version is
    // active the next time the plugin is opened; until then this version keeps running.
    log(`Update auf v${now} installiert, aktiv beim nächsten Öffnen des Plugins.`);
    $('upd').textContent = `v${now} beim nächsten Öffnen`;
  } catch (e) {
    updating = false;
    log('Update fehlgeschlagen: ' + e.message);
    $('upd').disabled = false;
    $('upd').textContent = 'Update erneut versuchen';
    $('upd').onclick = () => installUpdate(v);
  }
}
async function checkUpdate() {
  if (updater.isDevCheckout() || updating) return;
  const r = await updater.check();
  if (!r.available) return;
  if (busy || seqBusy || enhRunning) { setTimeout(checkUpdate, 60 * 1000); return; }
  installUpdate(r.remote);
}
setTimeout(checkUpdate, 5000);
setInterval(checkUpdate, UPDATE_EVERY);

// ---------------------------------------------------------------- window
// Palette: collapsed it is a small round button (drag to move, click to expand); Footage Sync and
// everything else keep running either way. The badge counts files imported while collapsed.
let unseen = 0;
function showMini(on) {
  document.body.classList.toggle('mini', on);
  if (!on) { unseen = 0; $('badge').textContent = ''; }
}
ipcRenderer.invoke('get-collapsed').then(showMini);

// Glitch in the matrix: green code rain on a canvas over the panel while it tears apart (CSS
// classes g-out / g-in in index.html). Only on the full panel: in the 52 px button window it would
// fill the square around the round button. Skipped when the system asks for reduced motion.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The rain canvas sits on <html>, outside <body>, so the body's glitch clipping doesn't cut it away.
document.documentElement.appendChild($('fx'));
const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789';
function codeRain(ms) {
  if (reduceMotion) return;
  const c = $('fx'), dpr = devicePixelRatio || 1, w = innerWidth, h = innerHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const size = w < 80 ? 7 : 12, cols = Math.ceil(w / size);
  const drops = Array.from({ length: cols }, () => Math.random() * h / size * .6);   // start mid-fall
  g.font = `${size}px Mono, Menlo, monospace`;
  c.classList.add('on');
  const end = performance.now() + ms;
  (function frame(now) {
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = 'rgba(0,0,0,.12)';           // slow fade: long green trails
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    g.shadowColor = '#3dff7a';
    g.shadowBlur = 6;
    for (let i = 0; i < cols; i++) {
      const y = drops[i] * size;
      for (let k = 0; k < 2; k++) {               // bright head plus one glyph behind it
        g.fillStyle = k === 0 ? '#e6ffec' : '#3dff7a';
        g.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], i * size, y - k * size);
      }
      drops[i] += 1.2 + Math.random() * 1.8;
      if (y > h && Math.random() > .85) drops[i] = Math.random() * -4;
    }
    if (now < end) requestAnimationFrame(frame);
    else { g.clearRect(0, 0, w, h); c.classList.remove('on'); }
  })(performance.now());
}
const wait = ms => new Promise(r => setTimeout(r, reduceMotion ? 0 : ms));
// The class stays on until the window has its new size, so no unglitched frame shows in between.
let folding = false;
async function collapse() {
  if (folding) return;
  folding = true;
  codeRain(420);
  if (!reduceMotion) document.body.classList.add('g-out');
  await wait(380);
  showMini(await ipcRenderer.invoke('set-collapsed', true));
  document.body.classList.remove('g-out');
  if (!reduceMotion) $('mini').classList.add('g-in');
  await wait(300);
  $('mini').classList.remove('g-in');
  folding = false;
}
async function expand() {
  if (folding) return;
  folding = true;
  if (!reduceMotion) $('mini').classList.add('g-out');
  await wait(200);
  if (!reduceMotion) document.body.classList.add('g-in');
  showMini(await ipcRenderer.invoke('set-collapsed', false));
  $('mini').classList.remove('g-out');
  // the window resize arrives a few frames later; size the rain canvas to the full panel
  for (let i = 0; i < 20 && innerWidth < 100; i++) await new Promise(r => requestAnimationFrame(r));
  codeRain(480);
  await wait(420);
  document.body.classList.remove('g-in');
  folding = false;
}
$('fold').onclick = collapse;
$('mini').addEventListener('mousedown', e => {
  let lastX = e.screenX, lastY = e.screenY, moved = 0;
  const move = ev => {
    const dx = ev.screenX - lastX, dy = ev.screenY - lastY;
    lastX = ev.screenX; lastY = ev.screenY; moved += Math.abs(dx) + Math.abs(dy);
    if (dx || dy) ipcRenderer.invoke('move-by', dx, dy);
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    if (moved < 4) expand();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
});
function noteImported(n) {
  if (!document.body.classList.contains('mini')) return;
  unseen += n;
  $('badge').textContent = unseen > 99 ? '99+' : String(unseen);
}
document.addEventListener('keydown', e => {
  if (e.key === 'I' && e.metaKey && e.altKey) ipcRenderer.invoke('devtools');
  if (e.key === 'r' && e.metaKey) e.preventDefault();   // reloading would hang the Resolve bridge
});
window.addEventListener('beforeunload', () => window.CleanupResolveInterface && window.CleanupResolveInterface());

function leds() {
  $('ledMain').className = 'led' + (root ? ' on' : '') + (busy || seqBusy || enhRunning ? ' busy' : '');
  $('ledSync').className = 'led' + (busy ? ' busy' : $('auto').checked ? ' on' : '');
  $('ledSeq').className = 'led' + (seqBusy ? ' busy' : $('autoSeq').checked ? ' on' : '');
  $('ledEnh').className = 'led' + (enhRunning ? ' busy' : $('autoEnh').checked ? ' on' : '');
  $('enhKeys').classList.toggle('on', enhRunning);
  $('mini').className = busy || seqBusy || enhRunning ? 'busy' : $('auto').checked && root ? 'on' : '';
  $('mini').title = `Edit Tools – ${!root ? 'kein Projektordner' : $('auto').checked ? 'Auto-Sync an' : 'Auto-Sync aus'}` +
    ` · ${$('status').textContent || ''} – klicken zum Ausklappen, ziehen zum Verschieben`;
}
setInterval(leds, 500);
$('enhKeys').innerHTML = '<i></i>'.repeat(12);
[...$('enhKeys').children].forEach((k, i) => { k.style.animationDelay = `${i * 0.11}s`; });

// ---------------------------------------------------------------- project + folder
// Resolve projects live in a database, not next to the footage: the project folder (the one with
// 02_Footage / 03_Audio / 04_Graphics) is picked once per project and remembered.
const INTERVAL = 15000;  // scan every 15 s
const SETTLE = 10000;    // file must be untouched for 10 s (still copying otherwise)
let projectId = '', projectName = '', root = null, known = new Set(), lastSizes = new Map();
let proxyDone = new Set(), proxyLinked = new Set();
let busy = false, seqBusy = false, enhRunning = false, cycle = 0;
const rootKey = id => 'editToolsRoot:' + id;
// Without a picked folder, look for a folder named like the Resolve project (case-insensitive)
// that contains 02_Footage / 03_Audio / 04_Graphics, a few levels below these places.
const SEARCH_ROOTS = [path.join(os.homedir(), 'Documents', 'filmmaking'), '/Volumes'];
const SEARCH_DEPTH = 4;
function findRootByName(name) {
  const want = nfc(name).trim().toLowerCase();
  const isProject = d => ['02_Footage', '03_Audio', '04_Graphics'].some(w => fs.existsSync(path.join(d, w)));
  for (const base of SEARCH_ROOTS) {
    const queue = [[base, 0]];
    while (queue.length) {
      const [dir, depth] = queue.shift();
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.') || /^(02_Footage|03_Audio|04_Graphics|05_Proxies|06_Exports|Library|System)$/.test(e.name)) continue;
        const full = path.join(dir, e.name);
        if (nfc(e.name).trim().toLowerCase() === want && !/TEMPLATE/i.test(full) && isProject(full)) return full;
        if (depth + 1 < SEARCH_DEPTH) queue.push([full, depth + 1]);
      }
    }
  }
  return null;
}

function refreshKnown() {
  known = new Set(rv.mediaItems().map(m => nfc(m.path)));
}

function showRoot() {
  $('projName').textContent = projectName || 'Kein Projekt';
  $('root').textContent = !projectId ? 'Resolve-Projekt öffnen'
    : root ? root.replace(/^\/Volumes\//, '') : 'Projektordner wählen (mit 02_Footage / 03_Audio / 04_Graphics)';
}

// Returns true when the open project changed since the last call.
function updateProject() {
  let info = null;
  try { info = rv.projectInfo(); } catch (e) {
    if (projectId !== 'none') log(e.message);
    projectId = 'none'; projectName = ''; root = null; showRoot();
    $('root').textContent = e.message;
    return false;
  }
  if (!info) {
    projectId = ''; projectName = ''; root = null; showRoot();
    return false;
  }
  if (info.id === projectId) return false;
  projectId = info.id;
  projectName = info.name;
  root = store.get(rootKey(projectId), null);
  if (!root) {
    root = findRootByName(projectName);
    if (root) { store.set(rootKey(projectId), root); log(`Projektordner über den Namen gefunden: ${root}`); }
  }
  if (root && !fs.existsSync(root)) log(`Projektordner nicht erreichbar: ${root}`);
  lastSizes = new Map();
  proxyDone = new Set(); proxyLinked = new Set();
  refreshKnown();
  showRoot();
  if (root) log(`Projekt ${projectName} → ${root}`);
  return true;
}

$('pick').onclick = async () => {
  updateProject();
  if (!projectId || projectId === 'none') return;
  const dir = await ipcRenderer.invoke('pick-folder', root || '/Volumes');
  if (!dir) return;
  if (!['02_Footage', '03_Audio', '04_Graphics'].some(w => fs.existsSync(path.join(dir, w)))) {
    log(`In ${dir} gibt es kein 02_Footage, 03_Audio oder 04_Graphics`);
  }
  root = dir;
  store.set(rootKey(projectId), dir);
  lastSizes = new Map();
  showRoot();
  log(`Projektordner für ${projectName}: ${dir}`);
  sync(false).then(() => firstTimeline(false)).then(checkInterviews);
};

// ---------------------------------------------------------------- footage sync
async function sync(manual) {
  if (busy) return;
  busy = true;
  try {
    const changed = updateProject();
    if (!projectId || projectId === 'none' || !root) return;
    if (!changed && (manual || ++cycle % 20 === 0)) refreshKnown();  // catch clips removed by hand

    const all = scan(root);
    const found = all.filter(f => !isProxy(f.file, root));  // proxies get linked, not imported
    const now = Date.now();
    let ready = pending(found, known, lastSizes, SETTLE, now);
    if (manual) ready = found.filter(f => !known.has(nfc(f.file)) && now - f.mtime >= SETTLE);
    const waiting = found.filter(f => !known.has(nfc(f.file))).length - ready.length;

    const byBin = new Map();
    for (const f of ready) {
      if (!byBin.has(f.bin)) byBin.set(f.bin, []);
      byBin.get(f.bin).push(f.file);
    }
    for (const [bin, files] of byBin) {
      try {
        const n = rv.importInto(files, bin);
        if (!n) { log(`Import in ${bin}: Resolve hat nichts importiert`); continue; }
        files.forEach(f => known.add(nfc(f)));
        noteImported(files.length);
        log(`+${files.length} → ${bin}\n    ` + files.map(f => path.basename(f)).join('\n    '));
        if (enh.isInterview(bin)) queueEnhance(files);
      } catch (e) {
        log(`Import in ${bin} fehlgeschlagen: ${e.message}`);
      }
    }
    const linked = linkProxies(all, now);
    $('status').textContent = `${new Date().toLocaleTimeString().slice(0, 5)} · ${found.length} Dateien` +
      (linked ? ` · ${linked} Proxies verknüpft` : '') +
      (waiting > 0 ? ` · ${waiting} werden noch kopiert` : '');
  } catch (e) {
    log('Fehler: ' + e.message);
  } finally {
    busy = false;
  }
}

// Links proxies whose original is in the media pool and that are fully copied.
// Returns how many proxies are linked in this project so far.
function linkProxies(all, now) {
  const todo = matchProxies(all, root).filter(p =>
    !proxyDone.has(nfc(p.proxy)) && known.has(nfc(p.orig)) && now - p.mtime >= SETTLE);
  if (!todo.length) return proxyLinked.size;
  const newly = [];
  for (const r of rv.attachProxies(todo)) {   // originals not found yet are retried next pass
    proxyDone.add(nfc(r.proxy));
    if (r.result.startsWith('fail')) log('Proxy: ' + path.basename(r.proxy) + ' – ' + r.result.slice(5));
    else { proxyLinked.add(nfc(r.proxy)); if (r.result === 'ok') newly.push(path.basename(r.proxy)); }
  }
  if (newly.length) log(`Proxy verknüpft: ${newly.length}\n    ` + newly.join('\n    '));
  return proxyLinked.size;
}

let timer = null;
function setAuto(on) {
  clearInterval(timer);
  timer = on ? setInterval(() => sync(false), INTERVAL) : null;
  store.set('editToolsAutoSync', on ? '1' : '0');
}
$('now').onclick = () => sync(true);
$('auto').onchange = e => setAuto(e.target.checked);
// On by default: nothing happens until a project folder is picked for the project.
$('auto').checked = store.get('editToolsAutoSync', '1') === '1';
setAuto($('auto').checked);

// ---------------------------------------------------------------- first timeline
// Remembered per project, so deleting all timelines later doesn't bring one back.
const seqKey = () => 'editToolsSeqDone:' + projectId;

async function firstTimeline(manual) {
  if (seqBusy) return;
  seqBusy = true;
  try {
    updateProject();
    if (!projectId || projectId === 'none') return;
    if (!manual) {
      if (!$('autoSeq').checked || store.get(seqKey(), '')) return;
      if (rv.timelineCount() !== 0) { store.set(seqKey(), 'existing'); return; }  // existing project: never touch it
    }
    if (!root) { $('seqStatus').textContent = 'Erst den Projektordner wählen'; return; }
    const rate = await footageRate(root);
    if (!rate) { $('seqStatus').textContent = 'Warte auf Videoclips in 02_Footage …'; return; }
    const name = `${projectName} 1080p${rate.label}`;
    const res = rv.createFirstTimeline(name, rate.label);
    if (res === 'ok') {
      store.set(seqKey(), 'created');
      $('seqStatus').textContent = `„${name}“ angelegt (${rate.count} von ${Math.min(rate.total, 20)} Clips mit ${rate.label} fps)`;
      log(`Timeline ${name}: 1920×1080, ${rate.num}/${rate.den} fps`);
    } else {
      $('seqStatus').textContent = 'Timeline: ' + res;
      log('Timeline: ' + res);
    }
  } catch (e) {
    log('Fehler: ' + e.message);
  } finally {
    seqBusy = false;
  }
}
$('autoSeq').checked = store.get('editToolsAutoSeq', '1') !== '0';
$('autoSeq').onchange = e => { store.set('editToolsAutoSeq', e.target.checked ? '1' : '0'); firstTimeline(false); };
$('seqNow').onclick = () => firstTimeline(true);
setInterval(() => firstTimeline(false), INTERVAL);

// ---------------------------------------------------------------- stabilise
$('stab').onclick = () => {
  try {
    const res = rv.stabilizeSelected();
    $('stabStatus').textContent = res;
    log(res);
  } catch (e) {
    $('stabStatus').textContent = 'Fehler – ' + e.message;
    log('Stabilisieren: ' + e.message);
  }
};

// ---------------------------------------------------------------- interview enhance
const enhSettings = { strength: 60, background: 5, loudness: -8, auto: true, v: 2 };
try { Object.assign(enhSettings, JSON.parse(store.get('editToolsEnhance', '{}'))); } catch (e) {}
const saveEnh = () => store.set('editToolsEnhance', JSON.stringify(enhSettings));
$('autoEnh').checked = enhSettings.auto;
$('enhStrength').value = enhSettings.strength;
$('enhBackground').value = enhSettings.background;
$('enhLoudness').value = enhSettings.loudness;
$('enhLoudness').onchange = e => { enhSettings.loudness = +e.target.value; saveEnh(); };
$('autoEnh').onchange = e => { enhSettings.auto = e.target.checked; saveEnh(); };
$('enhStrength').onchange = e => { enhSettings.strength = +e.target.value; saveEnh(); };
$('enhBackground').onchange = e => { enhSettings.background = +e.target.value; saveEnh(); };

const enhQueue = [];

function missingOutput(f) {
  const out = enh.outputFor(root, f);
  return !fs.existsSync(out) && !enhQueue.some(q => q.out === out);
}

function queueEnhance(files, redo) {
  if ((!enhSettings.auto && !redo) || !root) return;
  for (const f of files.filter(f => enh.isSpeechFile(f) && (redo ? !enhQueue.some(q => q.file === f) : missingOutput(f)))) {
    enhQueue.push({ file: f, out: enh.outputFor(root, f), root, redo: !!redo });
  }
  runEnhance();
}

// Recomputes every interview file in the project with the current settings (overwrites results).
$('enhRedo').onclick = () => {
  updateProject();
  if (!root) return;
  refreshKnown();
  const files = scan(root).filter(f => enh.isInterview(f.bin) && known.has(nfc(f.file))).map(f => f.file);
  log(`Neu berechnen: ${files.filter(enh.isSpeechFile).length} Interview-Dateien`);
  queueEnhance(files, true);
};

// Interview files already in the media pool without an enhanced version yet. Runs without Auto-Sync.
function checkInterviews() {
  if (!enhSettings.auto || enhRunning) return;
  updateProject();
  if (!root) return;
  const todo = scan(root).filter(f => enh.isInterview(f.bin) && enh.isSpeechFile(f.file) && missingOutput(f.file));
  if (!todo.length) return;
  refreshKnown();
  queueEnhance(todo.filter(f => known.has(nfc(f.file))).map(f => f.file));
}

async function runEnhance() {
  if (enhRunning) return;
  enhRunning = true;
  while (enhQueue.length) {
    const job = enhQueue[0];
    $('enhStatus').textContent = `${path.basename(job.file)} …` + (enhQueue.length > 1 ? ` · noch ${enhQueue.length - 1}` : '');
    leds();
    try {
      const existed = fs.existsSync(job.out);
      await enh.enhance(job.file, job.out, enhSettings.strength, enhSettings.background, enhSettings.loudness);
      log(`Enhanced: ${path.basename(job.out)}`);
      if (job.root !== root) {
        // project changed meanwhile: Footage Sync picks the file up next time
      } else if (existed && known.has(nfc(job.out))) {
        const res = rv.refreshClip(job.out);
        if (res !== 'ok') log(`Aktualisieren von ${path.basename(job.out)}: ${res}`);
      } else {
        // Import right away into the mirrored bin, so this works without Auto-Sync too.
        const bin = path.relative(root, path.dirname(job.out)).split(path.sep).join('/');
        if (rv.importInto([job.out], bin)) known.add(nfc(job.out));
        else log(`Import von ${path.basename(job.out)} fehlgeschlagen`);
      }
    } catch (e) {
      log(`Enhance ${path.basename(job.file)} fehlgeschlagen: ${e.message}`);
    }
    enhQueue.shift();
  }
  $('enhStatus').textContent = '';
  enhRunning = false;
}

setInterval(checkInterviews, INTERVAL);

sync(false).then(() => firstTimeline(false)).then(checkInterviews);
