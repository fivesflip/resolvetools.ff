// Frame rate of the footage in 02_Footage, for the first timeline (plain Node, testable outside Resolve).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { scan } = require('./scan.js');

const VIDEO = new Set(['mp4', 'mov', 'mxf', 'mts', 'm2ts', 'avi', 'mkv', 'm4v']);
const FFPROBE = ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe'].find(p => fs.existsSync(p)) || 'ffprobe';
const MAX_PROBE = 20;      // enough to find the dominant frame rate on big card dumps

function probeRate(file) {
  return new Promise(resolve => {
    execFile(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate',
      '-of', 'default=nw=1:nk=1', file], { timeout: 15000 }, (err, stdout) => {
      const [num, den] = String(stdout || '').trim().split('/').map(Number);
      resolve(!err && num > 0 && den > 0 ? { num, den } : null);
    });
  });
}

// Most common frame rate among the video files in 02_Footage, or null if there are none yet.
async function footageRate(root) {
  const files = scan(root).filter(f => f.bin.startsWith('02_Footage') &&
    VIDEO.has(path.extname(f.file).slice(1).toLowerCase()));
  const counts = new Map();
  for (const f of files.slice(0, MAX_PROBE)) {
    const r = await probeRate(f.file);
    if (!r) continue;
    const key = `${r.num}/${r.den}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  if (!counts.size) return null;
  const [key, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const [num, den] = key.split('/').map(Number);
  const fps = num / den;
  return {
    num, den, count, total: files.length,
    label: Number.isInteger(fps) ? String(fps) : fps.toFixed(3).replace(/0+$/, ''),
  };
}

module.exports = { footageRate };
