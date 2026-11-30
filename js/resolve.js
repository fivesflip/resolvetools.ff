// Resolve side of Edit Tools: everything that talks to DaVinci Resolve's scripting API.
// The API object comes from preload.js (WorkflowIntegration.node); calls are synchronous.
// Plain functions that take the resolve object, so they can also be tested with a fake one.

function api() {
  const r = window.GetResolveInterface && window.GetResolveInterface();
  if (!r) throw new Error('Keine Verbindung zu Resolve (nur DaVinci Resolve Studio)');
  return r;
}

function project() {
  const p = api().GetProjectManager().GetCurrentProject();
  return p || null;
}

// {id, name} of the open project, or null.
function projectInfo() {
  const p = project();
  if (!p) return null;
  return { id: p.GetUniqueId(), name: p.GetName() };
}

// Every clip in the media pool: [{path, item}] (path as Resolve has it).
function mediaItems() {
  const p = project();
  if (!p) return [];
  const out = [];
  (function walk(folder) {
    for (const item of folder.GetClipList() || []) {
      let file = '';
      try { file = item.GetClipProperty('File Path') || ''; } catch (e) {}
      if (file) out.push({ path: file, item });
    }
    for (const sub of folder.GetSubFolderList() || []) walk(sub);
  })(p.GetMediaPool().GetRootFolder());
  return out;
}

// Finds or creates the bin for a path like "02_Footage/01_Footage/Cam A".
function ensureBin(binPath) {
  const pool = project().GetMediaPool();
  let folder = pool.GetRootFolder();
  for (const name of binPath.split('/').filter(Boolean)) {
    const existing = (folder.GetSubFolderList() || []).find(f => f.GetName() === name);
    folder = existing || pool.AddSubFolder(folder, name);
    if (!folder) throw new Error(`Bin „${name}“ konnte nicht angelegt werden`);
  }
  return folder;
}

// Imports files into the bin. Returns the number of clips Resolve created.
function importInto(files, binPath) {
  const pool = project().GetMediaPool();
  const before = pool.GetCurrentFolder();
  try {
    pool.SetCurrentFolder(ensureBin(binPath));
    const items = pool.ImportMedia(files) || [];
    return items.length;
  } finally {
    if (before) pool.SetCurrentFolder(before);
  }
}

// pairs: [{orig, proxy}] → [{orig, proxy, result: 'ok' | 'schon' | 'fail …'}] for originals found
// in the media pool (others are left out, so the caller retries them later).
function attachProxies(pairs) {
  const want = new Map(pairs.map(p => [p.orig.normalize('NFC'), p]));
  const out = [];
  for (const { path, item } of mediaItems()) {
    const pair = want.get(path.normalize('NFC'));
    if (!pair) continue;
    let result;
    try {
      const current = item.GetClipProperty('Proxy Media Path') || '';
      if (current && current.normalize('NFC') === pair.proxy.normalize('NFC')) result = 'schon';
      else result = item.LinkProxyMedia(pair.proxy) ? 'ok' : 'fail Resolve hat abgelehnt (Framerate/Länge passen nicht?)';
    } catch (e) {
      result = 'fail ' + e.message;
    }
    out.push(Object.assign({ result }, pair));
    want.delete(path.normalize('NFC'));
  }
  return out;
}

// Reloads a clip whose file was overwritten on disk (Interview Enhance "neu berechnen").
function refreshClip(file) {
  const hit = mediaItems().find(m => m.path.normalize('NFC') === file.normalize('NFC'));
  if (!hit) return 'nicht im Media Pool';
  return hit.item.ReplaceClip(file) ? 'ok' : 'Resolve konnte die Datei nicht neu laden';
}

function timelineCount() {
  const p = project();
  return p ? p.GetTimelineCount() : 0;
}

// First timeline: 1920×1080 at the footage frame rate. The project frame rate can only be set
// while the project has no timeline yet, so this only runs then.
function createFirstTimeline(name, fpsLabel) {
  const p = project();
  if (p.GetTimelineCount() > 0) return 'Projekt hat schon eine Timeline';
  p.SetSetting('timelineResolutionWidth', '1920');
  p.SetSetting('timelineResolutionHeight', '1080');
  if (!p.SetSetting('timelineFrameRate', fpsLabel)) return `Framerate ${fpsLabel} wurde nicht übernommen`;
  p.SetSetting('timelinePlaybackFrameRate', fpsLabel);
  const tl = p.GetMediaPool().CreateEmptyTimeline(name);
  if (!tl) return 'Timeline konnte nicht angelegt werden';
  p.SetCurrentTimeline(tl);
  return 'ok';
}

// Stabilises the selected video clips of the current timeline (or the clip under the playhead).
// Resolve stabilises retimed clips directly; if that fails on a clip with speed, the clip is
// turned into a compound clip first and that gets stabilised (like nesting in Premiere).
function stabilizeSelected() {
  const p = project();
  if (!p) return 'Fehler – kein Projekt offen';
  const tl = p.GetCurrentTimeline();
  if (!tl) return 'Fehler – keine Timeline offen';
  let items = [];
  try { items = tl.GetSelectedClips() || []; } catch (e) {}
  items = items.filter(isVideo);
  if (!items.length) {
    const cur = tl.GetCurrentVideoItem();
    if (cur) items = [cur];
  }
  if (!items.length) return 'Fehler – keinen Videoclip markiert';
  let ok = 0, compound = 0;
  const failed = [];
  for (const item of items) {
    const name = item.GetName();
    if (item.Stabilize()) { ok++; continue; }
    if (hasSpeed(item)) {
      const c = tl.CreateCompoundClip([item], { name: `${name} (stab)` });
      if (c && c.Stabilize()) { ok++; compound++; continue; }
    }
    failed.push(name);
  }
  let msg = `Stabilisiert: ${ok} Clip${ok === 1 ? '' : 's'}`;
  if (compound) msg += ` (${compound} als Compound Clip)`;
  if (failed.length) msg += ` · fehlgeschlagen: ${failed.join(', ')}`;
  return msg;
}

function isVideo(item) {
  try {
    const t = item.GetTrackTypeAndIndex && item.GetTrackTypeAndIndex();
    if (t && t[0]) return t[0] === 'video';
  } catch (e) {}
  return true;
}

function hasSpeed(item) {
  try {
    const s = item.GetSpeed() || {};
    return s.Percentage !== undefined && Math.abs(s.Percentage - 100) > 0.01;
  } catch (e) {
    return false;
  }
}

module.exports = {
  api, projectInfo, mediaItems, ensureBin, importInto, attachProxies, refreshClip,
  timelineCount, createFirstTimeline, stabilizeSelected,
};
