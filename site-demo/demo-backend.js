/*
 * Expl — GitHub Pages 静态演示后端
 * ------------------------------------------------------------------
 * GitHub Pages 只能托管静态文件，无法运行 server.js（Node HTTP 服务）。
 * 这个脚本在浏览器里模拟 server.js 的 /api/* 接口：
 *   - 虚拟文件系统由构建脚本从仓库自带的 demo-folder/ 生成（window.__EXPL_DEMO_DATA__）
 *   - 读请求直接读取内存数据；写操作（新建、重命名、复制、移动、废纸篓、标签…）
 *     在内存中生效，刷新页面即恢复初始状态
 *   - 不读写访问者电脑上的任何真实文件
 * 仅在 Pages 构建产物中加载，不进入桌面版 / Node 版。
 */
(function () {
  'use strict';

  const DATA = window.__EXPL_DEMO_DATA__ || { entries: [] };
  const HOME = '/Users/demo';
  const ROOT = '/';
  const TRASH_ROOT = '/.Trash';
  const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
  const SPECIAL_FOLDERS = {
    home: HOME,
    desktop: HOME + '/Desktop',
    documents: HOME + '/Documents',
    downloads: HOME + '/Downloads',
    pictures: HOME + '/Photos',
    music: HOME + '/Music',
    videos: HOME + '/Videos',
  };
  const DRIVES = [{
    id: 'demo', path: ROOT, name: 'Demo Disk', volumeName: 'Demo', isSystem: true,
    free: 73400320000, total: 137438953472, type: 3,
  }];

  /* ------------------------------------------------------------------ */
  /* Classification                                                      */
  /* ------------------------------------------------------------------ */

  const EXT_INFO = {
    png: ['image', 'PNG image'], jpg: ['image', 'JPEG image'], jpeg: ['image', 'JPEG image'],
    gif: ['image', 'GIF image'], webp: ['image', 'WebP image'], svg: ['image', 'SVG image'],
    bmp: ['image', 'BMP image'], ico: ['image', 'Icon'], avif: ['image', 'AVIF image'],
    txt: ['text', 'Plain text'], md: ['text', 'Markdown document'], log: ['text', 'Log file'],
    csv: ['text', 'CSV document'], tsv: ['text', 'TSV document'], json: ['text', 'JSON document'],
    xml: ['text', 'XML document'], yaml: ['text', 'YAML document'], yml: ['text', 'YAML document'],
    ini: ['text', 'Settings file'], toml: ['text', 'TOML document'], js: ['text', 'JavaScript source'],
    mjs: ['text', 'JavaScript source'], ts: ['text', 'TypeScript source'], css: ['text', 'CSS stylesheet'],
    html: ['text', 'HTML document'], htm: ['text', 'HTML document'], py: ['text', 'Python script'],
    rs: ['text', 'Rust source'], sh: ['text', 'Shell script'], bat: ['text', 'Batch file'],
    pdf: ['pdf', 'PDF document'],
    mp3: ['audio', 'MP3 audio'], wav: ['audio', 'WAV audio'], flac: ['audio', 'FLAC audio'],
    m4a: ['audio', 'MPEG-4 audio'], ogg: ['audio', 'Ogg audio'],
    mp4: ['video', 'MP4 video'], mov: ['video', 'QuickTime movie'], webm: ['video', 'WebM video'],
    mkv: ['video', 'Matroska video'],
    zip: ['archive', 'ZIP archive'], rar: ['archive', 'RAR archive'], '7z': ['archive', '7-Zip archive'],
    tar: ['archive', 'Tar archive'], gz: ['archive', 'Gzip archive'],
    doc: ['doc', 'Microsoft Word document'], docx: ['doc', 'Microsoft Word document'],
    xls: ['sheet', 'Microsoft Excel spreadsheet'], xlsx: ['sheet', 'Microsoft Excel spreadsheet'],
    ppt: ['slide', 'Microsoft PowerPoint presentation'], pptx: ['slide', 'Microsoft PowerPoint presentation'],
    exe: ['app', 'Application'], ttf: ['font', 'TrueType font'], otf: ['font', 'OpenType font'],
    woff: ['font', 'Web font'], woff2: ['font', 'Web font'],
  };

  function classify(name, isDir) {
    if (isDir) return { category: 'folder', kind: 'Folder', ext: '' };
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    const known = EXT_INFO[ext];
    if (known) return { category: known[0], kind: known[1], ext };
    return { category: 'other', kind: ext ? `${ext.toUpperCase()} file` : 'Document', ext };
  }

  const MIME = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
    json: 'application/json; charset=utf-8', js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', pdf: 'application/pdf',
  };

  /* ------------------------------------------------------------------ */
  /* Virtual file system                                                 */
  /* ------------------------------------------------------------------ */

  /** path -> node { path, name, dir, size, mtime, text?, rawRel?, trash? } */
  const nodes = new Map();
  let clock = Date.now();

  function tick() { clock += 1; return clock; }
  function parentOf(p) { if (p === ROOT) return null; const i = p.lastIndexOf('/'); return i <= 0 ? ROOT : p.slice(0, i); }
  function baseName(p) { return p === ROOT ? ROOT : p.slice(p.lastIndexOf('/') + 1); }
  function joinPath(dir, name) { return dir === ROOT ? '/' + name : dir + '/' + name; }

  function makeDir(p, mtime) {
    const existing = nodes.get(p);
    if (existing) return existing;
    const parent = parentOf(p);
    if (parent && !nodes.has(parent)) makeDir(parent, mtime);
    const node = { path: p, name: baseName(p), dir: true, size: 0, mtime: mtime || tick() };
    nodes.set(p, node);
    return node;
  }

  function seedFileSystem() {
    makeDir(ROOT, tick() - 1000);
    makeDir('/Users', tick() - 900);
    makeDir(HOME, tick() - 800);
    for (const name of ['Desktop', 'Downloads', 'Music', 'Videos']) makeDir(joinPath(HOME, name), tick() - 700);
    for (const e of DATA.entries) {
      const p = joinPath(HOME, e.path);
      if (e.dir) {
        makeDir(p, tick());
      } else {
        const parent = parentOf(p);
        if (!nodes.has(parent)) makeDir(parent, tick());
        nodes.set(p, {
          path: p, name: baseName(p), dir: false, size: Number(e.size) || 0,
          mtime: Number(e.mtime) || tick(), text: typeof e.text === 'string' ? e.text : null,
          rawRel: e.raw || null,
        });
      }
    }
    /* 一个隐藏示例文件，方便演示 Shift+Cmd+. 显示隐藏文件 */
    const hidden = joinPath(HOME, '.demo-hidden');
    nodes.set(hidden, { path: hidden, name: '.demo-hidden', dir: false, size: 20, mtime: tick(), text: 'hidden demo file\n', rawRel: null });
  }
  seedFileSystem();

  let tags = {};
  function seedTags() {
    tags = {};
    tags[joinPath(HOME, 'Documents/notes.txt')] = ['blue'];
    tags[joinPath(HOME, 'README.md')] = ['purple'];
    tags[joinPath(HOME, 'Photos/forest.png')] = ['green'];
    tags[joinPath(HOME, 'Projects/Alpha')] = ['orange'];
  }
  seedTags();

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */

  class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  function fail(status, message) { throw new HttpError(status, message); }

  function normalizePath(raw) {
    let s = String(raw || '').replace(/\\/g, '/').trim();
    if (!s) return HOME;
    if (!s.startsWith('/')) s = '/' + s;
    const parts = [];
    for (const seg of s.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { parts.pop(); continue; }
      parts.push(seg);
    }
    return '/' + parts.join('/');
  }

  function childrenOf(dir) {
    const out = [];
    for (const node of nodes.values()) {
      if (node.path === dir) continue;
      if (parentOf(node.path) !== dir) continue;
      if (node.path === TRASH_ROOT || node.path.startsWith(TRASH_ROOT + '/')) continue;
      out.push(node);
    }
    return out;
  }

  function subtree(p) {
    const out = [];
    const prefix = p + '/';
    for (const node of nodes.values()) {
      if (node.path === p || node.path.startsWith(prefix)) out.push(node);
    }
    return out.sort((a, b) => a.path.length - b.path.length);
  }

  function exists(p) { return nodes.has(p); }

  function validateName(rawName) {
    if (typeof rawName !== 'string') fail(400, 'The name is invalid.');
    const name = rawName.trim();
    if (!name) fail(400, 'The name can’t be empty.');
    if (name === '.' || name === '..') fail(400, 'That name is reserved. Please choose another name.');
    if (name.length > 255) fail(400, 'The name is too long.');
    if (/[\\/\0]/.test(name)) fail(400, 'The name can’t contain “/” or “\\”.');
    return name;
  }

  function uniqueNumberedName(dir, name, isDir) {
    if (!exists(joinPath(dir, name))) return name;
    const dot = isDir ? -1 : name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot) : '';
    const base = ext ? name.slice(0, -ext.length) : name;
    let n = 2;
    let candidate;
    do { candidate = `${base} ${n}${ext}`; n += 1; } while (exists(joinPath(dir, candidate)));
    return candidate;
  }

  function uniqueCopyName(dir, name, isDir, { alwaysCopy = false } = {}) {
    const dot = isDir ? -1 : name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot) : '';
    const base = ext ? name.slice(0, -ext.length) : name;
    if (!alwaysCopy && !exists(joinPath(dir, name))) return name;
    let candidate = `${base} copy${ext}`;
    let n = 2;
    while (exists(joinPath(dir, candidate))) { candidate = `${base} copy ${n}${ext}`; n += 1; }
    return candidate;
  }

  function movePath(src, dst) {
    const list = subtree(src);
    for (const node of list) nodes.delete(node.path);
    for (const node of list) {
      const suffix = node.path.slice(src.length);
      const nextPath = dst + suffix;
      node.path = nextPath;
      node.name = baseName(nextPath);
      nodes.set(nextPath, node);
    }
    return dst;
  }

  function removePath(p) {
    for (const node of subtree(p)) nodes.delete(node.path);
  }

  function copySubtree(src, dst) {
    for (const node of subtree(src)) {
      const suffix = node.path.slice(src.length);
      const nextPath = dst + suffix;
      const copy = { ...node, path: nextPath, name: baseName(nextPath), mtime: tick() };
      if (node.trash) delete copy.trash;
      nodes.set(nextPath, copy);
    }
  }

  function isSameOrInside(child, parent) {
    return child === parent || child.startsWith(parent + '/');
  }

  function remapTagPrefix(oldPath, newPath, { copy = false } = {}) {
    const out = { ...tags };
    for (const key of Object.keys(tags)) {
      if (!isSameOrInside(key, oldPath)) continue;
      const suffix = key.slice(oldPath.length);
      const nk = newPath + suffix;
      if (!copy) {
        if (nk === key) continue;
        delete out[key];
      }
      out[nk] = Array.from(new Set([...(out[nk] || []), ...tags[key]]));
    }
    tags = out;
  }

  function extractTags(p) {
    const out = { ...tags };
    const snapshot = [];
    for (const key of Object.keys(tags)) {
      if (isSameOrInside(key, p)) {
        snapshot.push({ suffix: key.slice(p.length), tags: tags[key] });
        delete out[key];
      }
    }
    tags = out;
    return snapshot;
  }

  function applyTagSnapshot(p, snapshot) {
    for (const entry of snapshot || []) {
      const key = p + entry.suffix;
      tags[key] = Array.from(new Set([...(tags[key] || []), ...entry.tags]));
    }
  }

  function specialFor(p) {
    for (const [key, value] of Object.entries(SPECIAL_FOLDERS)) {
      if (value === p) return key;
    }
    return null;
  }

  function buildItem(node) {
    if (node.trash) {
      /* 废纸篓条目的物理路径是 /.Trash/<id>__<name>，但展示名仍是原文件名（与 server.js 一致） */
      const item = buildItem({ ...node, name: node.trash.name, trash: null });
      item.path = node.path;
      item.originalPath = node.trash.originalPath;
      item.deletedAt = node.trash.deletedAt;
      item.trashId = node.trash.id;
      return item;
    }
    const info = classify(node.name, node.dir);
    const item = {
      name: node.name,
      path: node.path,
      isDirectory: !!node.dir,
      isSymlink: false,
      size: node.dir ? 0 : Number(node.size) || 0,
      mtime: node.mtime || 0,
      btime: node.mtime || 0,
      ext: info.ext,
      kind: info.kind,
      category: info.category,
      hidden: node.name.startsWith('.'),
      isImage: info.category === 'image',
      isText: info.category === 'text',
      isPdf: info.category === 'pdf',
      isAudio: info.category === 'audio',
      isVideo: info.category === 'video',
    };
    if (node.dir) {
      const special = specialFor(node.path);
      if (special) item.special = special;
    }
    return item;
  }

  function requireNode(p) {
    const node = nodes.get(normalizePath(p));
    if (!node) fail(404, `“${baseName(p)}” can’t be found.`);
    return node;
  }

  function folderSize(dir) {
    let size = 0; let files = 0; let folders = 0;
    for (const node of subtree(dir)) {
      if (node.path === dir) continue;
      if (node.dir) folders += 1;
      else { files += 1; size += Number(node.size) || 0; }
    }
    return { size, files, folders, partial: false };
  }

  function trashEntries() {
    return Array.from(nodes.values())
      .filter((n) => n.trash && parentOf(n.path) === TRASH_ROOT)
      .sort((a, b) => b.trash.deletedAt - a.trash.deletedAt);
  }

  function infoPayload() {
    return {
      platform: 'linux',
      sep: '/',
      home: HOME,
      username: 'demo',
      hostname: 'github.io',
      node: 'static demo',
      runtime: 'GitHub Pages static demo',
      favorites: [
        { key: 'desktop', label: 'Desktop', glyph: 'desktop', icon: 'folder-desktop', path: SPECIAL_FOLDERS.desktop },
        { key: 'documents', label: 'Documents', glyph: 'documents', icon: 'folder-documents', path: SPECIAL_FOLDERS.documents },
        { key: 'downloads', label: 'Downloads', glyph: 'downloads', icon: 'folder-downloads', path: SPECIAL_FOLDERS.downloads },
        { key: 'home', label: 'demo', glyph: 'home', icon: 'folder-home', path: HOME },
        { key: 'pictures', label: 'Pictures', glyph: 'photos', icon: 'folder-pictures', path: SPECIAL_FOLDERS.pictures },
        { key: 'music', label: 'Music', glyph: 'music', icon: 'folder-music', path: SPECIAL_FOLDERS.music },
        { key: 'videos', label: 'Videos', glyph: 'videos', icon: 'folder-videos', path: SPECIAL_FOLDERS.videos },
      ],
      specialFolders: { ...SPECIAL_FOLDERS },
      drives: DRIVES.map((d) => ({ ...d })),
      trashCount: trashEntries().length,
    };
  }

  /* ------------------------------------------------------------------ */
  /* API handlers (mirrors server.js)                                    */
  /* ------------------------------------------------------------------ */

  const GET = {
    '/api/health': () => ({ ok: true, name: 'Expl Demo (static)' }),

    '/api/info': () => infoPayload(),

    '/api/list': (q) => {
      const dir = normalizePath(q.get('path'));
      const node = nodes.get(dir);
      if (!node) fail(404, `The folder “${baseName(dir) || dir}” can’t be found.`);
      if (!node.dir) fail(400, `“${baseName(dir)}” is not a folder.`);
      const isDriveRoot = dir === ROOT;
      const drive = isDriveRoot ? DRIVES[0] : null;
      return {
        path: dir,
        parent: isDriveRoot ? null : parentOf(dir),
        name: isDriveRoot ? drive.name : node.name,
        isDriveRoot,
        driveId: drive ? drive.id : null,
        items: childrenOf(dir).map(buildItem),
        free: drive ? drive.free : DRIVES[0].free,
        total: drive ? drive.total : DRIVES[0].total,
        root: ROOT,
      };
    },

    '/api/item': (q) => {
      const node = requireNode(q.get('path'));
      const item = buildItem(node);
      const folderStats = node.dir && q.get('size') === '1' ? folderSize(node.path) : null;
      return { item, folderStats };
    },

    '/api/text': (q) => {
      const node = requireNode(q.get('path'));
      if (node.dir) fail(400, 'Folders can’t be read as text.');
      const max = Math.min(Math.max(Number(q.get('max')) || 256 * 1024, 1024), 512 * 1024);
      const full = node.text == null ? '' : String(node.text);
      return { text: full.slice(0, max), truncated: full.length > max, size: Number(node.size) || full.length };
    },

    '/api/raw': (q) => {
      const node = requireNode(q.get('path'));
      const ext = classify(node.name, false).ext;
      if (node.text == null) fail(415, 'This file has no preview content in the static demo.');
      return new Response(node.text, {
        status: 200,
        headers: { 'Content-Type': MIME[ext] || 'text/plain; charset=utf-8' },
      });
    },

    '/api/search': (q) => {
      const base = normalizePath(q.get('path'));
      const query = (q.get('q') || '').trim();
      const includeHidden = q.get('hidden') === '1';
      if (!query) return { items: [], truncated: false, base, query };
      const needle = query.toLowerCase();
      const results = [];
      const MAX_VISITED = 9000;
      const LIMIT = 200;
      let visited = 0;
      let truncated = false;
      const queue = [base];
      while (queue.length) {
        const dir = queue.shift();
        for (const node of childrenOf(dir)) {
          visited += 1;
          if (visited > MAX_VISITED || results.length >= LIMIT) { truncated = true; break; }
          if (node.dir) queue.push(node.path);
          if (node.name.startsWith('.') && !includeHidden) continue;
          if (!node.name.toLowerCase().includes(needle)) continue;
          const item = buildItem(node);
          item.searchBase = base;
          results.push(item);
          if (results.length >= LIMIT) { truncated = true; break; }
        }
      }
      results.sort((a, b) => {
        const an = a.name.toLowerCase();
        const bn = b.name.toLowerCase();
        const ap = an.startsWith(needle) ? 0 : 1;
        const bp = bn.startsWith(needle) ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return an.localeCompare(bn, undefined, { numeric: true, sensitivity: 'base' });
      });
      return { items: results, truncated, base, query };
    },

    '/api/tags': () => ({ tags: { ...tags } }),

    '/api/tag-files': (q) => {
      const tag = q.get('tag');
      if (!TAG_COLORS.includes(tag)) fail(400, 'Unknown tag.');
      const items = [];
      for (const [p, list] of Object.entries(tags)) {
        if (!list.includes(tag)) continue;
        const node = nodes.get(p);
        if (node) items.push(buildItem(node));
      }
      return { items, tag };
    },

    '/api/trash': () => ({ items: trashEntries().map(buildItem) }),
  };

  const POST = {
    '/api/mkdir': (b) => {
      const parent = normalizePath(b.parent);
      const parentNode = nodes.get(parent);
      if (!parentNode || !parentNode.dir) fail(400, 'The destination isn’t a folder.');
      let name;
      if (b.name) {
        name = validateName(b.name);
        if (exists(joinPath(parent, name))) fail(409, `The name “${name}” is already taken. Please choose a different name.`);
      } else {
        name = uniqueNumberedName(parent, 'untitled folder', true);
      }
      const target = joinPath(parent, name);
      makeDir(target, tick());
      return { path: target, name };
    },

    '/api/rename': (b) => {
      const src = normalizePath(b.path);
      const node = requireNode(src);
      if (src === ROOT || src === HOME) fail(400, 'This item can’t be renamed.');
      const name = validateName(b.newName);
      const dir = parentOf(src);
      const target = joinPath(dir, name);
      if (target === src) return { path: src, name, tags: { ...tags } };
      if (exists(target)) fail(409, `The name “${name}” is already taken. Please choose a different name.`);
      movePath(src, target);
      remapTagPrefix(src, target);
      return { path: target, name, tags: { ...tags } };
    },

    '/api/duplicate': (b) => {
      const sources = Array.isArray(b.paths) ? b.paths : [b.path];
      const results = [];
      for (const raw of sources) {
        const src = normalizePath(raw);
        const node = requireNode(src);
        const dir = parentOf(src);
        const newName = uniqueCopyName(dir, node.name, node.dir, { alwaysCopy: true });
        const dest = joinPath(dir, newName);
        copySubtree(src, dest);
        remapTagPrefix(src, dest, { copy: true });
        results.push({ from: src, to: dest });
      }
      return { results, tags: { ...tags } };
    },

    '/api/paste': (b) => {
      const destDir = normalizePath(b.destDir);
      const destNode = nodes.get(destDir);
      if (!destNode || !destNode.dir) fail(400, 'The destination isn’t a folder.');
      const mode = b.mode === 'cut' ? 'cut' : 'copy';
      const sources = Array.isArray(b.sources) ? b.sources : [];
      const results = [];
      for (const raw of sources) {
        const src = normalizePath(raw);
        const node = nodes.get(src);
        if (!node) fail(404, `“${baseName(src)}” can’t be found.`);
        const name = node.name;
        if (node.dir && isSameOrInside(destDir, src)) {
          fail(400, `You can’t ${mode === 'copy' ? 'copy' : 'move'} “${name}” into itself.`);
        }
        if (mode === 'cut' && parentOf(src) === destDir) {
          results.push({ from: src, to: src, mode, skipped: true });
          continue;
        }
        if (mode === 'copy') {
          const newName = uniqueCopyName(destDir, name, node.dir);
          const dest = joinPath(destDir, newName);
          copySubtree(src, dest);
          remapTagPrefix(src, dest, { copy: true });
          results.push({ from: src, to: dest, mode });
        } else {
          let dest = joinPath(destDir, name);
          if (exists(dest)) dest = joinPath(destDir, uniqueNumberedName(destDir, name, node.dir));
          movePath(src, dest);
          remapTagPrefix(src, dest);
          results.push({ from: src, to: dest, mode });
        }
      }
      return { results, tags: { ...tags } };
    },

    '/api/move-back': (b) => {
      const pairs = Array.isArray(b.pairs) ? b.pairs : [];
      const results = [];
      for (const pair of pairs) {
        const from = normalizePath(pair.from);
        const wanted = normalizePath(pair.to);
        if (!exists(from)) continue;
        const dir = parentOf(wanted);
        if (!dir || !exists(dir)) continue;
        const node = nodes.get(from);
        const name = uniqueNumberedName(dir, baseName(wanted), node.dir);
        const dest = joinPath(dir, name);
        movePath(from, dest);
        remapTagPrefix(from, dest);
        results.push({ from, to: dest });
      }
      return { results, tags: { ...tags } };
    },

    '/api/trash': (b) => {
      const paths = Array.isArray(b.paths) ? b.paths : [b.path];
      const entries = [];
      let counter = 0;
      for (const raw of paths) {
        const p = normalizePath(raw);
        const node = nodes.get(p);
        if (!node) fail(404, `“${baseName(p)}” can’t be found.`);
        if (p === ROOT || p === HOME) fail(400, `“${baseName(p)}” can’t be moved to the Trash.`);
        const id = `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const originalName = node.name;
        const trashedPath = `${TRASH_ROOT}/${id}__${originalName}`;
        if (!nodes.has(TRASH_ROOT)) makeDir(TRASH_ROOT, tick());
        const snapshot = extractTags(p);
        const trashedAt = Date.now();
        movePath(p, trashedPath);
        const trashed = nodes.get(trashedPath);
        trashed.trash = { id, originalPath: p, name: originalName, deletedAt: trashedAt, tagSnapshot: snapshot };
        entries.push(buildItem(trashed));
        counter += 1;
      }
      return { entries, tags: { ...tags } };
    },

    '/api/restore': (b) => {
      const ids = Array.isArray(b.ids) ? b.ids : [b.id];
      const restored = [];
      for (const id of ids) {
        const node = Array.from(nodes.values()).find((n) => n.trash && n.trash.id === id);
        if (!node) continue;
        const meta = node.trash;
        const src = node.path;
        let dir = parentOf(meta.originalPath);
        if (!dir || !nodes.has(dir)) dir = HOME;
        const name = uniqueNumberedName(dir, meta.name, node.dir);
        const target = joinPath(dir, name);
        delete node.trash;
        movePath(src, target);
        applyTagSnapshot(target, meta.tagSnapshot);
        restored.push({ id, from: src, to: target, name, originalPath: meta.originalPath });
      }
      return { restored, tags: { ...tags } };
    },

    '/api/trash/delete': (b) => {
      const ids = new Set(Array.isArray(b.ids) ? b.ids : [b.id]);
      for (const node of Array.from(nodes.values())) {
        if (node.trash && ids.has(node.trash.id) && parentOf(node.path) === TRASH_ROOT) removePath(node.path);
      }
      return { ok: true };
    },

    '/api/trash/empty': () => {
      for (const node of Array.from(nodes.values())) {
        if (node.trash && parentOf(node.path) === TRASH_ROOT) removePath(node.path);
      }
      return { ok: true };
    },

    '/api/tags': (b) => {
      const tag = b.tag;
      if (!TAG_COLORS.includes(tag)) fail(400, 'Unknown tag.');
      const paths = Array.isArray(b.paths) ? b.paths : [b.path];
      const add = b.add !== false;
      for (const raw of paths) {
        const p = normalizePath(raw);
        const existingKey = Object.keys(tags).find((k) => k === p);
        let list = existingKey ? [...tags[existingKey]] : [];
        if (add) list = Array.from(new Set([...list, tag]));
        else list = list.filter((t) => t !== tag);
        if (existingKey && existingKey !== p) delete tags[existingKey];
        if (list.length) tags[p] = list;
        else if (existingKey) delete tags[existingKey];
        else delete tags[p];
      }
      return { tags: { ...tags } };
    },

    '/api/open': () => { fail(400, 'The static demo can’t open files with desktop apps.'); },
    '/api/reveal': () => { fail(400, 'The static demo can’t reveal files in a system file manager.'); },

    '/api/watch': () => ({ ok: true }),
    '/api/jobs/start': () => fail(400, 'Background jobs aren’t available in the static demo.'),
    '/api/jobs/cancel': () => ({ ok: true }),
    '/api/jobs/pause': () => ({ ok: true }),
    '/api/jobs/resume': () => ({ ok: true }),
  };

  function jsonResponse(status, data) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  function handle(route, method, url, body) {
    try {
      if (method === 'GET') {
        const fn = GET[route];
        if (!fn) return jsonResponse(404, { error: 'Unknown API endpoint.' });
        const out = fn(url.searchParams);
        if (out instanceof Response) return out;
        return jsonResponse(200, out);
      }
      if (method === 'POST') {
        const fn = POST[route];
        if (!fn) return jsonResponse(404, { error: 'Unknown API endpoint.' });
        return jsonResponse(200, fn(body || {}));
      }
      return jsonResponse(405, { error: 'Method not allowed.' });
    } catch (err) {
      if (err instanceof HttpError) return jsonResponse(err.status, { error: err.message });
      return jsonResponse(500, { error: (err && err.message) || 'The operation couldn’t be completed.' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* fetch interceptor                                                   */
  /* ------------------------------------------------------------------ */

  const nativeFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function demoFetch(input, init) {
    try {
      const rawUrl = typeof input === 'string' ? input : (input && input.url) || String(input);
      const u = new URL(rawUrl, window.location.href);
      const idx = u.pathname.lastIndexOf('/api/');
      if (idx !== -1 && u.origin === window.location.origin) {
        const route = u.pathname.slice(idx);
        const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        let body = null;
        if (init && typeof init.body === 'string') {
          try { body = JSON.parse(init.body); } catch { body = null; }
        }
        return Promise.resolve(handle(route, method, u, body));
      }
    } catch (err) {
      return Promise.resolve(jsonResponse(500, { error: (err && err.message) || 'Demo backend error.' }));
    }
    if (nativeFetch) return nativeFetch(input, init);
    return Promise.reject(new Error('fetch is not available'));
  };

  /* ------------------------------------------------------------------ */
  /* Raw file URLs for <img>/<video>/<audio>/pdf.js                      */
  /* ------------------------------------------------------------------ */

  function encodeRel(rel) {
    return rel.split('/').map(encodeURIComponent).join('/');
  }

  window.__EXPL_DEMO__ = {
    rawUrl(item) {
      const node = nodes.get(item && item.path);
      if (node && node.rawRel) {
        return `demo-files/${encodeRel(node.rawRel)}?v=${Math.floor((item.mtime || 0))}`;
      }
      if (node && !node.dir) return `api/raw?path=${encodeURIComponent(node.path)}`;
      return '';
    },
    /* 调试用：在控制台查看虚拟文件系统 */
    nodes,
    get tags() { return { ...tags }; },
  };
})();