'use strict';

/*
 * Mac Finder Clone — local file-system server
 * Zero dependencies. Node.js >= 18.
 */

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const PUBLIC_DIR = path.join(__dirname, 'public');
const HOME = os.homedir();
const USERNAME = (() => {
  try { return os.userInfo().username; } catch { return path.basename(HOME); }
})();

const APP_DIR = process.env.FINDER_DATA_DIR
  ? path.resolve(process.env.FINDER_DATA_DIR)
  : path.join(HOME, '.macfinder');
const TRASH_DIR = path.join(APP_DIR, 'Trash');
const TRASH_INDEX = path.join(APP_DIR, 'trash.json');
const TAGS_FILE = path.join(APP_DIR, 'tags.json');

const PORT_START = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';
const NO_OPEN = process.argv.includes('--no-open') || process.env.NO_OPEN === '1';

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function fsPath(p) {
  if (IS_WIN && p.length > 230 && !p.startsWith('\\\\?\\')) {
    return '\\\\?\\' + path.resolve(p);
  }
  return p;
}

function normalizePath(p) {
  if (typeof p !== 'string' || !p.trim()) fail(400, 'A path is required.');
  if (p.includes('\0')) fail(400, 'Invalid path.');
  if (!path.isAbsolute(p)) fail(400, 'Path must be absolute.');
  return path.resolve(p);
}

function isRoot(p) {
  return path.resolve(p) === path.parse(path.resolve(p)).root;
}

function isSameOrInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function exists(p) {
  try {
    await fsp.access(fsPath(p));
    return true;
  } catch {
    return false;
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch {
        results[i] = undefined;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function validateName(rawName) {
  if (typeof rawName !== 'string') fail(400, 'The name is invalid.');
  let name = rawName.trim();
  if (!name) fail(400, 'The name can’t be empty.');
  if (name === '.' || name === '..') fail(400, 'That name is reserved. Please choose another name.');
  if (name.length > 255) fail(400, 'The name is too long.');
  if (/[\\/\0]/.test(name)) fail(400, 'The name can’t contain “/” or “\\”.');
  if (IS_WIN) {
    if (/[<>:"|?*\x00-\x1f]/.test(name)) {
      fail(400, 'The name can’t contain any of these characters: : * ? " < > |');
    }
    if (/[. ]$/.test(name)) fail(400, 'Names can’t end with a period or a space.');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) {
      fail(400, 'That name is reserved by the system. Please choose another name.');
    }
  }
  return name;
}

async function uniqueNumberedName(dir, name, isDir) {
  if (!(await exists(path.join(dir, name)))) return name;
  const ext = isDir ? '' : path.extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  let n = 2;
  let candidate;
  do {
    candidate = `${base} ${n}${ext}`;
    n += 1;
  } while (await exists(path.join(dir, candidate)));
  return candidate;
}

async function uniqueCopyName(dir, name, isDir, { alwaysCopy = false } = {}) {
  const ext = isDir ? '' : path.extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  if (!alwaysCopy && !(await exists(path.join(dir, name)))) return name;
  let candidate = `${base} copy${ext}`;
  let n = 2;
  while (await exists(path.join(dir, candidate))) {
    candidate = `${base} copy ${n}${ext}`;
    n += 1;
  }
  return candidate;
}

async function movePath(src, dst) {
  try {
    await fsp.rename(fsPath(src), fsPath(dst));
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fsp.cp(fsPath(src), fsPath(dst), {
      recursive: true,
      force: false,
      errorOnExist: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
    await fsp.rm(fsPath(src), { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ */
/* File classification                                                 */
/* ------------------------------------------------------------------ */

const EXT_INFO = {
  // images
  jpg: ['image', 'JPEG image'], jpeg: ['image', 'JPEG image'], png: ['image', 'PNG image'],
  gif: ['image', 'GIF image'], webp: ['image', 'WebP image'], svg: ['image', 'SVG image'],
  bmp: ['image', 'BMP image'], ico: ['image', 'Icon'], avif: ['image', 'AVIF image'],
  tif: ['image', 'TIFF image'], tiff: ['image', 'TIFF image'], heic: ['image', 'HEIC image'],
  heif: ['image', 'HEIF image'], psd: ['image', 'Photoshop document'],
  // text / code
  txt: ['text', 'Plain text'], md: ['text', 'Markdown document'], markdown: ['text', 'Markdown document'],
  rtf: ['text', 'Rich Text document'], log: ['text', 'Log file'], csv: ['text', 'CSV document'],
  tsv: ['text', 'TSV document'], json: ['text', 'JSON document'], jsonc: ['text', 'JSON document'],
  xml: ['text', 'XML document'], yaml: ['text', 'YAML document'], yml: ['text', 'YAML document'],
  ini: ['text', 'Settings file'], cfg: ['text', 'Settings file'], conf: ['text', 'Settings file'],
  toml: ['text', 'TOML document'], js: ['text', 'JavaScript source'], mjs: ['text', 'JavaScript source'],
  cjs: ['text', 'JavaScript source'], jsx: ['text', 'React source'], ts: ['text', 'TypeScript source'],
  tsx: ['text', 'React source'], css: ['text', 'CSS stylesheet'], scss: ['text', 'Sass stylesheet'],
  less: ['text', 'Less stylesheet'], html: ['text', 'HTML document'], htm: ['text', 'HTML document'],
  vue: ['text', 'Vue component'], svelte: ['text', 'Svelte component'], py: ['text', 'Python script'],
  rb: ['text', 'Ruby script'], php: ['text', 'PHP script'], java: ['text', 'Java source'],
  c: ['text', 'C source'], h: ['text', 'C header'], cpp: ['text', 'C++ source'], cc: ['text', 'C++ source'],
  hpp: ['text', 'C++ header'], cs: ['text', 'C# source'], go: ['text', 'Go source'],
  rs: ['text', 'Rust source'], swift: ['text', 'Swift source'], kt: ['text', 'Kotlin source'],
  sh: ['text', 'Shell script'], bash: ['text', 'Shell script'], zsh: ['text', 'Shell script'],
  bat: ['text', 'Batch file'], cmd: ['text', 'Command script'], ps1: ['text', 'PowerShell script'],
  sql: ['text', 'SQL script'], r: ['text', 'R source'], lua: ['text', 'Lua script'],
  dart: ['text', 'Dart source'], srt: ['text', 'Subtitle file'], vtt: ['text', 'Subtitle file'],
  env: ['text', 'Environment file'], tex: ['text', 'LaTeX document'], properties: ['text', 'Properties file'],
  // pdf
  pdf: ['pdf', 'PDF document'],
  // audio
  mp3: ['audio', 'MP3 audio'], wav: ['audio', 'WAV audio'], flac: ['audio', 'FLAC audio'],
  aac: ['audio', 'AAC audio'], ogg: ['audio', 'Ogg audio'], m4a: ['audio', 'MPEG-4 audio'],
  wma: ['audio', 'Windows Media audio'], aiff: ['audio', 'AIFF audio'], aif: ['audio', 'AIFF audio'],
  opus: ['audio', 'Opus audio'], mid: ['audio', 'MIDI audio'], midi: ['audio', 'MIDI audio'],
  // video
  mp4: ['video', 'MP4 video'], m4v: ['video', 'MPEG-4 video'], mov: ['video', 'QuickTime movie'],
  webm: ['video', 'WebM video'], mkv: ['video', 'Matroska video'], avi: ['video', 'AVI video'],
  wmv: ['video', 'Windows Media video'], flv: ['video', 'Flash video'], mpg: ['video', 'MPEG video'],
  mpeg: ['video', 'MPEG video'], '3gp': ['video', '3GPP video'],
  // archives
  zip: ['archive', 'ZIP archive'], rar: ['archive', 'RAR archive'], '7z': ['archive', '7-Zip archive'],
  tar: ['archive', 'Tar archive'], gz: ['archive', 'Gzip archive'], tgz: ['archive', 'Gzip archive'],
  bz2: ['archive', 'Bzip2 archive'], xz: ['archive', 'XZ archive'], zst: ['archive', 'Zstandard archive'],
  iso: ['archive', 'Disc image'], dmg: ['archive', 'Disk image'], cab: ['archive', 'Cabinet archive'],
  // documents
  doc: ['doc', 'Microsoft Word document'], docx: ['doc', 'Microsoft Word document'],
  odt: ['doc', 'OpenDocument text'], pages: ['doc', 'Pages document'], wps: ['doc', 'WPS Writer document'],
  xls: ['sheet', 'Microsoft Excel spreadsheet'], xlsx: ['sheet', 'Microsoft Excel spreadsheet'],
  ods: ['sheet', 'OpenDocument spreadsheet'], numbers: ['sheet', 'Numbers spreadsheet'],
  et: ['sheet', 'WPS Spreadsheet'],
  ppt: ['slide', 'Microsoft PowerPoint presentation'], pptx: ['slide', 'Microsoft PowerPoint presentation'],
  odp: ['slide', 'OpenDocument presentation'], key: ['slide', 'Keynote presentation'],
  dps: ['slide', 'WPS Presentation'],
  // apps & fonts
  exe: ['app', 'Application'], lnk: ['app', 'Alias'], url: ['app', 'Internet shortcut'],
  msi: ['app', 'Installer package'], appref_ms: ['app', 'ClickOnce application'],
  app: ['app', 'Application'], dll: ['other', 'Windows library'],
  ttf: ['font', 'TrueType font'], otf: ['font', 'OpenType font'], woff: ['font', 'Web font'],
  woff2: ['font', 'Web font'],
};

const SPECIAL_FILENAMES = {
  makefile: ['text', 'Makefile'], dockerfile: ['text', 'Dockerfile'], license: ['text', 'License'],
  licence: ['text', 'License'], readme: ['text', 'Readme'], changelog: ['text', 'Changelog'],
  '.gitignore': ['text', 'Git ignore file'], '.gitattributes': ['text', 'Git attributes'],
  '.env': ['text', 'Environment file'], '.editorconfig': ['text', 'EditorConfig file'],
  '.npmrc': ['text', 'npm settings'], '.prettierrc': ['text', 'Prettier settings'],
  '.babelrc': ['text', 'Babel settings'], '.htaccess': ['text', 'Apache settings'],
  hosts: ['text', 'Hosts file'], robots: ['text', 'Robots file'],
};

const HIDDEN_NAMES = new Set([
  '$recycle.bin', 'system volume information', 'desktop.ini', 'thumbs.db', 'pagefile.sys',
  'hiberfil.sys', 'swapfile.sys', 'dumpstack.log', 'dumpstack.log.tmp', '$windows.~bt',
  '$windows.~ws', '$winreagent', 'config.msi', 'recovery', 'msocache',
]);

function hiddenName(name) {
  const lower = name.toLowerCase();
  return name.startsWith('.') || HIDDEN_NAMES.has(lower);
}

function classify(name, isDir) {
  if (isDir) return { category: 'folder', kind: 'Folder', ext: '' };
  const lower = name.toLowerCase();
  if (SPECIAL_FILENAMES[lower]) {
    return { category: SPECIAL_FILENAMES[lower][0], kind: SPECIAL_FILENAMES[lower][1], ext: '' };
  }
  const ext = path.extname(name).slice(1).toLowerCase();
  const known = EXT_INFO[ext];
  if (known) return { category: known[0], kind: known[1], ext };
  return { category: 'other', kind: ext ? `${ext.toUpperCase()} file` : 'Document', ext };
}

const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
  tif: 'image/tiff', tiff: 'image/tiff', pdf: 'application/pdf',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', aac: 'audio/aac', ogg: 'audio/ogg',
  m4a: 'audio/mp4', opus: 'audio/ogg', wma: 'audio/x-ms-wma', aiff: 'audio/aiff',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mkv: 'video/x-matroska', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', ogv: 'video/ogg',
  txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8', json: 'application/json; charset=utf-8',
  xml: 'application/xml; charset=utf-8', html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  gz: 'application/gzip', tar: 'application/x-tar', woff2: 'font/woff2', woff: 'font/woff',
  ttf: 'font/ttf', otf: 'font/otf',
};

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.map': 'application/json',
};

/* ------------------------------------------------------------------ */
/* System info: favorites, drives                                      */
/* ------------------------------------------------------------------ */

let sysCache = null;
let sysCacheTime = 0;

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    if (!IS_WIN) return reject(new Error('PowerShell is only available on Windows.'));
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 9000, maxBuffer: 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    );
  });
}

async function safeStatfs(p) {
  try {
    const s = await fsp.statfs(fsPath(p));
    return { free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) };
  } catch {
    return { free: 0, total: 0 };
  }
}

function driveName(id, volumeName, rootPath) {
  if (IS_WIN) {
    if (id.toUpperCase() === 'C:') return 'Macintosh HD';
    const clean = (volumeName || '').trim();
    return clean ? `${clean} (${id.toUpperCase()})` : `Local Disk (${id.toUpperCase()})`;
  }
  return volumeName || rootPath;
}

async function loadSystemInfo(force = false) {
  if (!force && sysCache && Date.now() - sysCacheTime < 15000) return sysCache;

  const profile = process.env.USERPROFILE || HOME;
  let raw = {
    desktop: path.join(profile, 'Desktop'),
    documents: path.join(profile, 'Documents'),
    downloads: path.join(profile, 'Downloads'),
    pictures: path.join(profile, 'Pictures'),
    music: path.join(profile, 'Music'),
    videos: path.join(profile, 'Videos'),
    programs: '',
    drives: [],
  };

  if (IS_WIN) {
    const script = [
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;',
      "$ErrorActionPreference='SilentlyContinue';",
      '$o=[ordered]@{',
      "desktop=[Environment]::GetFolderPath('Desktop');",
      "documents=[Environment]::GetFolderPath('MyDocuments');",
      "downloads=[IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'),'Downloads');",
      "pictures=[Environment]::GetFolderPath('MyPictures');",
      "music=[Environment]::GetFolderPath('MyMusic');",
      "videos=[Environment]::GetFolderPath('MyVideos');",
      "programs=[Environment]::GetFolderPath('Programs');",
      'drives=@(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3,4 } | ForEach-Object { [ordered]@{ id=$_.DeviceID; label=$_.VolumeName; type=$_.DriveType; size=$_.Size; free=$_.FreeSpace } })',
      '};',
      '$o | ConvertTo-Json -Depth 5 -Compress',
    ].join(' ');
    try {
      const out = await runPowerShell(script);
      const parsed = JSON.parse(out.trim());
      raw = { ...raw, ...parsed };
    } catch {
      /* fall back to environment paths below */
    }
  } else if (IS_MAC) {
    raw.desktop = path.join(HOME, 'Desktop');
    raw.documents = path.join(HOME, 'Documents');
    raw.downloads = path.join(HOME, 'Downloads');
    raw.pictures = path.join(HOME, 'Pictures');
    raw.music = path.join(HOME, 'Music');
    raw.videos = path.join(HOME, 'Movies');
    raw.programs = '/Applications';
  } else {
    raw.programs = '/usr/share/applications';
  }

  const pickDir = (...candidates) => {
    for (const c of candidates) {
      if (c && fs.existsSync(c)) {
        try {
          if (fs.statSync(c).isDirectory()) return path.resolve(c);
        } catch { /* ignore */ }
      }
    }
    return null;
  };

  const specialFolders = {
    home: pickDir(HOME),
    desktop: pickDir(raw.desktop, path.join(profile, 'Desktop')),
    documents: pickDir(raw.documents, path.join(profile, 'Documents')),
    downloads: pickDir(raw.downloads, path.join(profile, 'Downloads')),
    pictures: pickDir(raw.pictures, path.join(profile, 'Pictures')),
    music: pickDir(raw.music, path.join(profile, 'Music')),
    videos: pickDir(raw.videos, path.join(profile, 'Videos'), path.join(HOME, 'Movies')),
    applications: pickDir(raw.programs, profile === HOME ? path.join('C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs') : ''),
  };

  // Drives ----------------------------------------------------------
  let drives = [];
  if (IS_WIN) {
    const found = Array.isArray(raw.drives) ? raw.drives : (raw.drives ? [raw.drives] : []);
    for (const d of found) {
      if (!d || !d.id) continue;
      const id = String(d.id).toUpperCase();
      const root = `${id}\\`;
      if (!fs.existsSync(root)) continue;
      let free = Number(d.free) || 0;
      let total = Number(d.size) || 0;
      if (!total) {
        const s = await safeStatfs(root);
        free = s.free;
        total = s.total;
      }
      drives.push({
        id, path: root, name: driveName(id, d.label, root), volumeName: d.label || '',
        isSystem: id === 'C:', free, total, type: Number(d.type) || 3,
      });
    }
    if (!drives.length) {
      for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        const root = `${letter}:\\`;
        if (!fs.existsSync(root)) continue;
        const s = await safeStatfs(root);
        drives.push({
          id: `${letter}:`, path: root, name: driveName(`${letter}:`, '', root), volumeName: '',
          isSystem: letter === 'C:', free: s.free, total: s.total, type: 3,
        });
      }
    }
  } else {
    const rootInfo = await safeStatfs('/');
    drives.push({
      id: '/', path: '/', name: IS_MAC ? 'Macintosh HD' : 'Computer', volumeName: '',
      isSystem: true, free: rootInfo.free, total: rootInfo.total, type: 3,
    });
    if (IS_MAC) {
      try {
        for (const name of fs.readdirSync('/Volumes')) {
          const p = path.join('/Volumes', name);
          if (p === '/') continue;
          const s = await safeStatfs(p);
          drives.push({
            id: p, path: p, name, volumeName: name, isSystem: false,
            free: s.free, total: s.total, type: 2,
          });
        }
      } catch { /* ignore */ }
    }
  }

  // Favorites -------------------------------------------------------
  const favoriteDefs = [
    ['applications', 'Applications', 'apps', 'folder-applications'],
    ['desktop', 'Desktop', 'desktop', 'folder-desktop'],
    ['documents', 'Documents', 'documents', 'folder-documents'],
    ['downloads', 'Downloads', 'downloads', 'folder-downloads'],
    ['home', USERNAME, 'home', 'folder-home'],
    ['pictures', 'Pictures', 'photos', 'folder-pictures'],
    ['music', 'Music', 'music', 'folder-music'],
    ['videos', 'Videos', 'videos', 'folder-videos'],
  ];
  const favorites = [];
  for (const [key, label, glyph, icon] of favoriteDefs) {
    if (specialFolders[key]) {
      favorites.push({ key, label, glyph, icon, path: specialFolders[key] });
    }
  }

  // Trash count
  let trashCount = 0;
  try {
    const idx = await loadTrashIndex();
    for (const e of idx) {
      if (await exists(path.join(TRASH_DIR, e.trashedName))) trashCount += 1;
    }
  } catch { /* ignore */ }

  sysCache = {
    platform: process.platform,
    sep: path.sep,
    home: path.resolve(HOME),
    username: USERNAME,
    hostname: os.hostname(),
    node: process.version,
    favorites,
    specialFolders,
    drives,
    trashCount,
  };
  sysCacheTime = Date.now();
  return sysCache;
}

/* ------------------------------------------------------------------ */
/* Tags                                                                */
/* ------------------------------------------------------------------ */

const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
let tagsCache = null;

function tagKeyFor(p) {
  return IS_WIN ? p.toLowerCase() : p;
}

async function loadTags() {
  if (tagsCache) return tagsCache;
  try {
    const parsed = JSON.parse(await fsp.readFile(TAGS_FILE, 'utf8'));
    tagsCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    tagsCache = {};
  }
  return tagsCache;
}

async function saveTags(tags) {
  tagsCache = tags;
  await fsp.mkdir(APP_DIR, { recursive: true });
  await fsp.writeFile(TAGS_FILE, JSON.stringify(tags, null, 2), 'utf8');
}

function remapTagPrefix(tags, oldPath, newPath, { copy = false } = {}) {
  const out = { ...tags };
  for (const key of Object.keys(tags)) {
    if (!isSameOrInside(key, oldPath)) continue;
    const suffix = path.relative(oldPath, key);
    const nk = suffix ? path.join(newPath, suffix) : newPath;
    if (!copy) {
      if (nk === key) continue;
      if (IS_WIN && nk.toLowerCase() === key.toLowerCase()) {
        delete out[key];
        out[nk] = [...tags[key]];
        continue;
      }
      delete out[key];
    }
    out[nk] = Array.from(new Set([...(out[nk] || []), ...tags[key]]));
  }
  return out;
}

function extractTags(tags, p) {
  const out = { ...tags };
  const snapshot = [];
  for (const key of Object.keys(tags)) {
    if (isSameOrInside(key, p)) {
      snapshot.push({ suffix: path.relative(p, key), tags: tags[key] });
      delete out[key];
    }
  }
  return { tags: out, snapshot };
}

function applyTagSnapshot(tags, p, snapshot) {
  const out = { ...tags };
  for (const s of snapshot || []) {
    const key = s.suffix ? path.join(p, s.suffix) : p;
    out[key] = Array.from(new Set([...(out[key] || []), ...s.tags]));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Trash                                                               */
/* ------------------------------------------------------------------ */

let trashChain = Promise.resolve();
function withTrashLock(fn) {
  const run = trashChain.then(fn, fn);
  trashChain = run.catch(() => {});
  return run;
}

let mutationChain = Promise.resolve();
function withMutationLock(fn) {
  const run = mutationChain.then(fn, fn);
  mutationChain = run.catch(() => {});
  return run;
}

async function loadTrashIndex() {
  try {
    const parsed = JSON.parse(await fsp.readFile(TRASH_INDEX, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveTrashIndex(entries) {
  await fsp.mkdir(TRASH_DIR, { recursive: true });
  await fsp.writeFile(TRASH_INDEX, JSON.stringify(entries, null, 2), 'utf8');
}

async function trashItemsLocked(paths) {
  let tags = { ...(await loadTags()) };
  const tagChanged = { value: false };
  const entries = await loadTrashIndex();
  const created = [];
  await fsp.mkdir(TRASH_DIR, { recursive: true });
  let counter = 0;
  for (const rawPath of paths) {
    const p = normalizePath(rawPath);
    if (isRoot(p) || p === HOME || isSameOrInside(APP_DIR, p) || isSameOrInside(p, APP_DIR)) {
      fail(400, `“${path.basename(p) || p}” can’t be moved to the Trash.`);
    }
    let st;
    try {
      st = await fsp.lstat(fsPath(p));
    } catch {
      fail(404, `“${path.basename(p)}” can’t be found.`);
    }
    const name = path.basename(p);
    const isDirectory = st.isDirectory();
    const id = `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const trashedName = `${id}__${name}`;
    const trashedPath = path.join(TRASH_DIR, trashedName);
    await movePath(p, trashedPath);
    const extracted = extractTags(tags, p);
    if (extracted.snapshot.length) tagChanged.value = true;
    tags = extracted.tags;
    const entry = {
      id, trashedName, originalPath: p, name, isDirectory,
      size: Number(st.size) || 0, deletedAt: Date.now(), tagSnapshot: extracted.snapshot,
    };
    entries.push(entry);
    created.push(entry);
  }
  await saveTrashIndex(entries);
  if (tagChanged.value) await saveTags(tags);
  return { entries: created, tags };
}

async function trashListing() {
  const entries = await loadTrashIndex();
  const result = [];
  for (const e of entries) {
    const tp = path.join(TRASH_DIR, e.trashedName);
    let st;
    try {
      st = await fsp.lstat(fsPath(tp));
    } catch {
      continue;
    }
    const item = buildItem(tp, e.name, st, e.isDirectory, e.originalPath, e.deletedAt, e.id);
    item.originalPath = e.originalPath;
    item.deletedAt = e.deletedAt;
    item.trashId = e.id;
    result.push(item);
  }
  result.sort((a, b) => b.deletedAt - a.deletedAt);
  return result;
}

/* ------------------------------------------------------------------ */
/* Describing items                                                    */
/* ------------------------------------------------------------------ */

function buildItem(fullPath, name, st, isDirectory, originalPath = null, deletedAt = null, trashId = null) {
  const info = classify(name, isDirectory);
  const lower = name.toLowerCase();
  const item = {
    name,
    path: fullPath,
    isDirectory,
    isSymlink: false,
    size: isDirectory ? 0 : Number(st.size) || 0,
    mtime: st.mtimeMs || 0,
    btime: st.birthtimeMs || st.ctimeMs || st.mtimeMs || 0,
    ext: info.ext,
    kind: info.kind,
    category: info.category,
    hidden: hiddenName(name),
    isImage: info.category === 'image',
    isText: info.category === 'text',
    isPdf: info.category === 'pdf',
    isAudio: info.category === 'audio',
    isVideo: info.category === 'video',
  };
  if (originalPath) {
    item.originalPath = originalPath;
    item.deletedAt = deletedAt;
    item.trashId = trashId;
  }
  return item;
}

async function describePath(fullPath, overrideName = null) {
  const name = overrideName || path.basename(fullPath) || fullPath;
  let lstat;
  try {
    lstat = await fsp.lstat(fsPath(fullPath));
  } catch (err) {
    if (err.code === 'ENOENT') fail(404, `“${name}” can’t be found.`);
    if (err.code === 'EACCES' || err.code === 'EPERM') fail(403, `You don’t have permission to access “${name}”.`);
    fail(500, err.message);
  }
  let st = lstat;
  let isSymlink = false;
  if (lstat.isSymbolicLink()) {
    isSymlink = true;
    try {
      st = await fsp.stat(fsPath(fullPath));
    } catch {
      st = lstat;
    }
  }
  const item = buildItem(fullPath, name, st, st.isDirectory(), null, null, null);
  item.isSymlink = isSymlink;
  return item;
}

function attachSpecial(item, sysInfo) {
  if (!item.isDirectory) return item;
  const lower = IS_WIN ? item.path.toLowerCase() : item.path;
  for (const [key, p] of Object.entries(sysInfo.specialFolders)) {
    if (!p) continue;
    const target = IS_WIN ? p.toLowerCase() : p;
    if (lower === target) {
      item.special = key === 'home' ? 'home' : key;
      break;
    }
  }
  return item;
}

async function listDirectory(dir) {
  const sysInfo = await loadSystemInfo();
  let st;
  try {
    st = await fsp.stat(fsPath(dir));
  } catch (err) {
    if (err.code === 'ENOENT') fail(404, `The folder “${path.basename(dir) || dir}” can’t be found.`);
    if (err.code === 'EACCES' || err.code === 'EPERM') fail(403, `You don’t have permission to open “${path.basename(dir) || dir}”.`);
    fail(500, err.message);
  }
  if (!st.isDirectory()) fail(400, `“${path.basename(dir)}” is not a folder.`);

  let dirents;
  try {
    dirents = await fsp.readdir(fsPath(dir), { withFileTypes: true });
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') fail(403, `You don’t have permission to open “${path.basename(dir) || dir}”.`);
    fail(500, err.message);
  }

  const items = (await mapLimit(dirents, 64, async (d) => {
    const full = path.join(dir, d.name);
    let lst;
    try {
      lst = await fsp.lstat(fsPath(full));
    } catch {
      return undefined;
    }
    let target = lst;
    let isSymlink = false;
    if (lst.isSymbolicLink()) {
      isSymlink = true;
      try { target = await fsp.stat(fsPath(full)); } catch { target = lst; }
    }
    const item = buildItem(full, d.name, target, target.isDirectory());
    item.isSymlink = isSymlink;
    return attachSpecial(item, sysInfo);
  })).filter(Boolean);

  const root = path.parse(dir).root;
  const isDriveRoot = path.resolve(dir) === root;
  const drive = sysInfo.drives.find((d) => (IS_WIN ? d.path.toLowerCase() === dir.toLowerCase() : d.path === dir));
  const usage = await safeStatfs(dir);

  return {
    path: dir,
    parent: isDriveRoot ? null : path.dirname(dir),
    name: isDriveRoot ? (drive ? drive.name : path.basename(dir)) : path.basename(dir),
    isDriveRoot,
    driveId: drive ? drive.id : null,
    items,
    free: usage.free || (drive ? drive.free : 0),
    total: usage.total || (drive ? drive.total : 0),
    root,
  };
}

async function searchFiles(base, query, includeHidden) {
  const q = query.toLowerCase();
  const results = [];
  const queue = [{ dir: base, depth: 0 }];
  const skipDirs = new Set(['$recycle.bin', 'system volume information', 'node_modules', '.git', '.macfinder', 'appdata']);
  const deadline = Date.now() + 3500;
  const MAX_VISITED = 9000;
  const MAX_DEPTH = 9;
  const LIMIT = 200;
  let visited = 0;
  let truncated = false;

  while (queue.length) {
    if (Date.now() > deadline || visited > MAX_VISITED || results.length >= LIMIT) {
      truncated = true;
      break;
    }
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await fsp.readdir(fsPath(dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of entries) {
      visited += 1;
      if (visited > MAX_VISITED) { truncated = true; break; }
      const isDir = d.isDirectory();
      const lower = d.name.toLowerCase();
      const isHidden = hiddenName(d.name);
      if (isDir && !d.isSymbolicLink() && depth < MAX_DEPTH && !skipDirs.has(lower)) {
        queue.push({ dir: path.join(dir, d.name), depth: depth + 1 });
      }
      if (isHidden && !includeHidden) continue;
      if (!lower.includes(q)) continue;
      const full = path.join(dir, d.name);
      let lst;
      try { lst = await fsp.lstat(fsPath(full)); } catch { continue; }
      let target = lst;
      if (lst.isSymbolicLink()) {
        try { target = await fsp.stat(fsPath(full)); } catch { target = lst; }
      }
      const item = buildItem(full, d.name, target, target.isDirectory());
      item.isSymlink = lst.isSymbolicLink();
      item.searchBase = base;
      results.push(item);
      if (results.length >= LIMIT) { truncated = true; break; }
    }
  }

  results.sort((a, b) => {
    const an = a.name.toLowerCase();
    const bn = b.name.toLowerCase();
    const ap = an.startsWith(q) ? 0 : 1;
    const bp = bn.startsWith(q) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return an.localeCompare(bn, undefined, { numeric: true, sensitivity: 'base' });
  });
  return { items: results, truncated, base, query };
}

async function folderSize(dir, budgetMs = 2500) {
  const deadline = Date.now() + budgetMs;
  let total = 0;
  let files = 0;
  let folders = 0;
  let partial = false;
  const stack = [dir];
  while (stack.length) {
    if (Date.now() > deadline) { partial = true; break; }
    const cur = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(fsPath(cur), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of entries) {
      const full = path.join(cur, d.name);
      let lst;
      try { lst = await fsp.lstat(fsPath(full)); } catch { continue; }
      if (lst.isSymbolicLink()) continue;
      if (lst.isDirectory()) {
        folders += 1;
        stack.push(full);
      } else {
        files += 1;
        total += Number(lst.size) || 0;
      }
    }
  }
  return { size: total, files, folders, partial };
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, err) {
  const status = err && err.status ? err.status : 500;
  let message = err && err.message ? err.message : 'Something went wrong.';
  if (!err || !err.status) {
    console.error('[server]', err);
    if (err && err.code === 'EACCES') message = 'You don’t have permission to perform that operation.';
    else if (err && err.code === 'EPERM') message = 'The operation isn’t permitted.';
    else if (err && err.code === 'EBUSY') message = 'The item is in use by another program.';
    else if (err && err.code === 'ENOSPC') message = 'There isn’t enough space on the disk.';
    else if (err && err.code === 'ENOENT') message = 'The item can’t be found. It may have been moved or deleted.';
    else if (err && err.code === 'ENAMETOOLONG') message = 'The name or path is too long.';
    else if (err && err.code === 'EINVAL') message = 'The name contains characters that aren’t allowed.';
  }
  if (!res.headersSent) sendJson(res, status, { error: message });
  else res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new HttpError(413, 'Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

/* ------------------------------------------------------------------ */
/* Static files                                                        */
/* ------------------------------------------------------------------ */

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const target = path.normalize(path.join(PUBLIC_DIR, rel));
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  let st;
  try {
    st = await fsp.stat(target);
    if (!st.isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(target).toLowerCase();
  const isFont = ext === '.woff2' || ext === '.woff' || ext === '.ttf';
  res.writeHead(200, {
    'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': isFont ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(target).on('error', () => res.end()).pipe(res);
}

/* ------------------------------------------------------------------ */
/* Raw files & text preview                                            */
/* ------------------------------------------------------------------ */

async function serveRaw(req, res, url) {
  const p = normalizePath(url.searchParams.get('path'));
  const download = url.searchParams.get('download') === '1';
  let st;
  try {
    st = await fsp.stat(fsPath(p));
  } catch (err) {
    if (err.code === 'ENOENT') fail(404, 'The file can’t be found.');
    if (err.code === 'EACCES' || err.code === 'EPERM') fail(403, 'You don’t have permission to open this file.');
    throw err;
  }
  if (st.isDirectory()) fail(400, 'Folders can’t be streamed.');
  const ext = path.extname(p).slice(1).toLowerCase();
  let type = MIME[ext] || 'application/octet-stream';
  if (!download && (ext === 'html' || ext === 'htm' || ext === 'xhtml')) type = 'text/plain; charset=utf-8';
  const name = path.basename(p);
  const size = st.size;
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=0, must-revalidate',
    'Last-Modified': st.mtime.toUTCString(),
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
  };
  if (ext === 'svg' || ext === 'html' || ext === 'htm' || ext === 'xhtml') {
    headers['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  }

  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (m) {
      if (m[1] === '' && m[2] !== '') {
        const suffix = parseInt(m[2], 10);
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = m[1] === '' ? 0 : parseInt(m[1], 10);
        end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        res.end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
  }
  headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) { res.end(); return; }
  const stream = fs.createReadStream(fsPath(p), { start, end });
  stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
  stream.pipe(res);
}

async function serveText(res, url) {
  const p = normalizePath(url.searchParams.get('path'));
  let st;
  try {
    st = await fsp.stat(fsPath(p));
  } catch (err) {
    if (err.code === 'ENOENT') fail(404, 'The file can’t be found.');
    if (err.code === 'EACCES' || err.code === 'EPERM') fail(403, 'You don’t have permission to read this file.');
    throw err;
  }
  if (st.isDirectory()) fail(400, 'Folders can’t be read as text.');
  const max = Math.min(Math.max(Number(url.searchParams.get('max')) || 256 * 1024, 1024), 512 * 1024);
  const length = Math.min(st.size, max);
  const buf = Buffer.alloc(length);
  const fh = await fsp.open(fsPath(p), 'r');
  try {
    if (length > 0) await fh.read(buf, 0, length, 0);
  } finally {
    await fh.close();
  }
  let text;
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) text = buf.subarray(2).toString('utf16le');
  else text = buf.toString('utf8').replace(/^\uFEFF/, '');
  sendJson(res, 200, { text, truncated: st.size > length, size: st.size });
}

/* ------------------------------------------------------------------ */
/* Operating-system open / reveal                                      */
/* ------------------------------------------------------------------ */

function launchDetached(command, args) {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.on('error', reject);
      child.on('spawn', () => { child.unref(); resolve(); });
    } catch (err) {
      reject(err);
    }
  });
}

async function openWithDefault(p) {
  if (!(await exists(p))) fail(404, 'The item can’t be found.');
  if (IS_WIN) await launchDetached('explorer.exe', [p]);
  else if (IS_MAC) await launchDetached('open', [p]);
  else await launchDetached('xdg-open', [p]);
}

async function revealInOS(p) {
  const target = (await exists(p)) ? p : path.dirname(p);
  if (IS_WIN) await launchDetached('explorer.exe', [`/select,${target}`]);
  else if (IS_MAC) await launchDetached('open', ['-R', target]);
  else await launchDetached('xdg-open', [path.dirname(target)]);
}

/* ------------------------------------------------------------------ */
/* API handlers                                                        */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method || 'GET';

  if (method === 'GET') {
    switch (pathname) {
      case '/api/health':
        return sendJson(res, 200, { ok: true, name: 'Mac Finder Clone' });

      case '/api/info': {
        const info = await loadSystemInfo(url.searchParams.get('refresh') === '1');
        return sendJson(res, 200, info);
      }

      case '/api/list': {
        const dir = normalizePath(url.searchParams.get('path'));
        const listing = await listDirectory(dir);
        return sendJson(res, 200, listing);
      }

      case '/api/item': {
        const p = normalizePath(url.searchParams.get('path'));
        const item = attachSpecial(await describePath(p), await loadSystemInfo());
        let folderStats = null;
        if (item.isDirectory && url.searchParams.get('size') === '1') {
          folderStats = await folderSize(p);
        }
        return sendJson(res, 200, { item, folderStats });
      }

      case '/api/raw':
        return serveRaw(req, res, url);

      case '/api/text':
        return serveText(res, url);

      case '/api/search': {
        const base = normalizePath(url.searchParams.get('path'));
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return sendJson(res, 200, { items: [], truncated: false, base, query: q });
        const includeHidden = url.searchParams.get('hidden') === '1';
        const result = await searchFiles(base, q, includeHidden);
        return sendJson(res, 200, result);
      }

      case '/api/tags': {
        const tags = await loadTags();
        return sendJson(res, 200, { tags });
      }

      case '/api/tag-files': {
        const tag = url.searchParams.get('tag');
        if (!TAG_COLORS.includes(tag)) fail(400, 'Unknown tag.');
        const tags = await loadTags();
        const keys = Object.keys(tags).filter((k) => tags[k].includes(tag));
        const items = (await mapLimit(keys, 16, async (k) => {
          try {
            return await describePath(k);
          } catch {
            return undefined;
          }
        })).filter(Boolean);
        return sendJson(res, 200, { items, tag });
      }

      case '/api/trash':
        return sendJson(res, 200, { items: await trashListing() });

      default:
        fail(404, 'Unknown API endpoint.');
    }
  }

  if (method === 'POST') {
    const body = await readBody(req);
    switch (pathname) {
      case '/api/mkdir':
        return sendJson(res, 200, await withMutationLock(async () => {
          const parent = normalizePath(body.parent);
          const st = await fsp.stat(fsPath(parent));
          if (!st.isDirectory()) fail(400, 'The destination isn’t a folder.');
          let name;
          if (body.name) {
            name = validateName(body.name);
            if (await exists(path.join(parent, name))) {
              fail(409, `The name “${name}” is already taken. Please choose a different name.`);
            }
          } else {
            const base = 'untitled folder';
            name = base;
            let n = 2;
            while (await exists(path.join(parent, name))) {
              name = `${base} ${n}`;
              n += 1;
            }
          }
          const target = path.join(parent, name);
          await fsp.mkdir(fsPath(target));
          return { path: target, name };
        }));

      case '/api/rename':
        return sendJson(res, 200, await withMutationLock(async () => {
          const src = normalizePath(body.path);
          if (isRoot(src)) fail(400, 'This item can’t be renamed.');
          const name = validateName(body.newName);
          const dir = path.dirname(src);
          const target = path.join(dir, name);
          if (target === src) return { path: src, name, tags: await loadTags() };
          const sameCaseInsensitive = IS_WIN && target.toLowerCase() === src.toLowerCase();
          if (!sameCaseInsensitive && (await exists(target))) {
            fail(409, `The name “${name}” is already taken. Please choose a different name.`);
          }
          try {
            await fsp.rename(fsPath(src), fsPath(target));
          } catch (err) {
            if (sameCaseInsensitive) {
              const temp = path.join(dir, `.rename-${Date.now().toString(36)}`);
              await fsp.rename(fsPath(src), fsPath(temp));
              await fsp.rename(fsPath(temp), fsPath(target));
            } else {
              throw err;
            }
          }
          let tags = remapTagPrefix(await loadTags(), src, target);
          await saveTags(tags);
          tags = await loadTags();
          return { path: target, name, tags };
        }));

      case '/api/duplicate':
        return sendJson(res, 200, await withMutationLock(async () => {
          const sources = Array.isArray(body.paths) ? body.paths : [body.path];
          let tags = { ...(await loadTags()) };
          const results = [];
          for (const raw of sources) {
            const src = normalizePath(raw);
            let st;
            try { st = await fsp.stat(fsPath(src)); } catch { fail(404, `“${path.basename(src)}” can’t be found.`); }
            const isDir = st.isDirectory();
            const dir = path.dirname(src);
            const newName = await uniqueCopyName(dir, path.basename(src), isDir, { alwaysCopy: true });
            const dest = path.join(dir, newName);
            await fsp.cp(fsPath(src), fsPath(dest), {
              recursive: true,
              force: false,
              errorOnExist: true,
              preserveTimestamps: true,
              verbatimSymlinks: true,
            });
            tags = remapTagPrefix(tags, src, dest, { copy: true });
            results.push({ from: src, to: dest });
          }
          await saveTags(tags);
          return { results, tags };
        }));

      case '/api/paste':
        return sendJson(res, 200, await withMutationLock(async () => {
          const destDir = normalizePath(body.destDir);
          const mode = body.mode === 'cut' ? 'cut' : 'copy';
          const sources = Array.isArray(body.sources) ? body.sources : [];
          const destStat = await fsp.stat(fsPath(destDir));
          if (!destStat.isDirectory()) fail(400, 'The destination isn’t a folder.');
          let tags = { ...(await loadTags()) };
          const results = [];
          for (const raw of sources) {
            const src = normalizePath(raw);
            let st;
            try { st = await fsp.stat(fsPath(src)); } catch { fail(404, `“${path.basename(src)}” can’t be found.`); }
            const isDir = st.isDirectory();
            const base = path.basename(src);
            if (isDir && isSameOrInside(destDir, src)) {
              fail(400, `You can’t ${mode === 'copy' ? 'copy' : 'move'} “${base}” into itself.`);
            }
            if (mode === 'cut' && path.resolve(path.dirname(src)) === path.resolve(destDir)) {
              results.push({ from: src, to: src, mode, skipped: true });
              continue;
            }
            if (mode === 'copy') {
              const newName = await uniqueCopyName(destDir, base, isDir);
              const dest = path.join(destDir, newName);
              await fsp.cp(fsPath(src), fsPath(dest), {
                recursive: true,
                force: false,
                errorOnExist: true,
                preserveTimestamps: true,
                verbatimSymlinks: true,
              });
              tags = remapTagPrefix(tags, src, dest, { copy: true });
              results.push({ from: src, to: dest, mode });
            } else {
              let dest = path.join(destDir, base);
              if (await exists(dest)) {
                const newName = await uniqueNumberedName(destDir, base, isDir);
                dest = path.join(destDir, newName);
              }
              await movePath(src, dest);
              tags = remapTagPrefix(tags, src, dest);
              results.push({ from: src, to: dest, mode });
            }
          }
          await saveTags(tags);
          return { results, tags };
        }));

      case '/api/move-back':
        return sendJson(res, 200, await withMutationLock(async () => {
          const pairs = Array.isArray(body.pairs) ? body.pairs : [];
          let tags = { ...(await loadTags()) };
          const results = [];
          for (const pair of pairs) {
            const from = normalizePath(pair.from);
            const wanted = normalizePath(pair.to);
            if (!(await exists(from))) continue;
            const dir = path.dirname(wanted);
            if (!(await exists(dir))) continue;
            let st;
            try { st = await fsp.stat(fsPath(from)); } catch { continue; }
            const name = await uniqueNumberedName(dir, path.basename(wanted), st.isDirectory());
            const dest = path.join(dir, name);
            await movePath(from, dest);
            tags = remapTagPrefix(tags, from, dest);
            results.push({ from, to: dest });
          }
          await saveTags(tags);
          return { results, tags };
        }));

      case '/api/trash':
        return sendJson(res, 200, await withMutationLock(async () => {
          const paths = Array.isArray(body.paths) ? body.paths : [body.path];
          return withTrashLock(() => trashItemsLocked(paths));
        }));

      case '/api/restore':
        return sendJson(res, 200, await withMutationLock(async () => {
          const ids = Array.isArray(body.ids) ? body.ids : [body.id];
          return withTrashLock(async () => {
            let tags = { ...(await loadTags()) };
            let entries = await loadTrashIndex();
            const restored = [];
            for (const id of ids) {
              const idx = entries.findIndex((e) => e.id === id);
              if (idx === -1) continue;
              const entry = entries[idx];
              const src = path.join(TRASH_DIR, entry.trashedName);
              if (!(await exists(src))) {
                entries.splice(idx, 1);
                continue;
              }
              let dir = path.dirname(entry.originalPath);
              if (!(await exists(dir))) dir = HOME;
              const name = await uniqueNumberedName(dir, entry.name, entry.isDirectory);
              const target = path.join(dir, name);
              await movePath(src, target);
              tags = applyTagSnapshot(tags, target, entry.tagSnapshot);
              entries.splice(idx, 1);
              restored.push({ id, from: src, to: target, name, originalPath: entry.originalPath });
            }
            await saveTrashIndex(entries);
            await saveTags(tags);
            return { restored, tags };
          });
        }));

      case '/api/trash/delete':
        return sendJson(res, 200, await withMutationLock(async () => {
          const ids = new Set(Array.isArray(body.ids) ? body.ids : [body.id]);
          return withTrashLock(async () => {
            let entries = await loadTrashIndex();
            const keep = [];
            let failed = 0;
            for (const e of entries) {
              if (ids.has(e.id)) {
                try {
                  await fsp.rm(fsPath(path.join(TRASH_DIR, e.trashedName)), { recursive: true, force: true, maxRetries: 8, retryDelay: 120 });
                } catch (err) {
                  if (err.code !== 'ENOENT') { failed += 1; keep.push(e); }
                }
              } else {
                keep.push(e);
              }
            }
            entries = keep;
            await saveTrashIndex(entries);
            if (failed) fail(500, 'Some items couldn’t be deleted because they are in use. Close any app using them and try again.');
            return { ok: true };
          });
        }));

      case '/api/trash/empty':
        return sendJson(res, 200, await withMutationLock(async () => withTrashLock(async () => {
          // Delete children individually (Windows can briefly lock freshly moved folders;
          // the indexer / antivirus may hold a handle, so retry before giving up).
          await fsp.mkdir(fsPath(TRASH_DIR), { recursive: true });
          let names = [];
          try { names = await fsp.readdir(fsPath(TRASH_DIR)); } catch { names = []; }
          const failed = new Set();
          for (const name of names) {
            try {
              await fsp.rm(fsPath(path.join(TRASH_DIR, name)), { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
            } catch (err) {
              if (err.code !== 'ENOENT') {
                failed.add(name);
                console.error('[trash] could not delete', name, err.code, err.message);
              }
            }
          }
          const entries = await loadTrashIndex();
          await saveTrashIndex(entries.filter((e) => failed.has(e.trashedName)));
          if (failed.size) fail(500, 'Some items couldn’t be deleted because they are in use. Close any app using them and try again.');
          return { ok: true };
        })));

      case '/api/tags':
        return sendJson(res, 200, await withMutationLock(async () => {
          const tag = body.tag;
          if (!TAG_COLORS.includes(tag)) fail(400, 'Unknown tag.');
          const paths = Array.isArray(body.paths) ? body.paths : [body.path];
          const add = body.add !== false;
          const tags = { ...(await loadTags()) };
          for (const raw of paths) {
            const p = normalizePath(raw);
            const existingKey = Object.keys(tags).find((k) => (IS_WIN ? k.toLowerCase() === p.toLowerCase() : k === p));
            let list = existingKey ? [...tags[existingKey]] : [];
            if (add) list = Array.from(new Set([...list, tag]));
            else list = list.filter((t) => t !== tag);
            if (existingKey && existingKey !== p) delete tags[existingKey];
            if (list.length) tags[p] = list;
            else if (existingKey) delete tags[existingKey];
            else delete tags[p];
          }
          await saveTags(tags);
          return { tags };
        }));

      case '/api/open':
        await openWithDefault(normalizePath(body.path));
        return sendJson(res, 200, { ok: true });

      case '/api/reveal':
        await revealInOS(normalizePath(body.path));
        return sendJson(res, 200, { ok: true });

      default:
        fail(404, 'Unknown API endpoint.');
    }
  }

  fail(405, 'Method not allowed.');
}

/* ------------------------------------------------------------------ */
/* Server                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;

  try {
    if (pathname.startsWith('/api/')) {
      // Basic same-origin guard for state-changing requests.
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin) {
          let originHost = '';
          try { originHost = new URL(origin).host; } catch { /* ignore */ }
          if (originHost !== req.headers.host) fail(403, 'Cross-origin requests are not allowed.');
        }
        if (req.headers['x-finder-client'] !== '1') fail(403, 'Missing client header.');
      }
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, pathname);
    } else {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
    }
  } catch (err) {
    sendError(res, err);
  }
});

function openBrowser(target) {
  try {
    if (IS_WIN) {
      const child = spawn('cmd.exe', ['/c', 'start', '', target], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => {});
      child.unref();
    } else if (IS_MAC) {
      const child = spawn('open', [target], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
    } else {
      const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
    }
  } catch { /* ignore */ }
}

function listen(port, attempt = 0) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 25 && !process.env.PORT) {
      listen(port + 1, attempt + 1);
    } else {
      console.error('Could not start server:', err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const target = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${port}`;
    console.log('');
    console.log('  🗂  Mac Finder Clone is running');
    console.log(`     ${target}`);
    console.log('     Press Ctrl+C to stop.');
    console.log('');
    if (!NO_OPEN) openBrowser(target);
  });
}

process.on('SIGINT', async () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 300).unref();
});

listen(PORT_START);
