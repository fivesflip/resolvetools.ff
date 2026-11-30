#!/usr/bin/env node
// Auto-publish (developer machine only): watches this repo, and once nothing has changed for
// QUIET seconds it checks the code, bumps the patch version, commits and pushes to GitHub.
// Installed panels pick the new version up by themselves (start + every 3 h).
// Broken code is never pushed: failed checks only end up in the log and a notification.
//
//   node tools/autopublish.js          run in the foreground
//   tools/autopublish.sh install       run as LaunchAgent (starts with the Mac)
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.dirname(__dirname);
const QUIET = 60;   // seconds without changes before publishing
const LOG = path.join(os.homedir(), 'Library', 'Logs', 'EditTools', 'resolvetools-autopublish.log');
const IGNORE = /(^|\/)(\.git|\.debug|\.DS_Store|__pycache__|node_modules)(\/|$)|\.pyc$|\.part$/;
const MANIFEST = path.join(ROOT, 'manifest.xml');
const PYTHON = [path.join(os.homedir(), 'Library', 'Application Support', 'EditTools', 'venv', 'bin', 'python'),
  '/usr/bin/python3'].find(p => fs.existsSync(p));

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, line + '\n'); } catch (e) {}
}

function notify(msg) {
  try {
    execFileSync('osascript', ['-e', `display notification ${JSON.stringify(msg)} with title "Edit Tools (Resolve) Auto-Publish"`]);
  } catch (e) {}
}

function git(...args) {
  // no trim at the start: porcelain lines begin with a status column that may be a space
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\s+$/, '');
}

// Syntax checks for everything that ships. Returns a list of problems (empty = fine).
function check() {
  const problems = [];
  const files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean);
  for (const rel of files) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    try {
      if (/\.(js|jsx)$/.test(rel)) {
        new vm.Script(fs.readFileSync(file, 'utf8'), { filename: rel });
      } else if (/\.html$/.test(rel)) {
        const html = fs.readFileSync(file, 'utf8');
        for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
          new vm.Script(m[1], { filename: rel });
        }
      } else if (/\.py$/.test(rel) && PYTHON) {
        execFileSync(PYTHON, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1]).read())', file], { stdio: 'pipe' });
      } else if (/\.sh$/.test(rel)) {
        execFileSync('bash', ['-n', file], { stdio: 'pipe' });
      }
    } catch (e) {
      problems.push(`${rel}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
    }
  }
  if (!/<Version>\d+\.\d+\.\d+<\/Version>/.test(fs.readFileSync(MANIFEST, 'utf8'))) {
    problems.push('manifest.xml: <Version> fehlt');
  }
  return problems;
}

// Patch +1 in manifest.xml and package.json, unless the version was already changed by hand since the last commit.
function bump() {
  const xml = fs.readFileSync(MANIFEST, 'utf8');
  const cur = /<Version>(\d+)\.(\d+)\.(\d+)<\/Version>/.exec(xml);
  let committed = null;
  try { committed = /<Version>([\d.]+)<\/Version>/.exec(git('show', 'HEAD:manifest.xml'))[1]; } catch (e) {}
  const now = `${cur[1]}.${cur[2]}.${cur[3]}`;
  if (committed && committed !== now) return now;
  const next = `${cur[1]}.${cur[2]}.${+cur[3] + 1}`;
  fs.writeFileSync(MANIFEST, xml.replace(`<Version>${now}</Version>`, `<Version>${next}</Version>`));
  const pkg = path.join(ROOT, 'package.json');
  fs.writeFileSync(pkg, fs.readFileSync(pkg, 'utf8').replace(/"version": "[\d.]+"/, `"version": "${next}"`));
  return next;
}

let lastProblems = '';
function publish() {
  try {
    const changed = git('status', '--porcelain');
    if (!changed) return;
    const problems = check();
    if (problems.length) {
      const text = problems.join('\n  ');
      if (text !== lastProblems) {
        log('Nicht veröffentlicht, Fehler:\n  ' + text);
        notify(`Nicht veröffentlicht: ${problems[0]}`);
      }
      lastProblems = text;
      return;
    }
    lastProblems = '';
    const files = changed.split('\n').map(l => l.slice(3)).filter(f => f !== 'manifest.xml' && f !== 'package.json');
    const version = bump();
    git('add', '-A');
    git('commit', '-q', '-m', `v${version}: ${files.join(', ') || 'manifest'}`.slice(0, 200));
    git('push', '-q');
    log(`v${version} veröffentlicht (${files.join(', ')})`);
    notify(`v${version} veröffentlicht`);
  } catch (e) {
    log('Fehler: ' + String(e.stderr || e.message).trim());
    notify('Veröffentlichen fehlgeschlagen, siehe autopublish.log');
  }
}

let timer = null;
fs.watch(ROOT, { recursive: true }, (event, rel) => {
  if (!rel || IGNORE.test(rel.split(path.sep).join('/'))) return;
  clearTimeout(timer);
  timer = setTimeout(publish, QUIET * 1000);
});
log(`Beobachte ${ROOT} (veröffentlicht ${QUIET} s nach der letzten Änderung)`);
timer = setTimeout(publish, QUIET * 1000);   // pick up changes made while it wasn't running
