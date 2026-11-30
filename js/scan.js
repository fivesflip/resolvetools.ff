// Folder scanning for Footage Sync (plain Node, also runnable outside Resolve for testing).
const fs = require('fs');
const path = require('path');

const WATCH = ['02_Footage', '03_Audio', '04_Graphics'];
const MEDIA = new Set([
  'mp4', 'mov', 'mxf', 'mts', 'm2ts', 'avi', 'mkv', 'm4v', 'r3d', 'crm',
  'wav', 'mp3', 'aif', 'aiff', 'm4a', 'aac', 'flac',
  'png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'ai', 'gif', 'exr', 'dpx', 'svg', 'webp', 'heic',
]);
const SKIP_DIRS = /^(\.|Adobe Premiere Pro.*Auto-Save|Auto-Save|CacheClip|.*\.(fcpbundle|aep Logs)$)/i;

// Project root = folder that contains 01_Projects (works for .prproj in 01_Projects or deeper).
function projectRoot(prprojPath) {
  let dir = path.dirname(prprojPath);
  for (let i = 0; i < 5; i++) {
    if (WATCH.some(w => fs.existsSync(path.join(dir, w)))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// Returns [{file, bin, size, mtime}] for all media files under the watched folders.
function scan(root) {
  const out = [];
  function walk(dir, bin) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.test(e.name)) walk(full, bin + '/' + e.name);
      } else if (MEDIA.has(path.extname(e.name).slice(1).toLowerCase())) {
        try {
          const st = fs.statSync(full);
          out.push({ file: full, bin, size: st.size, mtime: st.mtimeMs });
        } catch (err) {}
      }
    }
  }
  for (const w of WATCH) {
    const d = path.join(root, w);
    if (fs.existsSync(d)) walk(d, w);
  }
  return out;
}

// Files not yet in the project and no longer being written (same size as last scan, idle >= settleMs).
function pending(found, known, lastSizes, settleMs, now) {
  const ready = [];
  for (const f of found) {
    if (known.has(f.file.normalize('NFC'))) continue;
    const prev = lastSizes.get(f.file);
    lastSizes.set(f.file, f.size);
    if (prev === f.size && f.size > 0 && now - f.mtime >= settleMs) ready.push(f);
  }
  return ready;
}

// ---------------------------------------------------------------- proxies
// A proxy is a video file in a folder named like Proxy/Proxies/SUB (Sony puts its
// proxy recordings in SUB as C0001S03.MP4), or a file named *_Proxy. Proxies are not
// imported as clips; they get attached to their original instead.
const VIDEO = new Set(['mp4', 'mov', 'mxf', 'mts', 'm2ts', 'avi', 'mkv', 'm4v']);
const ext = f => path.extname(f).slice(1).toLowerCase();
const stem = f => path.basename(f, path.extname(f)).toLowerCase();

function isProxy(file, root) {
  if (!VIDEO.has(ext(file))) return false;
  const dirs = path.relative(root, path.dirname(file)).split(path.sep);
  return dirs.some(d => /prox/i.test(d) || /^sub$/i.test(d)) || /[ _-]proxy$/i.test(stem(file));
}

// C0001S03 -> c0001, C0336_Proxy -> c0336
const proxyKey = f => stem(f).replace(/([ _-]?proxy|s03)$/, '');

// Returns [{proxy, orig}]. An original matches when its name equals the proxy key, or
// carries it after/before an underscore (20261128_C4734 <- C4734S03). With several
// candidates the one closest in the folder tree wins.
function matchProxies(found, root) {
  const originals = found.filter(f => VIDEO.has(ext(f.file)) && !isProxy(f.file, root)).map(f => f.file);
  const pairs = [];
  for (const f of found) {
    if (!isProxy(f.file, root)) continue;
    const k = proxyKey(f.file);
    let cands = originals.filter(o => stem(o) === k);
    if (!cands.length) cands = originals.filter(o => stem(o).endsWith('_' + k) || stem(o).startsWith(k + '_'));
    if (!cands.length) continue;
    const common = o => { const a = path.dirname(o).split(path.sep), b = path.dirname(f.file).split(path.sep); let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
    cands.sort((a, b) => common(b) - common(a));
    pairs.push({ proxy: f.file, orig: cands[0], mtime: f.mtime });
  }
  return pairs;
}

module.exports = { WATCH, projectRoot, scan, pending, isProxy, matchProxies };
