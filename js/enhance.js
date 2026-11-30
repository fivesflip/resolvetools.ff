// Interview Enhance: runs tools/enhance.py (DeepFilterNet) on files imported from 03_Audio/Interview
// (plain Node, also runnable outside Resolve for testing).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.dirname(__dirname);
const TOOL = path.join(ROOT, 'tools', 'enhance.py');
const PYTHON = path.join(os.homedir(), 'Library', 'Application Support', 'EditTools', 'venv', 'bin', 'python');
// "Interview", "Interviews", also numbered like "01_Interview"; any subfolder depth
const INTERVIEW = /^03_Audio\/((?:\d+[_ -]*)?Interviews?)(\/|$)/i;
// Results of this tool and Adobe Podcast exports ("…-esv2-34p-bg-10p-music-10p.wav")
const ALREADY_ENHANCED = /(_enhanced|-esv\d+-)/i;
const OUT_DIR = 'Enhanced';
const SPEECH = new Set(['wav', 'mp3', 'aif', 'aiff', 'm4a', 'aac', 'flac', 'mp4', 'mov', 'mxf', 'mts', 'm4v']);
const ENV = Object.assign({}, process.env, {
  PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:' + (process.env.PATH || ''),
});

// Bin path as used by Footage Sync, e.g. "03_Audio/Interviews/Tag 1/Anna". Our own results don't count.
function isInterview(bin) {
  return INTERVIEW.test(bin) && !bin.split('/').includes(OUT_DIR);
}

function isSpeechFile(file) {
  return SPEECH.has(path.extname(file).slice(1).toLowerCase()) && !ALREADY_ENHANCED.test(path.basename(file));
}

// Results go to <interview folder>/Enhanced with the same subfolders, so recorder files with
// identical names from different days (ZOOM0001.WAV …) don't collide.
function outputFor(root, file) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const m = rel.match(INTERVIEW);
  const top = m ? m[1] : 'Interview';
  const sub = m ? path.dirname(rel.slice(m[0].length)) : '.';
  return path.join(root, '03_Audio', top, OUT_DIR, sub, path.basename(file, path.extname(file)) + '_enhanced.wav');
}

function enhance(file, out, strength, background, loudness) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(PYTHON)) return reject(new Error(`Python-Umgebung fehlt (${PYTHON})`));
    execFile(PYTHON, [TOOL, file, out, '--strength', String(strength), '--background', String(background),
      '--loudness', String(loudness)],
      { env: ENV, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => err
        ? reject(new Error(stderr.trim().split('\n').filter(l => !l.startsWith('fatal:')).pop() || err.message))
        : resolve(stdout.trim()));
  });
}

module.exports = { isInterview, isSpeechFile, outputFor, enhance };
