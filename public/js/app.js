/* ==========================================================================
   Mac Finder Clone — client application
   ========================================================================== */

import {
  injectSprite, glyph, appIcon, fileIcon, iconIdForItem, fallbackSvg, appleLogo, calendarIcon, DOCK_APPS, setRawUrlResolver,
} from './icons.js';

/* ------------------------------------------------------------------ */
/* Tiny helpers                                                        */
/* ------------------------------------------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
const TAG_LABELS = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue', purple: 'Purple', gray: 'Gray' };
const VIEW_KEYS = ['icon', 'list', 'column', 'gallery'];
const VIEW_LABELS = { icon: 'as Icons', list: 'as List', column: 'as Columns', gallery: 'as Gallery' };
const SPECIAL_GLYPH = {
  home: 'home', desktop: 'desktop', documents: 'documents', downloads: 'downloads',
  pictures: 'photos', music: 'music', videos: 'videos', applications: 'apps',
};
const PREFS_KEY = 'macfinder.prefs.v1';
const LOCATION_KEY = 'macfinder.location.v1';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function normKey(p) { return state.info && state.info.platform === 'win32' ? String(p).toLowerCase() : String(p); }
function samePath(a, b) { return !!a && !!b && normKey(a) === normKey(b); }
function plural(n, one) { return `${n} ${n === 1 ? one : one + 's'}`; }
function isMacPlatform() { return state.info && state.info.platform === 'darwin'; }
function revealLabel() { return state.info && state.info.platform === 'win32' ? 'Reveal in File Explorer' : 'Reveal in Finder'; }

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function formatBytes(n) {
  n = Number(n) || 0;
  if (n <= 0) return 'Zero bytes';
  if (n < 1000) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let v = n / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i += 1; }
  return `${v >= 100 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function formatTime(ms) {
  const d = new Date(ms);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${ap}`;
}
function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function formatDate(ms) {
  if (!ms) return '--';
  const d = new Date(ms);
  const now = new Date();
  const t = formatTime(ms);
  if (sameDay(d, now)) return `Today at ${t}`;
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, y)) return `Yesterday at ${t}`;
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} at ${t}`;
}
function formatFullDate(ms) {
  if (!ms) return '--';
  const d = new Date(ms);
  return `${DAYS_LONG[d.getDay()]}, ${MONTHS_LONG[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} at ${formatTime(ms)}`;
}
function clockText(now) {
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()];
  let h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${wd} ${MONTHS_SHORT[now.getMonth()]} ${now.getDate()}  ${h}:${m} ${ap}`;
}

/* ------------------------------------------------------------------ */
/* Paths                                                               */
/* ------------------------------------------------------------------ */

function driveForPath(p) {
  const k = normKey(p);
  return (state.info && state.info.drives || []).find((d) => normKey(d.path) === k) || null;
}
function driveNameForPath(p) {
  const d = driveForPath(p);
  return d ? d.name : p;
}
function pathParts(abs) {
  const sep = (state.info && state.info.sep) || '\\';
  const s = String(abs || '');
  const parts = [];
  if (sep === '\\') {
    const m = /^([A-Za-z]:)[\\/]?(.*)$/.exec(s);
    if (!m) return [{ path: s, name: s }];
    const root = `${m[1]}\\`;
    parts.push({ path: root, name: driveNameForPath(root) });
    const rest = m[2].split(/[\\/]+/).filter(Boolean);
    let cur = root;
    for (const seg of rest) {
      cur = cur.endsWith('\\') ? cur + seg : `${cur}\\${seg}`;
      parts.push({ path: cur, name: seg });
    }
    return parts;
  }
  parts.push({ path: '/', name: isMacPlatform() ? 'Macintosh HD' : 'Computer' });
  let cur = '';
  for (const seg of s.split('/').filter(Boolean)) {
    cur += `/${seg}`;
    parts.push({ path: cur, name: seg });
  }
  return parts;
}
function specialForPath(p) {
  const sf = (state.info && state.info.specialFolders) || {};
  for (const [k, v] of Object.entries(sf)) if (v && samePath(v, p)) return k;
  return null;
}
function parentDirOf(p) {
  const parts = pathParts(p);
  if (parts.length <= 1) return null;
  return parts[parts.length - 2].path;
}
function joinPath(dir, name) {
  const sep = (state.info && state.info.sep) || '\\';
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
}
function isSameOrInside(child, parent) {
  const c = normKey(child);
  let p = normKey(parent);
  if (c === p) return true;
  const sep = (state.info && state.info.sep) || '\\';
  if (!p.endsWith(sep)) p += sep;
  return c.startsWith(p);
}

/* ------------------------------------------------------------------ */
/* Persistent preferences                                              */
/* ------------------------------------------------------------------ */

const DEFAULT_PREFS = {
  theme: 'auto', view: 'icon', sortKey: 'name', sortDir: 'asc', showHidden: false,
  showPathbar: true, showSidebar: true, sidebarWidth: 222, keepFoldersTop: true,
};
function loadPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch { return { ...DEFAULT_PREFS }; }
}
const prefs = loadPrefs();
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      theme: state.theme, view: state.view, sortKey: state.sortKey, sortDir: state.sortDir,
      showHidden: state.showHidden, showPathbar: state.showPathbar, showSidebar: state.showSidebar,
      sidebarWidth: state.sidebarWidth, keepFoldersTop: state.keepFoldersTop,
    }));
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Application state                                                   */
/* ------------------------------------------------------------------ */

const state = {
  info: null,
  location: { kind: 'folder', path: null },
  cwd: null,
  listing: null,
  error: null,
  rawItems: [],
  items: [],
  selection: new Set(),
  lastSelected: null,
  pendingSelect: null,
  history: [],
  historyIndex: -1,
  view: VIEW_KEYS.includes(prefs.view) ? prefs.view : 'icon',
  sortKey: ['name', 'date', 'size', 'kind'].includes(prefs.sortKey) ? prefs.sortKey : 'name',
  sortDir: prefs.sortDir === 'desc' ? 'desc' : 'asc',
  showHidden: !!prefs.showHidden,
  showPathbar: !!prefs.showPathbar,
  showSidebar: !!prefs.showSidebar,
  keepFoldersTop: prefs.keepFoldersTop !== false,
  sidebarWidth: clamp(Number(prefs.sidebarWidth) || 222, 168, 380),
  theme: ['auto', 'light', 'dark'].includes(prefs.theme) ? prefs.theme : 'auto',
  tagMap: new Map(),
  clipboard: null,
  cutPaths: new Set(),
  expanded: new Set(),
  childCache: new Map(),
  listRows: [],
  columnData: null,
  itemIndex: new Map(),
  search: { active: false, query: '', base: null, items: [], truncated: false, loading: false, seq: 0 },
  drag: null,
  dropTarget: null,
  loading: false,
  lastUndo: null,
  windowState: 'normal',
  zoomed: false,
  quickLook: null,
  typeBuf: { text: '', time: 0 },
  dragPaths: [],
  lastRefresh: 0,
  ui: { wifi: true, bluetooth: false },
  settings: null,
  shellOverride: { supported: true, enabled: false, loading: true, busy: false, error: null, exePath: null, note: '' },
};

let refreshSeq = 0;
let searchTimer = null;

/* DOM references (the module runs after the document has been parsed) */
const els = {
  desktop: $('#desktop'),
  menubar: $('#menubar'),
  menubarMenus: $('#menubarMenus'),
  menubarStatus: $('#menubarStatus'),
  win: $('#finderWindow'),
  traffic: $('#trafficLights'),
  sidebar: $('#sidebar'),
  sidebarContent: $('#sidebarContent'),
  sidebarResizer: $('#sidebarResizer'),
  btnSidebar: $('#btnSidebar'),
  btnBack: $('#btnBack'),
  btnForward: $('#btnForward'),
  tbTitle: $('#tbTitle'),
  tbTitleText: $('#tbTitleText'),
  viewSwitch: $('#viewSwitch'),
  btnSort: $('#btnSort'),
  btnShare: $('#btnShare'),
  btnTag: $('#btnTag'),
  btnMore: $('#btnMore'),
  searchBox: $('#searchBox'),
  searchInput: $('#searchInput'),
  searchClear: $('#searchClear'),
  toolbar: $('#toolbar'),
  content: $('#content'),
  bottomBar: $('#bottomBar'),
  pathbar: $('#pathbar'),
  statusText: $('#statusText'),
  dock: $('#dock'),
  menuRoot: $('#menuRoot'),
  overlayRoot: $('#overlayRoot'),
  toastRoot: $('#toastRoot'),
};

/* Tauri 桌面壳运行时（withGlobalTauri: true）：存在时交通灯/缩放走原生窗口 API，浏览器里保持原有仿真行为 */
const tauriWindow = (() => {
  try {
    const t = window.__TAURI__;
    return t && t.window && typeof t.window.getCurrentWindow === 'function' ? t.window.getCurrentWindow() : null;
  } catch { return null; }
})();

/* 桌面壳内核桥：存在时 api() 改走 Rust 命令（finder-app 的 api_*），rawUrl() 改走 asset 协议 */
const tauriCore = (() => {
  try {
    const t = window.__TAURI__;
    return t && t.core && typeof t.core.invoke === 'function' ? t.core : null;
  } catch { return null; }
})();
const tauriConvertFileSrc = (() => {
  try {
    return tauriCore && typeof tauriCore.convertFileSrc === 'function' ? tauriCore.convertFileSrc : null;
  } catch { return null; }
})();

/* 桌面壳事件桥（文件监听自动刷新用）：window.__TAURI__.event.listen 存在时可用 */
const tauriEvent = (() => {
  try {
    const t = window.__TAURI__;
    return t && t.event && typeof t.event.listen === 'function' ? t.event : null;
  } catch { return null; }
})();

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const mediaDark = window.matchMedia('(prefers-color-scheme: dark)');
function resolvedTheme() {
  return state.theme === 'auto' ? (mediaDark.matches ? 'dark' : 'light') : state.theme;
}
function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
  const cc = $('#ccPopover');
  if (cc) syncCCPopover(cc);
}
function setTheme(theme) {
  if (!['auto', 'light', 'dark'].includes(theme)) return;
  state.theme = theme;
  savePrefs();
  applyTheme();
  const seg = state.settings && state.settings.el && state.settings.el.querySelector('.seg[data-seg="theme"]');
  if (seg) {
    $$('.seg-btn', seg).forEach((b) => b.classList.toggle('active', b.dataset.value === theme));
  }
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

async function api(path, { method = 'GET', body, signal } = {}) {
  if (tauriCore) return tauriApi(path, method, body);
  const opts = { method, headers: { 'X-Finder-Client': '1' }, signal };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    const err = new Error('Can’t reach the Finder service. Is the server still running?');
    err.status = 0;
    throw err;
  }
  const text = await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) {
    const err = new Error((data && data.error) || `The operation couldn’t be completed. (Error ${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/* 桌面壳传输层：把 /api/* 路由映射到 Rust 命令（JS 侧 camelCase 实参 ↔ Rust 侧 snake_case 形参） */
async function tauriApi(path, method, body) {
  const u = new URL(path, 'http://finder.local');
  const q = u.searchParams;
  const b = body || {};
  const call = (cmd, args) => tauriCore.invoke(cmd, args);
  try {
    if (method === 'GET') {
      switch (u.pathname) {
        case '/api/info': return await call('api_info', { refresh: q.get('refresh') === '1' });
        case '/api/list': return await call('api_list', { path: q.get('path') || '' });
        case '/api/item': return await call('api_item', { path: q.get('path') || '', size: q.get('size') === '1' });
        case '/api/text': {
          const m = Number(q.get('max'));
          return await call('api_text', { path: q.get('path') || '', max: Number.isFinite(m) && m > 0 ? m : null });
        }
        case '/api/search': return await call('api_search', { path: q.get('path') || '', q: q.get('q') || '', hidden: q.get('hidden') === '1' });
        case '/api/tags': return await call('api_tags');
        case '/api/tag-files': return await call('api_tag_files', { tag: q.get('tag') || '' });
        case '/api/trash': return await call('api_trash_list');
        case '/api/job': return await call('api_job_get', { id: q.get('id') || '' });
        case '/api/jobs': return await call('api_job_list');
        case '/api/journal': return await call('api_journal');
        default: break;
      }
    } else if (method === 'POST') {
      switch (u.pathname) {
        case '/api/open': return await call('api_open', { path: b.path });
        case '/api/reveal': return await call('api_reveal', { path: b.path });
        case '/api/mkdir': return await call('api_mkdir', { parent: b.parent ?? '', name: b.name ?? null });
        case '/api/rename': return await call('api_rename', { path: b.path, newName: b.newName });
        case '/api/duplicate': return await call('api_duplicate', { paths: b.paths || [b.path] });
        case '/api/trash': return await call('api_trash', { paths: b.paths || (b.path ? [b.path] : []) });
        case '/api/restore': return await call('api_restore', { ids: b.ids || [] });
        case '/api/trash/delete': return await call('api_trash_delete', { ids: b.ids || [] });
        case '/api/trash/empty': return await call('api_trash_empty');
        case '/api/move-back': return await call('api_move_back', { pairs: b.pairs || [] });
        case '/api/paste': return await call('api_paste', { sources: b.sources || [], destDir: b.destDir ?? '', mode: b.mode === 'cut' ? 'cut' : 'copy' });
        case '/api/tags': return await call('api_set_tags', { paths: b.paths || (b.path ? [b.path] : []), tag: b.tag, add: b.add !== false });
        case '/api/watch': return await call('api_watch', { path: b.path ?? null });
        case '/api/jobs/start': return await call('api_job_start', { kind: b.kind, payload: b.payload ?? {} });
        case '/api/jobs/cancel': return await call('api_job_cancel', { id: b.id });
        case '/api/jobs/pause': return await call('api_job_pause', { id: b.id });
        case '/api/jobs/resume': return await call('api_job_resume', { id: b.id });
        default: break;
      }
    }
  } catch (e) {
    // Tauri 2 中命令返回 Err(String) 时 invoke 以该字符串 reject（即 CoreError.message）
    const msg = typeof e === 'string' ? e : (e && e.message) || 'The operation couldn’t be completed.';
    const err = new Error(msg);
    err.status = 0;
    throw err;
  }
  const err = new Error('Unknown API endpoint.');
  err.status = 404;
  throw err;
}

/* ------------------------------------------------------------------ */
/* Tags cache                                                          */
/* ------------------------------------------------------------------ */

function setTagMap(tagsObj) {
  const map = new Map();
  if (tagsObj && typeof tagsObj === 'object') {
    for (const [p, list] of Object.entries(tagsObj)) {
      if (Array.isArray(list) && list.length) map.set(normKey(p), list.filter((t) => TAG_COLORS.includes(t)));
    }
  }
  state.tagMap = map;
}
function getTags(path) {
  if (state.location.kind === 'trash') return [];
  return state.tagMap.get(normKey(path)) || [];
}
async function loadTags() {
  try {
    const res = await api('/api/tags');
    setTagMap(res.tags);
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Toast & undo                                                        */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Background jobs (desktop shell, Phase 3)                            */
/* ------------------------------------------------------------------ */

let jobPanelEl = null;
const jobCards = new Map();

function ensureJobPanel() {
  if (jobPanelEl && jobPanelEl.isConnected) return jobPanelEl;
  jobPanelEl = document.createElement('div');
  jobPanelEl.id = 'jobPanel';
  const root = els.toastRoot;
  if (root && root.parentNode) root.parentNode.insertBefore(jobPanelEl, root);
  else document.body.appendChild(jobPanelEl);
  return jobPanelEl;
}

function jobTitleFor(kind, payload) {
  switch (kind) {
    case 'paste': return payload && payload.mode === 'cut' ? 'Moving…' : 'Copying…';
    case 'trash': return 'Moving to Trash…';
    case 'trash_delete': return 'Deleting…';
    case 'trash_empty': return 'Emptying the Trash…';
    default: return 'Working…';
  }
}

function applyJobPaused(rec) {
  if (!rec || !rec.el) return;
  const paused = !!rec.paused;
  rec.el.classList.toggle('paused', paused);
  const btn = rec.el.querySelector('.job-pause');
  if (btn) {
    btn.textContent = paused ? 'Resume' : 'Pause';
    btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
  }
}

function updateJobCard(info, title) {
  if (!info || !info.id) return null;
  let rec = jobCards.get(info.id);
  if (!rec) {
    const panel = ensureJobPanel();
    const el = document.createElement('div');
    el.className = 'job-card';
    el.dataset.jobId = info.id;
    el.innerHTML = '<div class="job-head"><span class="job-title"></span><span class="job-badge">Paused</span>' +
      '<div class="job-actions"><button class="job-pause" type="button">Pause</button>' +
      '<button class="job-cancel" type="button">Cancel</button></div></div>' +
      '<div class="job-bar"><div class="job-fill"></div></div>' +
      '<div class="job-meta"><span class="job-count"></span><span class="job-bytes"></span></div>' +
      '<div class="job-current"></div>';
    const jobId = info.id;
    rec = { el, title: title || jobTitleFor(info.kind, null), paused: false, pauseBusy: false, cancelBusy: false };
    const pauseBtn = el.querySelector('.job-pause');
    pauseBtn.addEventListener('click', async () => {
      if (rec.pauseBusy) return;
      rec.pauseBusy = true;
      pauseBtn.disabled = true;
      const resume = rec.paused === true;
      try {
        await api(resume ? '/api/jobs/resume' : '/api/jobs/pause', { method: 'POST', body: { id: jobId } });
        rec.paused = !resume;
      } catch { /* 事件/轮询会同步权威状态 */ }
      rec.pauseBusy = false;
      if (rec.el && rec.el.isConnected) { pauseBtn.disabled = false; applyJobPaused(rec); }
    });
    const btn = el.querySelector('.job-cancel');
    btn.addEventListener('click', async () => {
      if (rec.cancelBusy) return;
      rec.cancelBusy = true;
      btn.disabled = true;
      btn.textContent = 'Cancelling…';
      try { await api('/api/jobs/cancel', { method: 'POST', body: { id: jobId } }); }
      catch { rec.cancelBusy = false; btn.disabled = false; btn.textContent = 'Cancel'; }
    });
    jobCards.set(info.id, rec);
    panel.appendChild(el);
  }
  const el = rec.el;
  el.querySelector('.job-title').textContent = rec.title;
  rec.paused = !!info.paused;
  applyJobPaused(rec);
  const frac = info.bytesTotal > 0 ? info.bytesDone / info.bytesTotal
    : (info.itemsTotal > 0 ? info.itemsDone / info.itemsTotal : -1);
  const fill = el.querySelector('.job-fill');
  if (frac < 0) {
    fill.classList.add('indeterminate');
    fill.style.width = '';
  } else {
    fill.classList.remove('indeterminate');
    fill.style.width = `${Math.max(0, Math.min(100, Math.round(frac * 100)))}%`;
  }
  el.querySelector('.job-count').textContent = info.itemsTotal > 0
    ? `${Math.min(info.itemsDone, info.itemsTotal)} of ${plural(info.itemsTotal, 'item')}` : '';
  el.querySelector('.job-bytes').textContent = info.bytesTotal > 0
    ? `${formatBytes(info.bytesDone)} of ${formatBytes(info.bytesTotal)}` : '';
  el.querySelector('.job-current').textContent = info.current || '';
  return rec;
}

function removeJobCard(id) {
  const rec = jobCards.get(id);
  if (!rec) return;
  jobCards.delete(id);
  rec.el.classList.add('out');
  setTimeout(() => { if (rec.el.isConnected) rec.el.remove(); }, 190);
}

/**
 * 启动一个后台任务并跟踪到终态。
 * 桌面壳（tauriCore）走 /api/jobs/start + finder-job 事件 + /api/job 兜底轮询；Node 版直接走同步 /api/*。
 * 返回任务 result；取消时若为桌面任务会带 cancelled:true（result 中只含已完成部分）。
 */
function runJob(kind, payload) {
  return new Promise((resolve, reject) => {
    const title = jobTitleFor(kind, payload);
    let id = null;
    let settled = false;
    let unlisten = null;
    let poll = null;
    const settle = (fn, arg) => {
      if (settled) return;
      settled = true;
      if (poll) clearInterval(poll);
      try { if (typeof unlisten === 'function') unlisten(); } catch { /* ignore */ }
      if (id) removeJobCard(id);
      fn(arg);
    };
    const handle = (info) => {
      if (settled || !info || !id || info.id !== id) return;
      updateJobCard(info, title);
      if (info.state === 'done') settle(resolve, info.result || {});
      else if (info.state === 'cancelled') settle(resolve, Object.assign({ cancelled: true }, info.result || {}));
      else if (info.state === 'failed') settle(reject, new Error(info.error || 'The operation couldn’t be completed.'));
    };
    const prime = () => Promise.resolve(tauriEvent ? tauriEvent.listen('finder-job', (ev) => handle(ev && ev.payload)) : null);
    prime().then(async (un) => {
      unlisten = un;
      if (settled) { try { if (typeof unlisten === 'function') unlisten(); } catch { /* ignore */ } return; }
      const start = await api('/api/jobs/start', { method: 'POST', body: { kind, payload: payload || {} } });
      id = start && start.id;
      if (!id) throw new Error('The background task couldn’t be started.');
      let busy = false;
      const sync = async () => {
        if (settled || busy) return;
        busy = true;
        try { handle(await api(`/api/job?id=${encodeURIComponent(id)}`)); }
        catch { /* ignore */ }
        busy = false;
      };
      sync();
      poll = setInterval(sync, 400);
    }).catch((err) => settle(reject, err));
  });
}

function showToast(message, { actionLabel = null, onAction = null, duration = 5600 } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (actionLabel ? '' : ' no-action');
  const msg = document.createElement('span');
  msg.className = 'toast-msg';
  msg.textContent = message;
  el.appendChild(msg);

  let timer = null;
  const dismiss = () => {
    if (!el.isConnected) return;
    clearTimeout(timer);
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
    if (state.lastUndo && state.lastUndo.toast === el) state.lastUndo = null;
  };
  el._dismiss = dismiss;

  if (actionLabel) {
    const btn = document.createElement('button');
    btn.className = 'toast-btn';
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', async () => {
      dismiss();
      try { await onAction(); } catch (err) { openAlert('The operation couldn’t be completed.', err.message); }
    });
    el.appendChild(btn);
  }
  els.toastRoot.appendChild(el);
  while (els.toastRoot.children.length > 3) els.toastRoot.firstElementChild.remove();
  timer = setTimeout(dismiss, duration);
  if (actionLabel && onAction) {
    state.lastUndo = {
      toast: el,
      run: async () => { dismiss(); await onAction(); },
    };
  }
  return el;
}

async function undoLast() {
  if (!state.lastUndo) return;
  const fn = state.lastUndo.run;
  try { await fn(); } catch (err) { openAlert('The operation couldn’t be completed.', err.message); }
}

/* ------------------------------------------------------------------ */
/* Overlay / modal plumbing                                            */
/* ------------------------------------------------------------------ */

const modalStack = [];

function createOverlayLayer(cardHtml, { clearScrim = false } = {}) {
  const layer = document.createElement('div');
  layer.className = 'overlay-layer' + (clearScrim ? ' clear-scrim' : '');
  layer.innerHTML = cardHtml;
  els.overlayRoot.appendChild(layer);
  return layer;
}

function topModal() { return modalStack[modalStack.length - 1] || null; }

function registerModal(entry) {
  modalStack.push(entry);
  return entry;
}

function closeModal(entry, { immediate = false } = {}) {
  if (!entry || entry.closing) return;
  entry.closing = true;
  const idx = modalStack.indexOf(entry);
  if (idx >= 0) modalStack.splice(idx, 1);
  try { if (entry.onClose) entry.onClose(); } catch (err) { console.error(err); }
  if (entry.layer) entry.layer.classList.add('closing');
  setTimeout(() => { if (entry.layer && entry.layer.isConnected) entry.layer.remove(); }, immediate ? 0 : 150);
}

/* ------------------------------------------------------------------ */
/* Popup menus (menu bar, context menus, control center)               */
/* ------------------------------------------------------------------ */

let activePopup = null;

function closePopup() {
  if (!activePopup) return;
  const p = activePopup;
  activePopup = null;
  if (p.trigger) {
    p.trigger.classList.remove('open');
    p.trigger.setAttribute('aria-expanded', 'false');
  }
  p.el.remove();
  if (p.onClose) p.onClose();
}

function buildPopupItemEl(it) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'menu-item' + (it.danger ? ' danger' : '');
  b.disabled = !!it.disabled;
  b.innerHTML = `<span class="mi-check">${it.checked ? glyph('check', 13) : ''}</span>` +
    `<span class="mi-label">${esc(it.label)}</span>` +
    `${it.shortcut ? `<span class="mi-shortcut">${esc(it.shortcut)}</span>` : ''}`;
  if (!it.disabled) {
    b.addEventListener('click', () => {
      closePopup();
      try { if (it.onClick) it.onClick(); } catch (err) { console.error(err); }
    });
  }
  return b;
}

function buildMenuItems(items) {
  const frag = document.createDocumentFragment();
  for (const it of items) {
    if (!it) continue;
    if (it.sep) {
      const d = document.createElement('div');
      d.className = 'menu-sep';
      frag.appendChild(d);
      continue;
    }
    frag.appendChild(buildPopupItemEl(it));
  }
  return frag;
}

function openMenuBar(id) {
  if (!els.menubarMenus) return;
  const trigger = $(`.menu-trigger[data-menu="${id}"]`, els.menubarMenus);
  if (!trigger) return;
  const items = buildMenu(id);
  if (!items || !items.length) return;
  closePopup();
  const el = document.createElement('div');
  el.className = 'menu-popup';
  el.setAttribute('role', 'menu');
  el.appendChild(buildMenuItems(items));
  els.menuRoot.appendChild(el);
  const r = trigger.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = clamp(r.left, 6, window.innerWidth - w - 6);
  let top = 31;
  if (top + h > window.innerHeight - 8) top = Math.max(31, window.innerHeight - h - 8);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  trigger.classList.add('open');
  trigger.setAttribute('aria-expanded', 'true');
  activePopup = { el, trigger, id, type: 'menubar' };
}

function positionFloating(el, x, y) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = clamp(x, 6, Math.max(6, window.innerWidth - w - 6));
  const top = clamp(y, 6, Math.max(6, window.innerHeight - h - 6));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

/**
 * items: { label, icon, shortcut, disabled, danger, checked, onClick }
 *      | { sep: true }
 *      | { tags: { active: string[], onToggle(tag, add) } }
 */
function openCtxMenu(items, x, y) {
  closePopup();
  const el = document.createElement('div');
  el.className = 'ctx-menu';
  el.setAttribute('role', 'menu');
  for (const it of items) {
    if (!it) continue;
    if (it.sep) {
      const d = document.createElement('div');
      d.className = 'ctx-sep';
      el.appendChild(d);
      continue;
    }
    if (it.tags) {
      const row = document.createElement('div');
      row.className = 'ctx-tags';
      const label = document.createElement('span');
      label.className = 'ctx-tags-label';
      label.innerHTML = `<span class="ctx-ico">${glyph('tag', 15)}</span>Tags`;
      const dots = document.createElement('span');
      dots.className = 'ctx-tag-dots';
      for (const t of TAG_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ctx-tag-btn' + (it.tags.active.includes(t) ? ' active' : '');
        b.dataset.tag = t;
        b.title = TAG_LABELS[t];
        b.setAttribute('aria-label', `${TAG_LABELS[t]} tag`);
        b.innerHTML = glyph('check', 9);
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const add = !b.classList.contains('active');
          b.classList.toggle('active', add);
          try { it.tags.onToggle(t, add); } catch (err) { console.error(err); }
        });
        dots.appendChild(b);
      }
      row.appendChild(label);
      row.appendChild(dots);
      el.appendChild(row);
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-item' + (it.danger ? ' danger' : '');
    b.disabled = !!it.disabled;
    b.innerHTML = `<span class="ctx-ico">${it.icon ? glyph(it.icon, 15) : ''}</span>` +
      `<span class="ctx-label">${esc(it.label)}</span>` +
      `${it.shortcut ? `<span class="ctx-shortcut">${esc(it.shortcut)}</span>` : ''}`;
    if (!it.disabled) {
      b.addEventListener('click', () => {
        closePopup();
        try { if (it.onClick) it.onClick(); } catch (err) { console.error(err); }
      });
    }
    el.appendChild(b);
  }
  document.body.appendChild(el);
  positionFloating(el, x, y);
  activePopup = { el, trigger: null, id: 'ctx', type: 'ctx' };
  return el;
}

/* ------------------------------------------------------------------ */
/* Control Center popover                                              */
/* ------------------------------------------------------------------ */

function ccPopoverHTML() {
  return `
    <div class="cc-row">
      <div class="cc-card">
        <div class="cc-card-title">${glyph('wifi', 15)}<span>Wi-Fi</span></div>
        <div class="cc-card-sub" data-cc="wifi-sub"></div>
      </div>
      <div class="cc-card">
        <div class="cc-card-title">${glyph('bluetooth', 15)}<span>Bluetooth</span></div>
        <div class="cc-card-sub" data-cc="bt-sub"></div>
      </div>
    </div>
    <div class="cc-card">
      <div class="cc-title">Appearance</div>
      <div class="cc-seg" data-seg="cc-theme">
        <button class="cc-seg-btn" type="button" data-value="light">${glyph('sun', 14)}Light</button>
        <button class="cc-seg-btn" type="button" data-value="dark">${glyph('moon', 14)}Dark</button>
        <button class="cc-seg-btn" type="button" data-value="auto">Auto</button>
      </div>
    </div>
    <div class="cc-toggles">
      <button class="cc-toggle" type="button" data-cc-toggle="wifi"><span class="cc-ind"></span>Wi-Fi</button>
      <button class="cc-toggle" type="button" data-cc-toggle="bluetooth"><span class="cc-ind"></span>Bluetooth</button>
      <button class="cc-toggle" type="button" data-cc-toggle="hidden"><span class="cc-ind"></span>Hidden Files</button>
    </div>`;
}

function syncCCPopover(el) {
  el = el || $('#ccPopover');
  if (!el) return;
  const seg = el.querySelector('[data-seg="cc-theme"]');
  if (seg) $$('.cc-seg-btn', seg).forEach((b) => b.classList.toggle('active', b.dataset.value === state.theme));
  const wifiSub = el.querySelector('[data-cc="wifi-sub"]');
  if (wifiSub) wifiSub.textContent = state.ui.wifi ? 'Home Network' : 'Off';
  const btSub = el.querySelector('[data-cc="bt-sub"]');
  if (btSub) btSub.textContent = state.ui.bluetooth ? 'On' : 'Off';
  $$('[data-cc-toggle]', el).forEach((b) => {
    const k = b.dataset.ccToggle;
    const on = k === 'hidden' ? state.showHidden : !!state.ui[k];
    b.classList.toggle('on', on);
  });
}

function toggleCCPopover(trigger) {
  if (activePopup && activePopup.id === 'cc') { closePopup(); return; }
  closePopup();
  const el = document.createElement('div');
  el.className = 'cc-popover';
  el.id = 'ccPopover';
  el.innerHTML = ccPopoverHTML();
  els.menuRoot.appendChild(el);
  syncCCPopover(el);
  activePopup = { el, trigger, id: 'cc', type: 'cc' };
  el.addEventListener('click', (e) => {
    const segBtn = e.target.closest('.cc-seg-btn');
    if (segBtn) { setTheme(segBtn.dataset.value); return; }
    const tg = e.target.closest('[data-cc-toggle]');
    if (!tg) return;
    const k = tg.dataset.ccToggle;
    if (k === 'hidden') { toggleHidden(); syncCCPopover(el); }
    else { state.ui[k] = !state.ui[k]; syncCCPopover(el); }
  });
}

/* ------------------------------------------------------------------ */
/* Menu bar + status items                                             */
/* ------------------------------------------------------------------ */

const MENUBAR_DEFS = [
  { id: 'apple', apple: true, label: 'Apple' },
  { id: 'finder', label: 'Finder', bold: true },
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'view', label: 'View' },
  { id: 'go', label: 'Go' },
  { id: 'window', label: 'Window' },
  { id: 'help', label: 'Help' },
];

function buildMenubar() {
  if (!els.menubarMenus) return;
  els.menubarMenus.innerHTML = MENUBAR_DEFS.map((m) =>
    `<button class="menu-trigger${m.apple ? ' apple-btn' : ''}${m.bold ? ' bold' : ''}" type="button" data-menu="${m.id}" title="${m.apple ? 'Apple' : esc(m.label)}" aria-haspopup="true" aria-expanded="false">${m.apple ? appleLogo(15) : esc(m.label)}</button>`
  ).join('');
  buildMenubarStatus();
}

function buildMenubarStatus() {
  if (!els.menubarStatus) return;
  els.menubarStatus.innerHTML = `
    <button class="status-btn" type="button" data-status="search" title="Spotlight Search" aria-label="Search">${glyph('search', 16)}</button>
    <span class="status-btn" data-status="battery" title="Battery"><svg class="battery-glyph" viewBox="0 0 30 16" aria-hidden="true"><use href="#g-battery"/></svg><span class="battery-pct" id="batteryPct">100%</span></span>
    <button class="status-btn" type="button" data-status="wifi" title="Wi-Fi" aria-label="Wi-Fi">${glyph('wifi', 17)}</button>
    <button class="status-btn" type="button" data-status="cc" title="Control Center" aria-label="Control Center">${glyph('control-center', 17)}</button>
    <span class="status-btn clock" id="menuClock"></span>`;
  updateClock();
}

function updateClock() {
  const el = $('#menuClock');
  if (el) el.textContent = clockText(new Date());
}

async function initBattery() {
  try {
    if (!navigator.getBattery) return;
    const b = await navigator.getBattery();
    const pct = $('#batteryPct');
    const upd = () => { if (pct) pct.textContent = `${Math.round(b.level * 100)}%`; };
    upd();
    b.addEventListener('levelchange', upd);
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Sidebar                                                             */
/* ------------------------------------------------------------------ */

function buildSidebar() {
  const info = state.info;
  let html = '<div class="sb-title">Favorites</div>';
  for (const f of info.favorites) {
    html += `<button class="sb-item" type="button" data-nav-kind="folder" data-nav-path="${esc(f.path)}" title="${esc(f.path)}">` +
      `<span class="sb-ico">${glyph(f.glyph, 17)}</span><span class="sb-label">${esc(f.label)}</span></button>`;
  }
  html += '<div class="sb-title">Locations</div>';
  for (const d of info.drives) {
    html += `<button class="sb-item" type="button" data-nav-kind="folder" data-nav-path="${esc(d.path)}" title="${esc(d.name)}">` +
      `<span class="sb-ico">${glyph('drive', 17)}</span><span class="sb-label">${esc(d.name)}</span></button>`;
  }
  html += `<button class="sb-item" type="button" data-nav-kind="trash" title="Trash">` +
    `<span class="sb-ico">${glyph('trash', 17)}</span><span class="sb-label">Trash</span></button>`;
  html += '<div class="sb-title">Tags</div>';
  for (const t of TAG_COLORS) {
    html += `<button class="sb-item" type="button" data-nav-kind="tag" data-nav-tag="${t}" title="${TAG_LABELS[t]}">` +
      `<span class="sb-ico tag-ico"><span class="tag-dot md tc-${t}"></span></span><span class="sb-label">${TAG_LABELS[t]}</span></button>`;
  }
  els.sidebarContent.innerHTML = html;
  updateSidebarActive();
}

function updateSidebarActive() {
  const loc = state.location;
  $$('.sb-item', els.sidebarContent).forEach((el) => {
    let on = false;
    if (el.dataset.navKind === 'tag') on = loc.kind === 'tag' && !state.search.active && loc.tag === el.dataset.navTag;
    else if (el.dataset.navKind === 'trash') on = loc.kind === 'trash' && !state.search.active;
    else if (loc.kind === 'folder' && !state.search.active) on = samePath(el.dataset.navPath, state.cwd || loc.path);
    el.classList.toggle('active', on);
  });
}

/* ------------------------------------------------------------------ */
/* Dock                                                                */
/* ------------------------------------------------------------------ */

function trashDockIcon() {
  return appIcon((state.info && state.info.trashCount > 0) ? 'trash-full' : 'trash', 52);
}

function buildDock() {
  if (!els.dock) return;
  let html = '';
  for (const app of DOCK_APPS) {
    const icon = app.id === 'calendar' ? calendarIcon() : appIcon(app.id, 52);
    html += `<button class="dock-item${app.id === 'finder' ? ' running' : ''}" type="button" data-app="${app.id}" data-label="${esc(app.label)}" aria-label="${esc(app.label)}">${icon}<span class="dock-dot"></span></button>`;
  }
  html += '<div class="dock-sep"></div>';
  html += `<button class="dock-item" type="button" data-app="trash" data-label="Trash" aria-label="Trash">${trashDockIcon()}<span class="dock-dot"></span></button>`;
  els.dock.innerHTML = html;
  updateDockState();
}

function updateDockState() {
  if (!els.dock) return;
  const finder = $('[data-app="finder"]', els.dock);
  if (finder) finder.classList.toggle('running', state.windowState !== 'closed');
  const trash = $('[data-app="trash"]', els.dock);
  if (trash) {
    const full = !!(state.info && state.info.trashCount > 0);
    if (trash.dataset.full !== String(full)) {
      trash.dataset.full = String(full);
      trash.innerHTML = trashDockIcon() + '<span class="dock-dot"></span>';
    }
    trash.classList.toggle('running', state.location.kind === 'trash' && state.windowState === 'normal');
  }
  const cal = $('[data-app="calendar"]', els.dock);
  if (cal) {
    const key = new Date().toDateString();
    if (cal.dataset.day !== key) {
      cal.dataset.day = key;
      cal.innerHTML = calendarIcon() + '<span class="dock-dot"></span>';
      cal.dataset.label = 'Calendar';
    }
  }
}

function bounceDock(appId) {
  if (!els.dock) return;
  const el = $(`[data-app="${appId}"]`, els.dock);
  if (!el) return;
  el.classList.remove('bounce');
  void el.offsetWidth;
  el.classList.add('bounce');
  setTimeout(() => el.classList.remove('bounce'), 760);
}

/* ------------------------------------------------------------------ */
/* Rendering — shared bits                                             */
/* ------------------------------------------------------------------ */

function rawUrl(item) {
  /* 桌面壳：本地文件走 Tauri asset 协议（tauri.conf.json → app.security.assetProtocol） */
  if (tauriConvertFileSrc) return tauriConvertFileSrc(item.path);
  return `/api/raw?path=${encodeURIComponent(item.path)}&v=${Math.floor(item.mtime || 0)}`;
}
/* icons.js 里的缩略图 <img> 与这里共用同一 URL 解析器（桌面壳下为 asset://localhost/…） */
setRawUrlResolver(rawUrl);

/* 文件监听（桌面壳）：当前目录交给 Rust 侧 notify 监听，外部变更经去抖后推送 finder-fs-changed 事件 */
let watchedPath = null;
let watchSeq = 0;
async function syncWatcher(target) {
  if (!tauriCore) return;
  const next = target || null;
  if (next === watchedPath) return;
  watchedPath = next;
  const seq = ++watchSeq;
  try {
    await tauriCore.invoke('api_watch', { path: next });
  } catch {
    if (seq === watchSeq) watchedPath = undefined;
  }
}

function replaceBrokenThumb(img) {
  const wrap = img.closest('.thumb-wrap');
  if (!wrap) return;
  const id = wrap.dataset.fallbackIcon || 'i-file-generic';
  const holder = document.createElement('span');
  holder.innerHTML = fallbackSvg(id);
  const svg = holder.firstElementChild;
  if (svg) wrap.replaceWith(svg);
}

function tagDotsHTML(items) {
  return items.map((t) => `<span class="tag-dot sm tc-${t}"></span>`).join('');
}

function isCut(path) { return state.cutPaths.has(normKey(path)); }

function effectiveView() {
  return state.search.active && state.view === 'column' ? 'list' : state.view;
}

function rebuildIndex() {
  const idx = new Map();
  const add = (arr) => { for (const it of arr || []) if (it && it.path) idx.set(it.path, it); };
  add(state.items);
  for (const rows of state.childCache.values()) add(rows);
  if (state.columnData) for (const col of state.columnData.columns) add(col.raw);
  state.itemIndex = idx;
}
function findItem(path) { return state.itemIndex.get(path) || null; }
function selectedItems() {
  const out = [];
  for (const p of state.selection) { const it = findItem(p); if (it) out.push(it); }
  return out;
}
function selectionInOrder() {
  const order = visibleOrderedPaths();
  const sel = state.selection;
  return order.filter((p) => sel.has(p)).map(findItem).filter(Boolean);
}

function visibleOrderedPaths() {
  if (effectiveView() === 'list') return state.listRows.map((r) => r.item.path);
  return state.items.map((i) => i.path);
}

function emptyStateHTML() {
  if (state.error) {
    const title = state.errorTitle || 'Folder';
    return `<div class="empty-state"><span class="es-ico">${glyph('alert', 56)}</span>` +
      `<div class="es-title">Can’t Open “${esc(title)}”</div>` +
      `<div class="es-sub">${esc(state.error.message || 'The item can’t be found.')}</div>` +
      `<button class="es-btn" type="button" data-action="go-home">Go to Home</button></div>`;
  }
  if (state.search.active) {
    if (state.search.loading) {
      return `<div class="empty-state"><div class="ql-loading"></div><div class="es-title">Searching…</div></div>`;
    }
    return `<div class="empty-state"><span class="es-ico">${glyph('search', 56)}</span>` +
      `<div class="es-title">No Results for “${esc(state.search.query)}”</div>` +
      `<div class="es-sub">Try a new search or check the spelling.</div></div>`;
  }
  const loc = state.location;
  if (loc.kind === 'trash') {
    return `<div class="empty-state"><span class="es-ico">${glyph('trash', 74)}</span>` +
      `<div class="es-title">Trash is Empty</div>` +
      `<div class="es-sub">Items you move to the Trash will appear here.</div></div>`;
  }
  if (loc.kind === 'tag') {
    return `<div class="empty-state"><span class="tag-dot lg tc-${loc.tag}" style="width:48px;height:48px;margin-bottom:8px"></span>` +
      `<div class="es-title">No Items Tagged ${esc(TAG_LABELS[loc.tag] || '')}</div>` +
      `<div class="es-sub">Tag files and folders to see them here.</div></div>`;
  }
  return `<div class="empty-state">${fileIcon({ isDirectory: true, special: specialForPath(state.cwd) || undefined }, { size: 94 })}` +
    `<div class="es-title">This folder is empty</div></div>`;
}

/* ------------------------------------------------------------------ */
/* Rendering — icon view                                               */
/* ------------------------------------------------------------------ */

function iconItemHTML(item) {
  const selected = state.selection.has(item.path);
  const tags = getTags(item.path);
  const tip = state.search.active ? item.path : item.name;
  return `<div class="icon-item${selected ? ' selected' : ''}${isCut(item.path) ? ' cut-item' : ''}" ` +
    `data-path="${esc(item.path)}" data-dir="${item.isDirectory ? '1' : '0'}" data-tip="${esc(tip)}" draggable="true">` +
    `<div class="icon-thumb">${fileIcon(item, { size: 68, thumb: true })}</div>` +
    `<div class="icon-label"><span class="icon-name">${esc(item.name)}</span></div>` +
    `<div class="icon-tags">${tagDotsHTML(tags)}</div>` +
    `</div>`;
}

function renderIconView() {
  const items = state.items;
  if (items.length > VIRTUAL_MIN) {
    // 大目录：只渲染视口附近的行，由 initVirtualIcon 填充
    return '<div class="view view-icon v-win-mode" data-view="icon"><div class="icon-v-space"><div class="icon-grid v-win"></div></div></div>';
  }
  let html = '<div class="view view-icon" data-view="icon"><div class="icon-grid">';
  for (const item of items) html += iconItemHTML(item);
  html += '</div></div>';
  if (!items.length) html += emptyStateHTML();
  return html;
}

/* ------------------------------------------------------------------ */
/* Rendering — list view                                               */
/* ------------------------------------------------------------------ */

function computeListRows() {
  const rows = [];
  const walk = (items, depth) => {
    for (const item of items) {
      rows.push({ item, depth });
      if (item.isDirectory && state.expanded.has(item.path)) {
        const kids = state.childCache.get(item.path);
        if (kids) walk(processItems(kids), depth + 1);
      }
    }
  };
  walk(state.items, 0);
  state.listRows = rows;
}

function listHeaderHTML() {
  const cols = [
    ['name', 'Name', 'col-name'],
    ['date', 'Date Modified', 'col-date'],
    ['size', 'Size', 'col-size'],
    ['kind', 'Kind', 'col-kind'],
  ];
  return '<div class="list-header">' + cols.map(([key, label, cls]) => {
    const sorted = state.sortKey === key;
    const arrow = sorted ? `<span class="sort-arrow">${glyph(state.sortDir === 'asc' ? 'chevron-up' : 'chevron-down', 10)}</span>` : '';
    return `<div class="list-col ${cls}${sorted ? ' sorted' : ''}" data-sort="${key}" role="button" title="Sort by ${esc(label)}">${esc(label)}${arrow}</div>`;
  }).join('') + '</div>';
}

function listRowHTML(item, depth, index) {
  const selected = state.selection.has(item.path);
  const tags = getTags(item.path);
  const expanded = item.isDirectory && state.expanded.has(item.path);
  const date = state.location.kind === 'trash' ? (item.deletedAt || item.mtime) : item.mtime;
  const size = item.isDirectory ? '--' : formatBytes(item.size);
  const blank = !item.isDirectory;
  return `<div class="list-row${index % 2 ? ' alt' : ''}${selected ? ' selected' : ''}${isCut(item.path) ? ' cut-item' : ''}${expanded ? ' is-expanded' : ''}" ` +
    `data-path="${esc(item.path)}" data-dir="${item.isDirectory ? '1' : '0'}" data-depth="${depth}" style="--depth:${depth}" draggable="true">` +
    `<div class="cell-name">` +
      `<button class="disclosure${expanded ? ' open' : ''}${blank ? ' blank' : ''}" type="button" tabindex="-1" data-disc="1" aria-label="${expanded ? 'Collapse' : 'Expand'}">${glyph('chevron-right', 11)}</button>` +
      `<span class="cell-ico">${fileIcon(item, { size: 18 })}</span>` +
      `<span class="cell-name-text">${esc(item.name)}</span>` +
      `<span class="row-tags">${tagDotsHTML(tags)}</span>` +
    `</div>` +
    `<div class="cell-date">${esc(formatDate(date))}</div>` +
    `<div class="cell-size">${esc(size)}</div>` +
    `<div class="cell-kind">${esc(item.kind || '--')}</div>` +
  `</div>`;
}

function renderListView() {
  computeListRows();
  const rows = state.listRows;
  let html = '<div class="view view-list" data-view="list">' + listHeaderHTML();
  if (rows.length > VIRTUAL_MIN) {
    // 大目录：行窗口化，由 initVirtualList 填充
    return html + '<div class="list-body v-win-list"><div class="lv-pad lv-top"></div><div class="lv-rows"></div><div class="lv-pad lv-bot"></div></div></div>';
  }
  html += '<div class="list-body">';
  for (let i = 0; i < rows.length; i += 1) {
    html += listRowHTML(rows[i].item, rows[i].depth, i);
  }
  html += '</div></div>';
  if (!rows.length) html += emptyStateHTML();
  return html;
}

/* ------------------------------------------------------------------ */
/* Rendering — column view                                             */
/* ------------------------------------------------------------------ */

function columnItemHTML(item, cls, virtual) {
  const tags = getTags(item.path);
  return `<div class="col-item${cls ? ` ${cls}` : ''}${isCut(item.path) ? ' cut-item' : ''}" ` +
    `data-path="${esc(item.path)}" data-dir="${item.isDirectory ? '1' : '0'}" draggable="true" title="${esc(item.name)}">` +
    `<span class="ci-ico">${fileIcon(item, { size: 17 })}</span>` +
    `<span class="ci-name">${esc(item.name)}</span>` +
    `<span class="ci-tags">${tagDotsHTML(tags)}</span>` +
    `<span class="ci-spacer"></span>` +
    `${item.isDirectory && !virtual ? `<span class="ci-chevron">${glyph('chevron-right', 11)}</span>` : ''}` +
    `</div>`;
}

function previewInnerHTML(item) {
  const tags = getTags(item.path);
  let art;
  if (item.isImage) art = `<div class="preview-art">${fileIcon(item, { size: 150, thumb: true })}</div>`;
  else if (item.isText) art = `<div class="preview-art" data-preview-text="${esc(item.path)}"><div class="ql-loading"></div></div>`;
  else art = `<div class="preview-art">${fileIcon(item, { size: 128 })}</div>`;
  return `${art}` +
    `<h3>${esc(item.name)}</h3>` +
    `<div class="preview-meta">` +
      `<div class="pm-row">${esc(item.kind || (item.isDirectory ? 'Folder' : 'Document'))}</div>` +
      `${item.isDirectory ? '' : `<div class="pm-row">${esc(formatBytes(item.size))}</div>`}` +
      `<div class="pm-row">${esc(formatDate(item.mtime))}</div>` +
      `${tags.length ? `<div class="pm-tags">${tags.map((t) => `<span class="tag-dot md tc-${t}"></span>`).join('')}</div>` : ''}` +
    `</div>` +
    `<div class="preview-open-hint">Space to Quick Look</div>`;
}

function renderColumnView() {
  const cd = state.columnData;
  const virtual = state.search.active || state.location.kind !== 'folder';
  let html = '<div class="view view-column" data-view="column">';
  if (cd) {
    for (let ci = 0; ci < cd.columns.length; ci += 1) {
      const col = cd.columns[ci];
      const isLast = ci === cd.columns.length - 1;
      const items = isLast ? state.items : processItems(col.raw, {});
      const childPath = !isLast ? cd.chain[ci + 1].path : null;
      if (items.length > VIRTUAL_MIN) {
        // 大目录列：只渲染视口附近的条目，由 initVirtualColumn 填充
        html += `<div class="col-column" data-col-path="${esc(col.path || '')}" data-vcol="1" data-col-index="${ci}"><div class="cv-pad cv-top"></div><div class="cv-rows"></div><div class="cv-pad cv-bot"></div></div>`;
        continue;
      }
      html += `<div class="col-column" data-col-path="${esc(col.path || '')}">`;
      for (const item of items) {
        let cls = '';
        if (!isLast && childPath && samePath(item.path, childPath)) cls = 'ancestor';
        else if (state.selection.has(item.path)) cls = 'selected';
        html += columnItemHTML(item, cls, virtual);
      }
      html += '</div>';
    }
    const sel = [...state.selection].map(findItem).filter(Boolean);
    if (sel.length === 1 && !sel[0].isDirectory) {
      html += `<div class="col-preview" data-preview-path="${esc(sel[0].path)}">${previewInnerHTML(sel[0])}</div>`;
    }
  }
  html += '</div>';
  if (!state.items.length) html += emptyStateHTML();
  return html;
}

function kickPreviewLoads(root) {
  const holder = root.querySelector('[data-preview-text]');
  if (holder) loadPreviewText(holder, holder.dataset.previewText);
}

async function loadPreviewText(holder, path) {
  try {
    const res = await api(`/api/text?path=${encodeURIComponent(path)}&max=1400`);
    if (!holder.isConnected) return;
    holder.className = 'preview-text-card';
    holder.removeAttribute('data-preview-text');
    const pre = document.createElement('pre');
    pre.textContent = res.text || ' ';
    holder.innerHTML = '';
    holder.appendChild(pre);
  } catch {
    if (!holder.isConnected) return;
    holder.removeAttribute('data-preview-text');
    holder.innerHTML = fileIcon({ category: 'text', isDirectory: false, ext: '' }, { size: 128 });
  }
}

async function buildColumnData() {
  const loc = state.location;
  if (state.search.active || loc.kind !== 'folder' || !state.cwd) {
    state.columnData = null;
    return;
  }
  const chain = pathParts(state.cwd);
  const toFetch = chain.slice(0, -1);
  const results = await Promise.all(toFetch.map(async (node) => {
    try {
      const listing = await api(`/api/list?path=${encodeURIComponent(node.path)}`);
      return listing.items;
    } catch { return []; }
  }));
  const columns = results.map((raw, i) => ({ path: chain[i].path, raw }));
  columns.push({ path: state.cwd, raw: state.rawItems });
  state.columnData = { chain, columns };
}

/* ------------------------------------------------------------------ */
/* Rendering — gallery view                                            */
/* ------------------------------------------------------------------ */

function gallerySelectedItem() {
  const hits = state.items.filter((i) => state.selection.has(i.path));
  if (!hits.length) return null;
  return hits.find((i) => i.path === state.lastSelected) || hits[0];
}

function ensureGallerySelection() {
  if (effectiveView() !== 'gallery' || !state.items.length) return;
  const hits = state.items.filter((i) => state.selection.has(i.path));
  if (hits.length) {
    if (!hits.some((i) => i.path === state.lastSelected)) state.lastSelected = hits[0].path;
    return;
  }
  const first = state.items[0];
  state.selection = new Set([first.path]);
  state.lastSelected = first.path;
}

function galleryMetaHTML(item) {
  const tags = getTags(item.path);
  const where = parentDirOf(item.path);
  const whereName = where ? pathParts(where).slice(-1)[0].name : '--';
  const rows = [
    ['Kind', esc(item.kind || (item.isDirectory ? 'Folder' : 'Document'))],
    ['Size', item.isDirectory ? '--' : esc(formatBytes(item.size))],
    ['Created', esc(formatDate(item.btime))],
    ['Modified', esc(formatDate(item.mtime))],
    ['Where', esc(whereName)],
  ];
  if (item.isImage) rows.push(['Dimensions', '<span data-gallery-dims>Reading…</span>']);
  let html = `<h2 title="${esc(item.path)}">${esc(item.name)}</h2><dl>`;
  for (const [k, v] of rows) html += `<div class="gm-row"><dt>${k}</dt><dd>${v}</dd></div>`;
  if (tags.length) {
    html += `<div class="gm-row"><dt>Tags</dt><dd><span class="gm-tags">${tags.map((t) => `<span class="tag-dot md tc-${t}" title="${TAG_LABELS[t]}"></span>`).join('')}</span></dd></div>`;
  }
  html += '</dl>';
  return html;
}

function galleryPreviewHTML(item) {
  let art;
  if (item.isImage) art = fileIcon(item, { size: 186, thumb: true });
  else if (item.isText) art = `<div class="gallery-paper" data-gallery-text="${esc(item.path)}"><pre> </pre></div>`;
  else art = fileIcon(item, { size: 186 });
  return `<div class="gallery-preview">${art}</div><div class="gallery-meta">${galleryMetaHTML(item)}</div>`;
}

function galleryStripItemHTML(item, sel) {
  const selected = state.selection.has(item.path);
  return `<div class="strip-item${selected ? ' selected' : ''}${isCut(item.path) ? ' cut-item' : ''}" role="button" ` +
    `data-path="${esc(item.path)}" data-dir="${item.isDirectory ? '1' : '0'}" draggable="true" title="${esc(item.name)}">` +
    `<span class="strip-thumb">${fileIcon(item, { size: 42, thumb: true })}</span>` +
    `<span class="strip-name">${esc(item.name)}</span>` +
    `</div>`;
}

function renderGalleryView() {
  const items = state.items;
  const sel = gallerySelectedItem();
  let html = '<div class="view view-gallery" data-view="gallery">';
  html += `<div class="gallery-stage">${sel ? galleryPreviewHTML(sel) : ''}</div>`;
  if (items.length > VIRTUAL_MIN) {
    // 大目录：底部胶片条横向窗口化，由 initVirtualGallery 填充
    return html + '<div class="gallery-strip v-win-strip"><div class="gv-pad gv-left"></div><div class="gv-items"></div><div class="gv-pad gv-right"></div></div></div>';
  }
  html += '<div class="gallery-strip">';
  for (const item of items) html += galleryStripItemHTML(item, sel);
  html += '</div></div>';
  if (!items.length) html += emptyStateHTML();
  return html;
}

function kickGalleryLoads() {
  const sel = gallerySelectedItem();
  if (!sel) return;
  const textEl = els.content.querySelector('[data-gallery-text]');
  if (textEl) {
    api(`/api/text?path=${encodeURIComponent(sel.path)}&max=7000`).then((res) => {
      if (!textEl.isConnected) return;
      const cur = gallerySelectedItem();
      if (!cur || cur.path !== sel.path) return;
      const pre = textEl.querySelector('pre');
      if (pre) pre.textContent = res.text || ' ';
    }).catch(() => {
      if (!textEl.isConnected) return;
      textEl.innerHTML = '<div class="ql-loading"></div>';
    });
  }
  const dimsEl = els.content.querySelector('[data-gallery-dims]');
  if (dimsEl && sel.isImage) {
    const img = new Image();
    img.onload = () => {
      const cur = gallerySelectedItem();
      if (cur && cur.path === sel.path) {
        const el = els.content.querySelector('[data-gallery-dims]');
        if (el) el.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
      }
    };
    img.onerror = () => { if (dimsEl.isConnected) dimsEl.textContent = 'Unavailable'; };
    img.src = rawUrl(sel);
  }
}

function updateGalleryStage() {
  const view = els.content.querySelector('.view-gallery');
  if (!view) return;
  const stage = view.querySelector('.gallery-stage');
  const sel = gallerySelectedItem();
  if (stage) stage.innerHTML = sel ? galleryPreviewHTML(sel) : '';
  if (sel && vList && vList.kind === 'gallery') virtualRevealPath(sel.path);
  $$('.strip-item', view).forEach((el) => el.classList.toggle('selected', state.selection.has(el.dataset.path)));
  if (sel) {
    const stripEl = [...view.querySelectorAll('.strip-item')].find((el) => el.dataset.path === sel.path);
    if (stripEl) stripEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  kickGalleryLoads();
}

/* ------------------------------------------------------------------ */
/* Rendering — orchestration                                           */
/* ------------------------------------------------------------------ */

function renderViewHTML() {
  switch (effectiveView()) {
    case 'list': return renderListView();
    case 'column': return renderColumnView();
    case 'gallery': return renderGalleryView();
    default: return renderIconView();
  }
}

function captureScroll() {
  const res = [];
  $$('.view-icon, .list-body, .view-column', els.content).forEach((el) => res.push({ top: el.scrollTop, left: el.scrollLeft }));
  return res;
}
function restoreScroll(saved) {
  if (!saved) return;
  const scrollers = $$('.view-icon, .list-body, .view-column', els.content);
  scrollers.forEach((el, i) => {
    const s = saved[i];
    if (s) { el.scrollTop = s.top; el.scrollLeft = s.left; }
  });
  if (vList) syncVirtual(true);
}

/* ------------------------------------------------------------------ */
/* 虚拟滚动（Phase 3）：超过 VIRTUAL_MIN 项的目录只渲染视口附近的 DOM    */
/* 图标网格 / 列表 / 分栏列 / 画廊胶片条四种视图共用同一套窗口化机制      */
/* ------------------------------------------------------------------ */

const VIRTUAL_MIN = 300;
const V_OVERSCAN = 8;
const LIST_ROW_H = 26;
const COL_ROW_H = 26;
const GALLERY_ITEM_W = 89;
let vList = null;
let vScrollRaf = 0;

function initVirtualIcon() {
  const viewEl = els.content.querySelector('.view-icon.v-win-mode');
  if (!viewEl) return;
  const spaceEl = viewEl.querySelector('.icon-v-space');
  const gridEl = spaceEl.querySelector('.icon-grid');
  const items = state.items;
  const padTop = 20;
  const padBottom = 34;
  const vh = viewEl.clientHeight || 700;
  const gw = viewEl.clientWidth || 800;
  let cols = Math.max(1, Math.floor((gw - 32 + 2) / 106));
  const guessRowH = 128;
  const guessRows = Math.min(Math.ceil(items.length / cols), Math.ceil(vh / guessRowH) + V_OVERSCAN * 2 + 2);
  let probe = '';
  for (let i = 0; i < Math.min(items.length, guessRows * cols); i += 1) probe += iconItemHTML(items[i]);
  gridEl.innerHTML = probe;
  gridEl.style.top = `${padTop}px`;
  const tracks = getComputedStyle(gridEl).gridTemplateColumns;
  if (tracks && tracks !== 'none') cols = Math.max(1, tracks.split(' ').filter((t) => t && t !== 'none').length);
  const firstEl = gridEl.firstElementChild;
  const itemH = firstEl ? Math.round(firstEl.getBoundingClientRect().height) : 120;
  const rowH = (itemH || 120) + 8;
  const totalRows = Math.ceil(items.length / cols);
  const totalH = padTop + totalRows * rowH - 8 + padBottom;
  spaceEl.style.height = `${Math.max(totalH, vh)}px`;
  vList = { kind: 'icon', scroller: viewEl, grid: gridEl, space: spaceEl, items, cols, rowH, padTop, padBottom, totalRows, firstRow: 0, lastRow: 0 };
  syncVirtualIcon(true);
}

function syncVirtualIcon(force) {
  const v = vList;
  const st = v.scroller.scrollTop;
  const vh = v.scroller.clientHeight || 700;
  const startRow = Math.max(0, Math.floor(Math.max(0, st - v.padTop) / v.rowH));
  const endRow = Math.min(v.totalRows, Math.ceil(Math.max(0, st - v.padTop + vh) / v.rowH));
  // 滞回：可见范围仍在已渲染窗口内部时不动 DOM，只有快滚出缓冲区才重排
  if (!force && v.lastRow > v.firstRow && startRow >= v.firstRow + 1 && endRow <= v.lastRow - 1) return;
  const firstRow = Math.max(0, startRow - V_OVERSCAN);
  const lastRow = Math.min(v.totalRows, endRow + V_OVERSCAN);
  if (!force && firstRow === v.firstRow && lastRow === v.lastRow) return;
  v.firstRow = firstRow;
  v.lastRow = lastRow;
  const from = firstRow * v.cols;
  const to = Math.min(v.items.length, lastRow * v.cols);
  let html = '';
  for (let i = from; i < to; i += 1) html += iconItemHTML(v.items[i]);
  v.grid.innerHTML = html;
  v.grid.style.top = `${v.padTop + firstRow * v.rowH}px`;
}

function initVirtualList() {
  const body = els.content.querySelector('.list-body.v-win-list');
  if (!body) return;
  vList = {
    kind: 'list', scroller: body, rows: state.listRows, rowH: LIST_ROW_H,
    rowsEl: body.querySelector('.lv-rows'), topPad: body.querySelector('.lv-top'), botPad: body.querySelector('.lv-bot'),
    first: -1, last: -1,
  };
  syncVirtualList(true);
}

function syncVirtualList(force) {
  const v = vList;
  const st = v.scroller.scrollTop;
  const vh = v.scroller.clientHeight || 700;
  const n = v.rows.length;
  const start = Math.max(0, Math.floor(st / v.rowH));
  const end = Math.min(n, Math.ceil((st + vh) / v.rowH));
  // 滞回：可见范围仍在已渲染窗口内部时不重排 DOM
  if (!force && v.last > v.first && start >= v.first + 1 && end <= v.last - 1) return;
  const first = Math.max(0, start - V_OVERSCAN);
  const last = Math.min(n, end + V_OVERSCAN);
  if (!force && first === v.first && last === v.last) return;
  v.first = first;
  v.last = last;
  let html = '';
  for (let i = first; i < last; i += 1) html += listRowHTML(v.rows[i].item, v.rows[i].depth, i);
  v.rowsEl.innerHTML = html;
  v.topPad.style.height = `${first * v.rowH}px`;
  v.botPad.style.height = `${(n - last) * v.rowH}px`;
}

function initVirtualColumn() {
  const colsEl = [...els.content.querySelectorAll('.col-column[data-vcol="1"]')];
  if (!colsEl.length) return;
  const cd = state.columnData;
  if (!cd) return;
  const virtual = state.search.active || state.location.kind !== 'folder';
  const recs = colsEl.map((el) => {
    const ci = Number(el.dataset.colIndex);
    const isLast = ci === cd.columns.length - 1;
    const items = isLast ? state.items : processItems(cd.columns[ci].raw, {});
    return {
      scroller: el, items, virtual, isLast, isLastColumn: isLast,
      childPath: !isLast ? cd.chain[ci + 1].path : null,
      rowsEl: el.querySelector('.cv-rows'), topPad: el.querySelector('.cv-top'), botPad: el.querySelector('.cv-bot'),
      first: -1, last: -1,
    };
  });
  vList = { kind: 'column', cols: recs };
  syncVirtualColumn(true);
}

function syncVirtualColumn(force) {
  const v = vList;
  for (const rec of v.cols) {
    const st = rec.scroller.scrollTop;
    const vh = rec.scroller.clientHeight || 700;
    const n = rec.items.length;
    const start = Math.max(0, Math.floor(Math.max(0, st - 6) / COL_ROW_H));
    const end = Math.min(n, Math.ceil((Math.max(0, st - 6) + vh) / COL_ROW_H));
    if (!force && rec.last > rec.first && start >= rec.first + 1 && end <= rec.last - 1) continue;
    const first = Math.max(0, start - V_OVERSCAN);
    const last = Math.min(n, end + V_OVERSCAN);
    if (!force && first === rec.first && last === rec.last) continue;
    rec.first = first;
    rec.last = last;
    let html = '';
    for (let i = first; i < last; i += 1) {
      const item = rec.items[i];
      let cls = '';
      if (!rec.isLast && rec.childPath && samePath(item.path, rec.childPath)) cls = 'ancestor';
      else if (state.selection.has(item.path)) cls = 'selected';
      html += columnItemHTML(item, cls, rec.virtual);
    }
    rec.rowsEl.innerHTML = html;
    rec.topPad.style.height = `${Math.max(0, first * COL_ROW_H)}px`;
    rec.botPad.style.height = `${Math.max(0, (n - last) * COL_ROW_H)}px`;
  }
}

function initVirtualGallery() {
  const strip = els.content.querySelector('.gallery-strip.v-win-strip');
  if (!strip) return;
  vList = {
    kind: 'gallery', scroller: strip, items: state.items,
    itemsEl: strip.querySelector('.gv-items'), leftPad: strip.querySelector('.gv-left'), rightPad: strip.querySelector('.gv-right'),
    first: -1, last: -1,
  };
  syncVirtualGallery(true);
}

function syncVirtualGallery(force) {
  const v = vList;
  const n = v.items.length;
  const st = v.scroller.scrollLeft;
  const vw = v.scroller.clientWidth || 900;
  const start = Math.max(0, Math.floor(Math.max(0, st - 16) / GALLERY_ITEM_W));
  const end = Math.min(n, Math.ceil(Math.max(0, st - 16 + vw) / GALLERY_ITEM_W));
  if (!force && v.last > v.first && start >= v.first + 1 && end <= v.last - 1) return;
  const first = Math.max(0, start - V_OVERSCAN);
  const last = Math.min(n, end + V_OVERSCAN);
  if (!force && first === v.first && last === v.last) return;
  v.first = first;
  v.last = last;
  const sel = gallerySelectedItem();
  let html = '';
  for (let i = first; i < last; i += 1) html += galleryStripItemHTML(v.items[i], sel);
  v.itemsEl.innerHTML = html;
  v.leftPad.style.width = `${first * GALLERY_ITEM_W}px`;
  v.rightPad.style.width = `${(n - last) * GALLERY_ITEM_W}px`;
}

function initVirtual() {
  vList = null;
  const view = effectiveView();
  if (view === 'icon') initVirtualIcon();
  else if (view === 'list') initVirtualList();
  else if (view === 'column') initVirtualColumn();
  else if (view === 'gallery') initVirtualGallery();
}

function syncVirtual(force = false) {
  if (!vList) return;
  if (vList.kind === 'icon') syncVirtualIcon(force);
  else if (vList.kind === 'list') syncVirtualList(force);
  else if (vList.kind === 'column') syncVirtualColumn(force);
  else if (vList.kind === 'gallery') syncVirtualGallery(force);
}

function onVirtualScroll(e) {
  if (!vList) return;
  const isCol = vList.kind === 'column' && vList.cols.some((r) => r.scroller === e.target);
  if (e.target !== vList.scroller && !isCol) return;
  if (vScrollRaf) return;
  vScrollRaf = requestAnimationFrame(() => {
    vScrollRaf = 0;
    syncVirtual(false);
  });
}

/** 虚拟模式下把指定路径滚入视口并重排窗口；路径不在当前虚拟数据中时返回 false。 */
function virtualRevealPath(path) {
  if (!vList || !path) return false;
  let changed = false;
  if (vList.kind === 'icon') {
    const idx = vList.items.findIndex((it) => it.path === path);
    if (idx < 0) return false;
    const row = Math.floor(idx / vList.cols);
    const top = vList.padTop + row * vList.rowH;
    const bottom = top + vList.rowH;
    const sc = vList.scroller;
    if (top < sc.scrollTop) sc.scrollTop = Math.max(0, top - 8);
    else if (bottom > sc.scrollTop + sc.clientHeight) sc.scrollTop = bottom - sc.clientHeight + 12;
    changed = true;
  } else if (vList.kind === 'list') {
    const idx = vList.rows.findIndex((r) => r.item.path === path);
    if (idx < 0) return false;
    const top = idx * vList.rowH;
    const bottom = top + vList.rowH;
    const sc = vList.scroller;
    if (top < sc.scrollTop) sc.scrollTop = top;
    else if (bottom > sc.scrollTop + sc.clientHeight) sc.scrollTop = bottom - sc.clientHeight + 8;
    changed = true;
  } else if (vList.kind === 'column') {
    for (const rec of vList.cols) {
      const idx = rec.items.findIndex((it) => it.path === path);
      if (idx < 0) continue;
      const top = 6 + idx * COL_ROW_H;
      const bottom = top + COL_ROW_H;
      const sc = rec.scroller;
      if (top < sc.scrollTop || bottom > sc.scrollTop + sc.clientHeight) sc.scrollTop = Math.max(0, top - 120);
      changed = true;
      break;
    }
    if (!changed) return false;
  } else if (vList.kind === 'gallery') {
    const idx = vList.items.findIndex((it) => it.path === path);
    if (idx < 0) return false;
    const left = 16 + idx * GALLERY_ITEM_W;
    const right = left + GALLERY_ITEM_W;
    const sc = vList.scroller;
    if (left < sc.scrollLeft || right > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = Math.max(0, left - GALLERY_ITEM_W * 2);
    changed = true;
  }
  if (changed) syncVirtual(true);
  return changed;
}

let vResizeTimer = 0;
window.addEventListener('resize', () => {
  if (!vList || vList.kind !== 'icon') return;
  clearTimeout(vResizeTimer);
  vResizeTimer = setTimeout(() => {
    if (vList && vList.kind === 'icon' && els.content.querySelector('.view-icon.v-win-mode')) renderContent({ preserveScroll: true });
  }, 140);
});

function renderContent({ preserveScroll = false } = {}) {
  const saved = preserveScroll ? captureScroll() : null;
  if (effectiveView() === 'gallery' && state.items.length) ensureGallerySelection();
  rebuildIndex();
  els.content.innerHTML = renderViewHTML();
  els.content.dataset.view = effectiveView();
  initVirtual();
  if (saved) restoreScroll(saved);
  if (effectiveView() === 'column') {
    const viewCol = els.content.querySelector('.view-column');
    if (viewCol && !saved) viewCol.scrollLeft = viewCol.scrollWidth;
    if (vList && vList.kind === 'column') {
      // 虚拟列：先把选中项 / 当前路径的祖先项滚到可见位置，再让浏览器做 nearest 对齐
      const cd = state.columnData;
      let changed = false;
      if (cd) {
        for (let ci = 0; ci < vList.cols.length; ci += 1) {
          const rec = vList.cols[ci];
          const idx = rec.childPath
            ? rec.items.findIndex((it) => samePath(it.path, rec.childPath))
            : rec.items.findIndex((it) => state.selection.has(it.path));
          if (idx < 0) continue;
          const top = 6 + idx * COL_ROW_H;
          const sc = rec.scroller;
          const vh = sc.clientHeight || 700;
          if (top < sc.scrollTop || top + COL_ROW_H > sc.scrollTop + vh) {
            sc.scrollTop = Math.max(0, top - vh / 2 + COL_ROW_H / 2);
            changed = true;
          }
        }
      }
      if (changed) syncVirtual(true);
    }
    const selectedCol = els.content.querySelector('.col-item.selected');
    if (selectedCol) selectedCol.scrollIntoView({ block: 'nearest' });
    kickPreviewLoads(els.content);
  } else if (effectiveView() === 'gallery') {
    kickGalleryLoads();
    if (!saved) {
      const gsel = gallerySelectedItem();
      if (gsel && vList && vList.kind === 'gallery') virtualRevealPath(gsel.path);
      const stripEl = els.content.querySelector('.strip-item.selected');
      if (stripEl) stripEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Sorting & filtering                                                 */
/* ------------------------------------------------------------------ */

function nameCompare(a, b) {
  return String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' });
}

function compareItems(a, b, { foldersTop = state.keepFoldersTop, dir = state.sortDir, key = state.sortKey } = {}) {
  if (foldersTop && a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
  const sign = dir === 'desc' ? -1 : 1;
  const isTrash = state.location.kind === 'trash';
  const dateOf = (it) => (isTrash ? (it.deletedAt || it.mtime || 0) : (it.mtime || 0));
  let r = 0;
  if (key === 'date') r = dateOf(a) - dateOf(b);
  else if (key === 'size') r = (a.size || 0) - (b.size || 0);
  else if (key === 'kind') r = String(a.kind || '').localeCompare(String(b.kind || ''), undefined, { numeric: true, sensitivity: 'base' });
  else r = nameCompare(a, b);
  if (r === 0) r = nameCompare(a, b);
  return r * sign;
}

function processItems(raw, opts = {}) {
  const { foldersTop = state.keepFoldersTop, filterHidden = true } = opts;
  let arr = raw || [];
  if (filterHidden && !state.showHidden && !state.search.active) arr = arr.filter((i) => !i.hidden);
  const ft = state.search.active ? false : foldersTop;
  return arr.slice().sort((a, b) => compareItems(a, b, { foldersTop: ft }));
}

function reSortAll() {
  if (state.search.active) {
    state.items = processItems(state.search.items, { foldersTop: false, filterHidden: false });
  } else {
    state.items = processItems(state.rawItems);
  }
}

function setSort(key, dir) {
  if (!['name', 'date', 'size', 'kind'].includes(key)) return;
  const nextDir = dir || (state.sortKey === key ? (state.sortDir === 'asc' ? 'desc' : 'asc') : 'asc');
  state.sortKey = key;
  state.sortDir = nextDir;
  savePrefs();
  reSortAll();
  pruneSelection();
  render();
}

function setView(view) {
  if (!VIEW_KEYS.includes(view) || state.view === view) return;
  state.view = view;
  savePrefs();
  updateViewSwitch();
  if (view === 'column' && !state.search.active && state.location.kind === 'folder' && !state.columnData) {
    buildColumnData().then(() => { if (state.view === 'column') render(); });
  }
  if (view === 'list' && state.expanded.size) { /* children are already cached */ }
  render();
}

function toggleHidden() {
  state.showHidden = !state.showHidden;
  savePrefs();
  const cc = $('#ccPopover');
  if (cc) syncCCPopover(cc);
  reSortAll();
  state.childCache = new Map(state.childCache); // no-op, raw children are re-filtered on render
  if (!state.search.active) pruneSelection();
  render();
  syncSettingsUI();
}

/* ------------------------------------------------------------------ */
/* Loading, errors & refreshing                                        */
/* ------------------------------------------------------------------ */

function setLoading(b) {
  state.loading = b;
  els.content.classList.toggle('is-loading', b);
  updateStatus();
}

function handleLoadError(err) {
  state.error = err || { message: 'Something went wrong.' };
  const loc = state.location;
  let name = 'Folder';
  if (loc.kind === 'folder') name = pathParts(loc.path).slice(-1)[0].name || loc.path;
  else if (loc.kind === 'trash') name = 'Trash';
  else if (loc.kind === 'tag') name = TAG_LABELS[loc.tag] || 'Tag';
  state.errorTitle = name;
  state.rawItems = [];
  state.items = [];
  state.listRows = [];
  state.columnData = null;
  state.childCache.clear();
  state.selection.clear();
  state.lastSelected = null;
  state.loading = false;
  els.content.classList.remove('is-loading');
  render();
}

function allVisiblePaths() {
  const out = new Set(state.items.map((i) => i.path));
  for (const rows of state.childCache.values()) for (const it of rows) out.add(it.path);
  if (state.columnData) for (const col of state.columnData.columns) for (const it of col.raw) out.add(it.path);
  return out;
}

function pruneSelection() {
  if (!state.selection.size) {
    if (state.lastSelected) {
      const low = new Map([...allVisiblePaths()].map((p) => [normKey(p), p]));
      state.lastSelected = low.get(normKey(state.lastSelected)) || null;
    }
    return;
  }
  const valid = allVisiblePaths();
  const low = new Map([...valid].map((p) => [normKey(p), p]));
  const next = new Set();
  for (const p of state.selection) {
    if (valid.has(p)) next.add(p);
    else if (low.has(normKey(p))) next.add(low.get(normKey(p)));
  }
  state.selection = next;
  if (state.lastSelected && !next.has(state.lastSelected)) {
    const m = low.get(normKey(state.lastSelected));
    state.lastSelected = m || (next.size ? [...next][next.size - 1] : null);
  }
}

function applyPendingSelection(paths) {
  const wanted = new Set((paths || []).map(normKey));
  const hits = [];
  for (const p of allVisiblePaths()) if (wanted.has(normKey(p)) && !hits.includes(p)) hits.push(p);
  if (hits.length) {
    state.selection = new Set(hits);
    state.lastSelected = hits[hits.length - 1];
  }
}

async function reloadExpanded(seq) {
  const wanted = state.expanded;
  if (!wanted.size) { state.childCache.clear(); return; }
  state.childCache.clear();
  const next = new Set();
  let frontier = state.items;
  for (let depth = 0; depth < 6 && frontier.length; depth += 1) {
    const dirs = frontier.filter((it) => it.isDirectory && wanted.has(it.path));
    if (!dirs.length) break;
    const results = await Promise.all(dirs.map(async (d) => {
      try {
        const listing = await api(`/api/list?path=${encodeURIComponent(d.path)}`);
        return { path: d.path, items: listing.items };
      } catch { return null; }
    }));
    if (seq !== refreshSeq) return;
    frontier = [];
    for (const r of results) {
      if (!r) continue;
      next.add(r.path);
      state.childCache.set(r.path, r.items);
      for (const k of r.items) if (k.isDirectory && wanted.has(k.path)) frontier.push(k);
    }
  }
  state.expanded = next;
}

async function refresh({ keepSelection = true, pendingSelect = null, silent = false } = {}) {
  if (!state.info) return;
  if (state.search.active) {
    await runSearch(state.search.query, { immediate: true });
    return;
  }
  const seq = ++refreshSeq;
  setLoading(true);
  try {
    let raw = [];
    const loc = state.location;
    if (loc.kind === 'folder') {
      const listing = await api(`/api/list?path=${encodeURIComponent(loc.path)}`);
      if (seq !== refreshSeq) return;
      state.listing = listing;
      state.cwd = listing.path;
      loc.path = listing.path;
      raw = listing.items;
    } else if (loc.kind === 'trash') {
      const res = await api('/api/trash');
      if (seq !== refreshSeq) return;
      raw = res.items;
      state.listing = null;
      state.cwd = null;
      state.info.trashCount = res.items.length;
    } else if (loc.kind === 'tag') {
      const res = await api(`/api/tag-files?tag=${encodeURIComponent(loc.tag)}`);
      if (seq !== refreshSeq) return;
      raw = res.items;
      state.listing = null;
      state.cwd = null;
    }
    state.error = null;
    state.errorTitle = null;
    state.rawItems = raw;
    state.items = processItems(raw);
    state.columnData = null;
    if (!keepSelection) state.selection.clear();
    const sel = pendingSelect || state.pendingSelect;
    state.pendingSelect = null;
    if (loc.kind === 'folder') {
      await buildColumnData();
      if (seq !== refreshSeq) return;
    }
    if (state.expanded.size) await reloadExpanded(seq);
    if (seq !== refreshSeq) return;
    pruneSelection();
    if (sel) applyPendingSelection(sel);
    state.lastRefresh = Date.now();
    syncWatcher(loc.kind === 'folder' ? state.cwd : null);
    persistLocation();
    render();
  } catch (err) {
    if (seq !== refreshSeq) return;
    handleLoadError(err);
  } finally {
    if (seq === refreshSeq) setLoading(false);
  }
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function normalizeLocator(target) {
  if (typeof target === 'string') return { kind: 'folder', path: target };
  if (!target || typeof target !== 'object') return null;
  if (target.kind === 'folder' && target.path) return { kind: 'folder', path: target.path };
  if (target.kind === 'trash') return { kind: 'trash' };
  if (target.kind === 'tag' && TAG_COLORS.includes(target.tag)) return { kind: 'tag', tag: target.tag };
  return null;
}
function locationsEqual(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'folder') return samePath(a.path, b.path);
  if (a.kind === 'tag') return a.tag === b.tag;
  return true;
}
function persistLocation() {
  try { localStorage.setItem(LOCATION_KEY, JSON.stringify(state.location)); } catch { /* ignore */ }
}
function readSavedLocation() {
  try { return normalizeLocator(JSON.parse(localStorage.getItem(LOCATION_KEY) || 'null')); } catch { return null; }
}

function resetForLocation(loc) {
  state.location = loc;
  state.selection = new Set();
  state.lastSelected = null;
  state.pendingSelect = null;
  state.expanded = new Set();
  state.childCache.clear();
  state.columnData = null;
  state.listing = null;
  state.error = null;
  state.errorTitle = null;
  state.rawItems = [];
  state.items = [];
  state.listRows = [];
  state.cwd = loc.kind === 'folder' ? loc.path : null;
}

async function navigate(target, { push = true, select = null } = {}) {
  const loc = normalizeLocator(target);
  if (!loc) return;
  exitSearch({ silent: true });
  const changed = !locationsEqual(loc, state.location) || !!state.error;
  if (push) {
    const cur = state.history[state.historyIndex];
    if (!cur || !locationsEqual(cur, loc)) {
      state.history = state.history.slice(0, state.historyIndex + 1);
      state.history.push({ ...loc });
      state.historyIndex = state.history.length - 1;
    }
  }
  if (changed) resetForLocation(loc);
  state.pendingSelect = null;
  updateChrome();
  updateSidebarActive();
  await refresh({ keepSelection: false, pendingSelect: select });
}

async function applyHistoryLocation(loc, select = null) {
  const normalized = normalizeLocator(loc);
  if (!normalized) return;
  exitSearch({ silent: true });
  resetForLocation(normalized);
  updateChrome();
  updateSidebarActive();
  await refresh({ keepSelection: false, pendingSelect: select });
}

async function goBack() {
  if (state.historyIndex <= 0) return;
  state.historyIndex -= 1;
  await applyHistoryLocation(state.history[state.historyIndex]);
}
async function goForward() {
  if (state.historyIndex >= state.history.length - 1) return;
  state.historyIndex += 1;
  await applyHistoryLocation(state.history[state.historyIndex]);
}
async function goUp() {
  if (state.location.kind === 'trash') return;
  if (state.location.kind === 'tag') { await navigate(state.info ? state.info.home : null); return; }
  if (state.search.active) { exitSearch(); return; }
  const parent = state.listing && state.listing.parent != null ? state.listing.parent : (state.cwd ? parentDirOf(state.cwd) : null);
  if (!parent) return;
  await navigate(parent);
}

/* ------------------------------------------------------------------ */
/* Selection                                                           */
/* ------------------------------------------------------------------ */

function scrollPathIntoView(path) {
  if (vList && virtualRevealPath(path)) return;
  const el = [...els.content.querySelectorAll('[data-path]')].find((n) => n.dataset.path === path);
  if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateColumnPreview() {
  const viewCol = els.content.querySelector('.view-column');
  if (!viewCol) return;
  const sel = [...state.selection].map(findItem).filter(Boolean);
  const old = viewCol.querySelector('.col-preview');
  if (sel.length === 1 && !sel[0].isDirectory) {
    if (old && old.dataset.previewPath === sel[0].path) return;
    if (old) old.remove();
    const div = document.createElement('div');
    div.className = 'col-preview';
    div.dataset.previewPath = sel[0].path;
    div.innerHTML = previewInnerHTML(sel[0]);
    viewCol.appendChild(div);
    kickPreviewLoads(div);
    viewCol.scrollLeft = viewCol.scrollWidth;
  } else if (old) {
    old.remove();
  }
}

function syncSelection({ scroll = false } = {}) {
  const view = effectiveView();
  if (view === 'gallery') {
    updateGalleryStage();
  } else {
    $$('[data-path]', els.content).forEach((el) => {
      if (el.classList.contains('strip-item')) return;
      const p = el.dataset.path;
      if (!p) return;
      const selected = state.selection.has(p) && !(view === 'column' && el.classList.contains('ancestor'));
      el.classList.toggle('selected', selected);
    });
    if (view === 'column') updateColumnPreview();
  }
  updateStatus();
  if (scroll) scrollPathIntoView(state.lastSelected || [...state.selection][state.selection.size - 1]);
}

function selectOnly(path, { scroll = false } = {}) {
  if (!findItem(path)) return;
  state.selection = new Set([path]);
  state.lastSelected = path;
  syncSelection({ scroll });
}
function toggleSelect(path) {
  if (!findItem(path)) return;
  if (state.selection.has(path)) state.selection.delete(path);
  else state.selection.add(path);
  state.lastSelected = path;
  syncSelection();
}
function selectRange(path) {
  const order = visibleOrderedPaths();
  const targetIdx = order.indexOf(path);
  if (targetIdx < 0) return;
  let anchor = state.lastSelected && order.includes(state.lastSelected) ? state.lastSelected : null;
  if (!anchor) anchor = state.selection.size ? [...state.selection][state.selection.size - 1] : null;
  if (!anchor || !order.includes(anchor)) { selectOnly(path); return; }
  const a = order.indexOf(anchor);
  const [lo, hi] = a <= targetIdx ? [a, targetIdx] : [targetIdx, a];
  const next = new Set();
  for (let i = lo; i <= hi; i += 1) next.add(order[i]);
  state.selection = next;
  syncSelection();
}
function selectAll() {
  const order = visibleOrderedPaths();
  if (!order.length) return;
  state.selection = new Set(order);
  if (!state.lastSelected || !state.selection.has(state.lastSelected)) state.lastSelected = order[0];
  syncSelection();
}
function clearSelection() {
  if (!state.selection.size) return;
  state.selection = new Set();
  state.lastSelected = null;
  syncSelection();
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

function searchBaseDir() {
  if (state.location.kind === 'folder' && state.cwd) return state.cwd;
  return state.info ? state.info.home : null;
}

function exitSearch({ silent = false } = {}) {
  clearTimeout(searchTimer);
  const had = state.search.active || els.searchInput.value;
  state.search.active = false;
  state.search.query = '';
  state.search.items = [];
  state.search.truncated = false;
  state.search.loading = false;
  state.search.seq += 1;
  els.searchInput.value = '';
  els.searchClear.hidden = true;
  if (!had || silent) return;
  state.selection = new Set();
  state.lastSelected = null;
  state.error = null;
  state.items = processItems(state.rawItems);
  render();
}

function showSearchPending() {
  state.selection = new Set();
  state.lastSelected = null;
  state.expanded = new Set();
  state.items = [];
  state.listRows = [];
  state.columnData = null;
  state.error = null;
  updateToolbar();
  updatePathbar();
  updateStatus();
  renderContent();
  els.content.classList.add('is-loading');
}

function onSearchInput() {
  const q = els.searchInput.value.trim();
  els.searchClear.hidden = !els.searchInput.value;
  clearTimeout(searchTimer);
  if (!q) { exitSearch(); return; }
  state.search.active = true;
  state.search.query = q;
  state.search.base = searchBaseDir();
  state.search.loading = true;
  state.search.seq += 1;
  state.loading = false;
  showSearchPending();
  searchTimer = setTimeout(() => { runSearch(q); }, 230);
}

async function runSearch(query, { immediate = false } = {}) {
  query = (query || '').trim();
  if (!query) { exitSearch(); return; }
  clearTimeout(searchTimer);
  if (!state.search.active || state.search.query !== query) {
    state.search.active = true;
    state.search.query = query;
    state.search.base = searchBaseDir();
  }
  const seq = ++state.search.seq;
  state.search.loading = true;
  state.loading = false;
  state.search.base = state.search.base || searchBaseDir();
  showSearchPending();
  try {
    const base = state.search.base || searchBaseDir();
    const res = await api(`/api/search?path=${encodeURIComponent(base)}&q=${encodeURIComponent(query)}&hidden=1`);
    if (seq !== state.search.seq || !state.search.active) return;
    state.search.items = res.items || [];
    state.search.truncated = !!res.truncated;
    state.search.base = res.base || base;
    state.search.loading = false;
    state.items = processItems(state.search.items, { foldersTop: false, filterHidden: false });
    els.content.classList.remove('is-loading');
    render();
  } catch (err) {
    if (seq !== state.search.seq || !state.search.active) return;
    state.search.loading = false;
    state.error = err;
    state.errorTitle = 'Search';
    state.items = [];
    els.content.classList.remove('is-loading');
    render();
  }
}

function focusSearch() {
  els.searchInput.focus();
  els.searchInput.select();
}

/* ------------------------------------------------------------------ */
/* Chrome: toolbar title, view switch, path bar, status                */
/* ------------------------------------------------------------------ */

function locationTitle() {
  if (state.search.active) return `Searching “${state.search.query}”`;
  const loc = state.location;
  if (loc.kind === 'trash') return 'Trash';
  if (loc.kind === 'tag') return TAG_LABELS[loc.tag] || 'Tag';
  if (state.listing && samePath(state.listing.path, state.cwd)) return state.listing.name || 'Finder';
  if (state.cwd) {
    const parts = pathParts(state.cwd);
    return (parts[parts.length - 1] && parts[parts.length - 1].name) || 'Finder';
  }
  return 'Finder';
}

function updateViewSwitch() {
  $$('.vs-btn', els.viewSwitch).forEach((b) => {
    const on = b.dataset.view === state.view;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function updateToolbar() {
  const title = locationTitle();
  els.tbTitleText.textContent = title;
  document.title = state.windowState === 'closed' ? 'Finder' : `${title} — Finder`;
  els.btnBack.disabled = state.historyIndex <= 0;
  els.btnForward.disabled = state.historyIndex >= state.history.length - 1;
  updateViewSwitch();
  els.searchClear.hidden = !els.searchInput.value;
  const loc = state.location;
  let canUp = false;
  if (loc.kind === 'folder') canUp = !!(state.listing && state.listing.parent != null ? true : (state.listing ? false : parentDirOf(state.cwd || state.cwd || '')));
  else if (loc.kind === 'tag') canUp = true;
  els.tbTitle.disabled = !canUp;
  els.tbTitle.title = loc.kind === 'trash' ? 'Trash' : (canUp ? 'Go to enclosing folder' : locationTitle());
}

function pathSegIcon(part, index) {
  const sp = specialForPath(part.path);
  if (sp && SPECIAL_GLYPH[sp]) return glyph(SPECIAL_GLYPH[sp], 14);
  if (index === 0) return glyph('drive', 14);
  return '';
}
function pathSegHTML(part, index) {
  return `<button class="path-seg" type="button" data-nav-path="${esc(part.path)}" title="${esc(part.path)}">${pathSegIcon(part, index)}<span>${esc(part.name)}</span></button>`;
}
function pathSepHTML() {
  return `<span class="path-sep">${glyph('chevron-right', 11)}</span>`;
}

function updatePathbar() {
  els.bottomBar.classList.toggle('path-hidden', !state.showPathbar);
  if (!state.showPathbar) { els.pathbar.innerHTML = ''; return; }
  const loc = state.location;
  if (state.search.active) {
    const abs = state.search.base || state.cwd || '';
    els.pathbar.innerHTML = abs ? pathParts(abs).map(pathSegHTML).join(pathSepHTML()) : '';
    return;
  }
  if (loc.kind === 'trash') {
    els.pathbar.innerHTML = `<span class="path-seg">${glyph('trash', 14)}<span>Trash</span></span>`;
    return;
  }
  if (loc.kind === 'tag') {
    els.pathbar.innerHTML = `<span class="path-seg"><span class="tag-dot sm tc-${loc.tag}"></span><span>${esc(TAG_LABELS[loc.tag] || '')}</span></span>`;
    return;
  }
  const abs = state.cwd || loc.path;
  els.pathbar.innerHTML = abs ? pathParts(abs).map(pathSegHTML).join(pathSepHTML()) : '';
}

function updateStatus() {
  if (!els.statusText) return;
  let html = '';
  const total = state.items.length;
  const selCount = selectedItems().length;
  if (state.error) html = '';
  else if (state.loading && !total) html = 'Loading…';
  else if (state.search.active) {
    if (state.search.loading) html = 'Searching…';
    else {
      html = esc(`${total} ${total === 1 ? 'result' : 'results'}${state.search.truncated ? '+' : ''}`);
      if (selCount) html = `${selCount} of ${total} selected`;
    }
  } else if (selCount > 0) {
    html = `${selCount} of ${total} selected`;
  } else {
    const label = plural(total, 'item');
    const loc = state.location;
    if (loc.kind === 'folder' && state.listing && state.listing.free != null) {
      html = `${label}<span class="st-sep">,</span>${esc(formatBytes(state.listing.free))} available`;
    } else {
      html = label;
    }
  }
  els.statusText.innerHTML = html;
}

function updateChrome() {
  updateToolbar();
  updatePathbar();
  updateStatus();
}

function render() {
  updateToolbar();
  updatePathbar();
  renderContent();
  updateStatus();
  updateSidebarActive();
  updateDockState();
  syncSettingsUI();
}

/* ------------------------------------------------------------------ */
/* Window chrome, sidebar layout toggles                              */
/* ------------------------------------------------------------------ */

function applySidebarState() {
  els.win.classList.toggle('sidebar-hidden', !state.showSidebar);
  els.win.style.setProperty('--sidebar-w', `${state.sidebarWidth}px`);
}
function toggleSidebar() {
  state.showSidebar = !state.showSidebar;
  savePrefs();
  applySidebarState();
  syncSettingsUI();
}
function togglePathbar() {
  state.showPathbar = !state.showPathbar;
  savePrefs();
  updatePathbar();
  syncSettingsUI();
}
function toggleZoom() {
  if (tauriWindow) { tauriWindow.toggleMaximize(); return; }
  state.zoomed = !state.zoomed;
  els.win.classList.toggle('is-zoomed', state.zoomed);
}
function setWindowState(s) {
  state.windowState = s;
  els.win.classList.toggle('is-minimized', s !== 'normal');
  updateDockState();
  updateToolbar();
}
function restoreWindow() {
  if (state.windowState === 'normal') { bounceDock('finder'); return; }
  setWindowState('normal');
  refresh({ silent: true });
}
function toggleMinimize() {
  if (state.windowState === 'normal') setWindowState('minimized');
  else if (state.windowState === 'minimized') restoreWindow();
}

/* ------------------------------------------------------------------ */
/* Dialogs                                                             */
/* ------------------------------------------------------------------ */

function truncate(s, n) {
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s;
}

function dialogCardHTML({ iconHTML = '', title, message = '', input = null, confirmLabel = 'OK', cancelLabel = null, danger = false }) {
  return `<div class="mac-dialog" role="alertdialog" aria-modal="true">
    <div class="mac-dialog-body">
      ${iconHTML ? `<div class="mac-dialog-icon">${iconHTML}</div>` : ''}
      <h2>${esc(title)}</h2>
      ${message ? `<p>${esc(message)}</p>` : ''}
      ${input ? `<div class="field-wrap"><input class="dialog-input" type="text" spellcheck="false" autocomplete="off" value="${esc(input.value || '')}"></div><div class="dialog-error"></div>` : ''}
    </div>
    <div class="mac-dialog-actions">
      ${cancelLabel ? `<button class="mac-btn" type="button" data-dialog="cancel">${esc(cancelLabel)}</button>` : ''}
      <button class="mac-btn ${danger ? 'danger' : 'primary'}" type="button" data-dialog="confirm">${esc(confirmLabel)}</button>
    </div>
  </div>`;
}

function runDialog(opts) {
  const {
    iconHTML = '', title = '', message = '', input = null, confirmLabel = 'OK', cancelLabel = null,
    danger = false, validate = null, selectBase = false,
  } = opts;
  return new Promise((resolve) => {
    const layer = createOverlayLayer(dialogCardHTML({ iconHTML, title, message, input, confirmLabel, cancelLabel, danger }));
    const el = layer.firstElementChild;
    const inputEl = el.querySelector('.dialog-input');
    const errEl = el.querySelector('.dialog-error');
    const confirmBtn = el.querySelector('[data-dialog="confirm"]');
    const cancelBtn = el.querySelector('[data-dialog="cancel"]');
    const cancelValue = input ? null : (cancelLabel ? false : true);
    let entry = null;
    let done = false;
    let busy = false;
    let result = cancelValue;

    const finish = (value) => {
      if (done) return;
      done = true;
      result = value;
      closeModal(entry, { immediate: true });
    };
    const submit = async () => {
      if (done || busy) return;
      if (!input) { finish(true); return; }
      const raw = inputEl.value;
      const value = raw.trim();
      if (validate) {
        busy = true;
        let msg = null;
        try { msg = await validate(value, raw); } catch (err) { msg = err.message || 'Invalid value.'; }
        busy = false;
        if (done) return;
        if (msg) {
          if (errEl) errEl.textContent = msg;
          inputEl.focus();
          return;
        }
      }
      finish(value);
    };

    confirmBtn.addEventListener('click', submit);
    if (cancelBtn) cancelBtn.addEventListener('click', () => { if (!busy) finish(cancelValue); });

    entry = registerModal({
      layer, el,
      onKey: (e) => {
        if (e.key === 'Escape') { e.preventDefault(); if (!busy) finish(cancelValue); }
        else if (e.key === 'Enter') { e.preventDefault(); submit(); }
      },
      onClose: () => resolve(result),
    });

    if (inputEl) {
      inputEl.focus();
      const v = inputEl.value;
      let selEnd = v.length;
      if (selectBase && v) {
        const dot = v.lastIndexOf('.');
        if (dot > 0) selEnd = dot;
      }
      try { inputEl.setSelectionRange(0, selEnd); } catch { /* ignore */ }
      inputEl.addEventListener('input', () => { if (errEl) errEl.textContent = ''; });
    }
  });
}

function openAlert(title, message = '') {
  return runDialog({ iconHTML: glyph('alert', 46), title, message, confirmLabel: 'OK' });
}

function openPrompt({ iconHTML = '', title, message = '', value = '', confirmLabel = 'OK', cancelLabel = 'Cancel', validate = null, selectBase = false }) {
  return runDialog({ iconHTML, title, message, input: { value }, confirmLabel, cancelLabel, validate, selectBase });
}

function openConfirm({ title, message = '', confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, iconHTML = '' }) {
  return runDialog({ iconHTML, title, message, confirmLabel, cancelLabel, danger });
}

function validateItemName(name, raw) {
  const win = state.info && state.info.platform === 'win32';
  if (!name) return 'The name can’t be empty.';
  if (name === '.' || name === '..') return `The name “${name}” can’t be used. Please choose a different name.`;
  if ((win ? /[\\/:*?"<>|]/ : /\//).test(raw)) {
    return win
      ? 'Names can’t contain any of these characters: \\ / : * ? “ < > |'
      : 'Names can’t contain a slash “/”.';
  }
  if (/[\u0000-\u001f]/.test(raw)) return 'Names can’t contain control characters.';
  if (raw.length > 255) return 'The name is too long.';
  return null;
}

function formatLogTime(ms) {
  const d = new Date(ms || 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function openActivityLog() {
  let entries = [];
  try { entries = await api('/api/journal'); }
  catch (err) { openAlert('The activity log couldn’t be loaded.', err.message); return; }
  entries = Array.isArray(entries) ? entries : [];
  const rows = entries.length
    ? entries.map((e) => `<div class="log-row"><span class="log-time">${esc(formatLogTime(e.at))}</span>` +
        `<span class="log-kind">${esc(String(e.kind || '').replace(/[_-]/g, ' '))}</span>` +
        `<span class="log-summary">${esc(e.summary || '')}</span></div>`).join('')
    : '<div class="log-empty">No operations have been recorded yet.</div>';
  return new Promise((resolve) => {
    const layer = createOverlayLayer(
      `<div class="mac-dialog log-dialog" role="dialog" aria-modal="true">` +
        `<div class="log-head"><h2>Activity Log</h2><span class="log-sub">${entries.length ? `${entries.length === 1 ? '1 entry' : `${entries.length} entries`} · newest first` : 'Empty'}</span></div>` +
        `<div class="log-list">${rows}</div>` +
        `<div class="mac-dialog-actions"><button class="mac-btn" type="button" data-dialog="confirm">Done</button></div>` +
      `</div>`
    );
    const el = layer.firstElementChild;
    let entry = null;
    const finish = () => closeModal(entry, { immediate: true });
    el.querySelector('[data-dialog="confirm"]').addEventListener('click', finish);
    layer.addEventListener('mousedown', (e) => { if (e.target === layer) finish(); });
    entry = registerModal({
      layer, el,
      onKey: (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); finish(); } },
      onClose: () => resolve(),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Opening items                                                       */
/* ------------------------------------------------------------------ */

async function openWithDefault(item) {
  if (!item) return;
  try {
    await api('/api/open', { method: 'POST', body: { path: item.path } });
    showToast(`Opening “${truncate(item.name, 40)}”…`, { duration: 2400 });
  } catch (err) {
    openAlert('The item couldn’t be opened.', err.message);
  }
}

async function revealItem(item) {
  if (!item) return;
  try {
    await api('/api/reveal', { method: 'POST', body: { path: item.path } });
  } catch (err) {
    openAlert('The item couldn’t be revealed.', err.message);
  }
}

function isPreviewable(item) {
  return !!(item && !item.isDirectory && (item.isImage || item.isText || item.isPdf || item.isAudio || item.isVideo || isDocxItem(item)));
}

async function openItem(item) {
  if (!item) return;
  if (item.isDirectory) {
    if (state.location.kind === 'trash') { openQuickLook(item); return; }
    await navigate({ kind: 'folder', path: item.path });
    return;
  }
  if (isPreviewable(item)) { openQuickLook(item); return; }
  await openWithDefault(item);
}

/* ------------------------------------------------------------------ */
/* New folder & rename                                                 */
/* ------------------------------------------------------------------ */

let inlineRenameState = null;

async function newFolder() {
  if (state.location.kind !== 'folder' || !state.cwd || state.search.active) {
    showToast('New folders can’t be created here.', { duration: 2600 });
    return;
  }
  try {
    const res = await api('/api/mkdir', { method: 'POST', body: { parent: state.cwd } });
    state.pendingSelect = [res.path];
    state.lastSelected = res.path;
    await refresh({ keepSelection: false });
    const created = findItem(res.path) || { name: res.name, path: res.path, isDirectory: true, ext: '' };
    if (effectiveView() === 'icon' || effectiveView() === 'list') startInlineRename(res.path, { isNew: true, fallbackItem: created });
    else renameWithDialog(created);
  } catch (err) {
    openAlert('The folder couldn’t be created.', err.message);
  }
}

async function undoRename(fromName, currentPath) {
  try {
    const res = await api('/api/rename', { method: 'POST', body: { path: currentPath, newName: fromName } });
    setTagMap(res.tags);
    state.pendingSelect = [res.path];
    state.lastSelected = res.path;
    await refresh({ keepSelection: false });
  } catch (err) {
    openAlert('The rename couldn’t be undone.', err.message);
  }
}

async function renameWithDialog(item) {
  if (!item) return;
  const oldName = item.name;
  const value = await openPrompt({
    iconHTML: fileIcon(item, { size: 64 }),
    title: `Rename “${truncate(oldName, 26)}”`,
    message: 'Enter a new name for this item:',
    value: oldName,
    confirmLabel: 'Rename',
    selectBase: !item.isDirectory && !!item.ext,
    validate: (name, raw) => validateItemName(name, raw),
  });
  if (value == null || value === oldName) return;
  try {
    const res = await api('/api/rename', { method: 'POST', body: { path: item.path, newName: value } });
    setTagMap(res.tags);
    state.pendingSelect = [res.path];
    state.lastSelected = res.path;
    await refresh({ keepSelection: false });
    showToast(`Renamed to “${truncate(res.name, 34)}”`, {
      actionLabel: 'Undo',
      onAction: () => undoRename(oldName, res.path),
    });
  } catch (err) {
    await openAlert(`The name “${truncate(value, 30)}” couldn’t be used.`, err.message);
  }
}

function startInlineRename(path, { isNew = false, fallbackItem = null } = {}) {
  if (inlineRenameState) return;
  const item = findItem(path) || fallbackItem;
  if (!item) return;
  const view = effectiveView();
  if ((view !== 'icon' && view !== 'list') || state.location.kind === 'trash' || state.error) {
    renameWithDialog(item);
    return;
  }
  const el = [...els.content.querySelectorAll(view === 'icon' ? '.icon-item' : '.list-row')].find((n) => n.dataset.path === path);
  const textEl = el ? el.querySelector(view === 'icon' ? '.icon-label' : '.cell-name-text') : null;
  if (!el || !textEl) { renameWithDialog(item); return; }
  const oldName = item.name;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rename-input';
  input.value = oldName;
  input.spellcheck = false;
  input.autocomplete = 'off';
  textEl.innerHTML = '';
  textEl.appendChild(input);

  let ext = '';
  if (!item.isDirectory && item.ext) ext = `.${item.ext}`;
  if (ext && oldName.toLowerCase().endsWith(ext.toLowerCase())) {
    input.setSelectionRange(0, oldName.length - ext.length);
  } else {
    input.setSelectionRange(0, oldName.length);
  }

  let done = false;
  inlineRenameState = { path, input };
  input.focus();
  input.setSelectionRange(0, Math.max(0, input.selectionEnd));

  const finish = async (commit) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    inlineRenameState = null;
    if (!commit || !value || value === oldName) { renderContent({ preserveScroll: true }); return; }
    input.disabled = true;
    try {
      const res = await api('/api/rename', { method: 'POST', body: { path, newName: value } });
      setTagMap(res.tags);
      state.pendingSelect = [res.path];
      state.lastSelected = res.path;
      await refresh({ keepSelection: false });
      if (!isNew) {
        showToast(`Renamed to “${truncate(res.name, 34)}”`, {
          actionLabel: 'Undo',
          onAction: () => undoRename(oldName, res.path),
        });
      }
    } catch (err) {
      renderContent({ preserveScroll: true });
      await openAlert(`The name “${truncate(value, 30)}” couldn’t be used.`, err.message);
    }
  };

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => { if (!done) finish(true); });
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  input.addEventListener('mousedown', (e) => e.stopPropagation());
}

function renameSelected() {
  if (inlineRenameState) return;
  const sel = selectedItems();
  if (sel.length !== 1) return;
  const item = sel[0];
  if (state.location.kind === 'trash') { showToast('Items in the Trash can’t be renamed.', { duration: 2600 }); return; }
  if ((effectiveView() === 'icon' || effectiveView() === 'list') && state.items.includes(item)) startInlineRename(item.path);
  else renameWithDialog(item);
}

/* ------------------------------------------------------------------ */
/* Duplicate                                                           */
/* ------------------------------------------------------------------ */

async function duplicateSelection() {
  if (state.location.kind === 'trash') return;
  const sel = selectedItems();
  if (!sel.length) return;
  try {
    const res = await api('/api/duplicate', { method: 'POST', body: { paths: sel.map((i) => i.path) } });
    setTagMap(res.tags);
    state.pendingSelect = res.results.map((r) => r.to);
    state.lastSelected = state.pendingSelect[state.pendingSelect.length - 1] || null;
    await refresh({ keepSelection: false });
    const n = res.results.length;
    showToast(n === 1 ? `Duplicated “${truncate(sel[0].name, 34)}”` : `Duplicated ${plural(n, 'item')}`, { duration: 3000 });
  } catch (err) {
    openAlert('The items couldn’t be duplicated.', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Trash operations                                                    */
/* ------------------------------------------------------------------ */

async function refreshTrashCount() {
  try {
    const res = await api('/api/trash');
    if (state.info) state.info.trashCount = res.items.length;
    updateDockState();
  } catch { /* ignore */ }
}

async function undoRestore(ids) {
  try {
    const r = await api('/api/restore', { method: 'POST', body: { ids } });
    setTagMap(r.tags);
    if (r.restored && r.restored.length) {
      state.pendingSelect = r.restored.map((x) => x.to);
      state.lastSelected = state.pendingSelect[0];
    }
    await refresh({ keepSelection: false });
    await refreshTrashCount();
  } catch (err) {
    openAlert('The items couldn’t be put back.', err.message);
  }
}

async function trashItems(paths) {
  const unique = [...new Set(paths || [])];
  if (!unique.length) return;
  try {
    const res = tauriCore
      ? await runJob('trash', { paths: unique })
      : await api('/api/trash', { method: 'POST', body: { paths: unique } });
    setTagMap(res.tags);
    const entries = res.entries || [];
    const cancelled = !!res.cancelled;
    const ids = entries.map((e) => e.id);
    const gone = new Set(entries.map((e) => normKey(e.originalPath)));
    for (const p of unique) {
      state.selection.delete(p);
      state.cutPaths.delete(normKey(p));
    }
    if (state.clipboard) {
      state.clipboard.paths = state.clipboard.paths.filter((p) => !gone.has(normKey(p)));
      if (!state.clipboard.paths.length) state.clipboard = null;
    }
    if (state.info) state.info.trashCount = (state.info.trashCount || 0) + entries.length;
    if (state.lastSelected && gone.has(normKey(state.lastSelected))) state.lastSelected = null;
    await refresh({ keepSelection: true });
    await refreshTrashCount();
    if (!entries.length) {
      if (cancelled) showToast('Moving to the Trash was cancelled.', { duration: 3000 });
      return;
    }
    const label = entries.length === 1 ? `“${truncate(entries[0].name, 34)}”` : plural(entries.length, 'item');
    showToast(cancelled ? `Moving stopped — ${entries.length === 1 ? label : plural(entries.length, 'item')} moved to Trash` : `Moved ${label} to Trash`, {
      actionLabel: 'Undo',
      onAction: () => undoRestore(ids),
    });
  } catch (err) {
    openAlert('The items couldn’t be moved to the Trash.', err.message);
  }
}

function trashSelection() {
  if (state.location.kind === 'trash') return;
  const sel = selectionInOrder();
  if (!sel.length) return;
  trashItems(sel.map((i) => i.path));
}

async function restoreItems(ids) {
  ids = (ids || []).filter(Boolean);
  if (!ids.length) return;
  try {
    const res = await api('/api/restore', { method: 'POST', body: { ids } });
    setTagMap(res.tags);
    await refresh({ keepSelection: true });
    await refreshTrashCount();
    const n = res.restored.length;
    if (n) {
      const first = res.restored[0];
      showToast(n === 1 ? `Put back “${truncate(first.name, 34)}”` : `Put back ${plural(n, 'item')}`, {
        actionLabel: 'Show in Folder',
        onAction: async () => {
          const target = res.restored.find((r) => r.to) || first;
          await navigate(parentDirOf(target.to), { select: [target.to] });
        },
      });
    }
  } catch (err) {
    openAlert('The items couldn’t be put back.', err.message);
  }
}

function restoreSelection() {
  const sel = selectedItems();
  if (!sel.length) return;
  restoreItems(sel.map((i) => i.trashId).filter(Boolean));
}

async function deleteTrashItems(ids) {
  ids = (ids || []).filter(Boolean);
  if (!ids.length) return;
  try {
    if (tauriCore) {
      const res = await runJob('trash_delete', { ids });
      await refresh({ keepSelection: true });
      await refreshTrashCount();
      if (res.cancelled) {
        const n = res.deleted || 0;
        showToast(`Deleting was cancelled${n ? ` — ${plural(n, 'item')} deleted` : ''}.`, { duration: 3200 });
      }
    } else {
      await api('/api/trash/delete', { method: 'POST', body: { ids } });
      await refresh({ keepSelection: true });
      await refreshTrashCount();
    }
  } catch (err) {
    openAlert('The items couldn’t be deleted.', err.message);
  }
}

async function deleteSelectionPermanently() {
  const sel = selectionInOrder();
  if (!sel.length) return;
  const ok = await openConfirm({
    iconHTML: appIcon('trash-full', 62),
    title: sel.length === 1 ? `Delete “${truncate(sel[0].name, 30)}” immediately?` : `Delete ${plural(sel.length, 'item')} immediately?`,
    message: sel.length === 1 ? 'This item will be deleted immediately. You can’t undo this action.' : 'These items will be deleted immediately. You can’t undo this action.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await deleteTrashItems(sel.map((i) => i.trashId).filter(Boolean));
}

async function emptyTrash() {
  await refreshTrashCount();
  const count = (state.info && state.info.trashCount) || 0;
  if (!count) { showToast('The Trash is already empty.', { duration: 2200 }); return; }
  const ok = await openConfirm({
    iconHTML: appIcon('trash-full', 62),
    title: 'Empty the Trash?',
    message: `${count === 1 ? '1 item' : `${count} items`} will be deleted immediately. You can’t undo this action.`,
    confirmLabel: 'Empty Trash',
    danger: true,
  });
  if (!ok) return;
  try {
    if (tauriCore) {
      const res = await runJob('trash_empty', {});
      if (state.info) state.info.trashCount = 0;
      state.cutPaths.clear();
      if (state.location.kind === 'trash') await refresh({ keepSelection: false });
      await refreshTrashCount();
      updateDockState();
      if (res.cancelled) {
        const n = res.removed || 0;
        showToast(`Emptying the Trash was cancelled${n ? ` — ${plural(n, 'item')} deleted` : ''}.`, { duration: 3200 });
      }
    } else {
      await api('/api/trash/empty', { method: 'POST', body: {} });
      if (state.info) state.info.trashCount = 0;
      state.cutPaths.clear();
      if (state.location.kind === 'trash') await refresh({ keepSelection: false });
      updateDockState();
    }
  } catch (err) {
    openAlert('The Trash couldn’t be emptied.', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Clipboard: copy, cut, paste, move                                   */
/* ------------------------------------------------------------------ */

function copySelection(cut = false) {
  if (state.location.kind === 'trash') return;
  const sel = selectionInOrder();
  if (!sel.length) return;
  state.clipboard = { mode: cut ? 'cut' : 'copy', paths: sel.map((i) => i.path) };
  state.cutPaths = cut ? new Set(state.clipboard.paths.map(normKey)) : new Set();
  renderContent({ preserveScroll: true });
  updateStatus();
}

function canPaste() {
  return !!(state.clipboard && state.clipboard.paths.length && state.location.kind === 'folder' && state.cwd && !state.search.active);
}

function baseName(p) {
  const parts = pathParts(p);
  return parts.length ? parts[parts.length - 1].name : String(p);
}

async function undoTrashCopies(paths) {
  try {
    const t = await api('/api/trash', { method: 'POST', body: { paths } });
    setTagMap(t.tags);
    await refresh({ keepSelection: true });
    await refreshTrashCount();
  } catch (err) {
    openAlert('The operation couldn’t be undone.', err.message);
  }
}

async function undoMoveBack(done) {
  try {
    const r = await api('/api/move-back', { method: 'POST', body: { pairs: done.map((x) => ({ from: x.to, to: x.from })) } });
    setTagMap(r.tags);
    if (r.results && r.results.length) {
      state.pendingSelect = r.results.map((x) => x.to);
      state.lastSelected = state.pendingSelect[0];
    }
    await refresh({ keepSelection: false });
  } catch (err) {
    openAlert('The operation couldn’t be undone.', err.message);
  }
}

async function pasteInto(destDir) {
  if (!state.clipboard || !state.clipboard.paths.length || !destDir) return;
  const { mode, paths } = state.clipboard;
  try {
    const res = tauriCore
      ? await runJob('paste', { sources: paths, destDir, mode })
      : await api('/api/paste', { method: 'POST', body: { sources: paths, destDir, mode } });
    setTagMap(res.tags);
    const done = (res.results || []).filter((r) => !r.skipped);
    const cancelled = !!res.cancelled;
    if (mode === 'cut' && !cancelled) state.clipboard = null;
    state.cutPaths = new Set();
    if (done.length) {
      state.pendingSelect = done.map((r) => r.to);
      state.lastSelected = state.pendingSelect[state.pendingSelect.length - 1];
    }
    await refresh({ keepSelection: false });
    const verbing = mode === 'copy' ? 'Copying' : 'Moving';
    if (!done.length) {
      if (cancelled) showToast(`${verbing} was cancelled.`, { duration: 3000 });
      return;
    }
    const what = done.length === 1 ? `“${truncate(baseName(done[0].to), 34)}”` : plural(done.length, 'item');
    const undoOpt = mode === 'copy'
      ? { actionLabel: 'Undo', onAction: () => undoTrashCopies(done.map((r) => r.to)) }
      : { actionLabel: 'Undo', onAction: () => undoMoveBack(done) };
    if (cancelled) showToast(`${verbing} stopped — ${what} ${mode === 'copy' ? 'copied' : 'moved'}`, undoOpt);
    else showToast(`${mode === 'copy' ? 'Copied' : 'Moved'} ${what}`, undoOpt);
  } catch (err) {
    openAlert('The items couldn’t be pasted.', err.message);
  }
}

function pasteInCwd() {
  if (!canPaste()) return;
  pasteInto(state.cwd);
}

async function movePathsTo(paths, destDir) {
  const sources = [...new Set(paths || [])].filter((p) => !samePath(parentDirOf(p), destDir));
  if (!sources.length) return;
  for (const p of sources) {
    const it = findItem(p);
    const isDir = it ? it.isDirectory : false;
    if (isDir && isSameOrInside(destDir, p)) {
      showToast(`You can’t move “${truncate(baseName(p), 30)}” into itself.`, { duration: 3000 });
      return;
    }
  }
  try {
    const res = tauriCore
      ? await runJob('paste', { sources, destDir, mode: 'cut' })
      : await api('/api/paste', { method: 'POST', body: { sources, destDir, mode: 'cut' } });
    setTagMap(res.tags);
    const done = (res.results || []).filter((r) => !r.skipped);
    const cancelled = !!res.cancelled;
    if (!done.length) {
      if (cancelled) showToast('Moving was cancelled.', { duration: 3000 });
      return;
    }
    state.selection = new Set();
    state.lastSelected = null;
    state.pendingSelect = null;
    await refresh({ keepSelection: false });
    const n = done.length;
    const what = n === 1 ? `“${truncate(baseName(done[0].to), 30)}”` : plural(n, 'item');
    const destLabel = truncate(baseName(destDir) || destDir, 26);
    showToast(cancelled ? `Moving stopped — ${what} moved to “${destLabel}”` : `Moved ${what} to “${destLabel}”`, {
      actionLabel: 'Undo',
      onAction: () => undoMoveBack(done),
    });
  } catch (err) {
    openAlert('The items couldn’t be moved.', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Tags & clipboard text                                               */
/* ------------------------------------------------------------------ */

async function toggleTagForPaths(paths, tag, add) {
  if (!paths.length || state.location.kind === 'trash') return;
  try {
    const res = await api('/api/tags', { method: 'POST', body: { paths, tag, add } });
    setTagMap(res.tags);
    if (state.location.kind === 'tag') {
      // In a tag view, removing the tag must also drop the item from the listing.
      await refresh({ keepSelection: false });
    } else {
      renderContent({ preserveScroll: true });
      updateStatus();
    }
  } catch (err) {
    openAlert('The tag couldn’t be applied.', err.message);
  }
}

function openTagPicker(anchor) {
  const sel = selectedItems().filter(() => state.location.kind !== 'trash');
  if (!sel.length) {
    showToast('Select one or more items to tag.', { duration: 2400 });
    return;
  }
  const paths = sel.map((i) => i.path);
  const active = TAG_COLORS.filter((t) => paths.every((p) => getTags(p).includes(t)));
  const rect = anchor.getBoundingClientRect();
  openCtxMenu([{ tags: { active, onToggle: (tag, add) => toggleTagForPaths(paths, tag, add) } }], rect.left, rect.bottom + 6);
  if (activePopup) { activePopup.trigger = anchor; activePopup.id = 'tagpick'; }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

async function copyPathOfSelection() {
  let paths = selectionInOrder().map((i) => i.path);
  if (!paths.length) {
    if (state.location.kind === 'folder' && state.cwd) paths = [state.cwd];
    else if (state.location.kind === 'trash') paths = ['Trash'];
    else if (state.location.kind === 'tag') paths = [TAG_LABELS[state.location.tag] || state.location.tag];
  }
  if (!paths.length) return;
  const ok = await copyText(paths.join('\n'));
  showToast(ok ? (paths.length === 1 ? 'Copied path to clipboard' : `Copied ${paths.length} paths to clipboard`) : 'Couldn’t copy to the clipboard', { duration: 2200 });
}

/* ------------------------------------------------------------------ */
/* Get Info                                                            */
/* ------------------------------------------------------------------ */

let currentInfoModal = null;

function infoTagTagsHTML(path) {
  const tags = getTags(path);
  if (!tags.length) return '<span class="info-none">None</span>';
  return tags.map((t) => `<span class="info-mini-tag" data-tag="${t}"><i></i>${esc(TAG_LABELS[t])}</span>`).join('');
}

async function openInfo(pathOrItem) {
  const item = typeof pathOrItem === 'string' ? findItem(pathOrItem) : pathOrItem;
  if (!item) return;
  if (currentInfoModal) closeModal(currentInfoModal, { immediate: true });
  const layer = createOverlayLayer(`<div class="info-window" role="dialog" aria-label="${esc(item.name)} Info" style="pointer-events:auto">
    <div class="panel-head">
      <button class="panel-close" type="button" data-info-close aria-label="Close"><span>×</span></button>
      <span class="panel-title">${esc(truncate(item.name, 24))} Info</span>
    </div>
    <div class="info-body">
      <div class="info-head">
        ${fileIcon(item, { size: 92, thumb: true })}
        <h3>${esc(item.name)}</h3>
      </div>
      <div class="info-section">
        <h4>General</h4>
        <div class="info-row"><dt>Kind</dt><dd data-info="kind">${esc(item.kind || (item.isDirectory ? 'Folder' : 'Document'))}</dd></div>
        <div class="info-row"><dt>Size</dt><dd data-info="size">${item.isDirectory ? '<span class="info-loading"></span>Calculating…' : esc(formatBytes(item.size))}</dd></div>
        ${item.isImage ? '<div class="info-row"><dt>Dimensions</dt><dd data-info="dims"><span class="info-loading"></span>Reading…</dd></div>' : ''}
        <div class="info-row"><dt>Where</dt><dd data-info="where">${esc(parentDirOf(item.path) || item.path)}</dd></div>
        ${item.originalPath ? `<div class="info-row"><dt>Original</dt><dd>${esc(item.originalPath)}</dd></div>` : ''}
      </div>
      <div class="info-section">
        <h4>Tags</h4>
        <div class="info-row"><dt></dt><dd class="info-tags-row" data-info="tags">${infoTagTagsHTML(item.path)}</dd></div>
      </div>
      <div class="info-section">
        <h4>Dates</h4>
        <div class="info-row"><dt>Created</dt><dd>${esc(formatFullDate(item.btime))}</dd></div>
        <div class="info-row"><dt>Modified</dt><dd>${esc(formatFullDate(item.mtime))}</dd></div>
        ${item.deletedAt ? `<div class="info-row"><dt>Trashed</dt><dd>${esc(formatFullDate(item.deletedAt))}</dd></div>` : ''}
      </div>
    </div>
  </div>`, { clearScrim: false });
  // The overlay layer is a flex container; info window keeps its own width.
  layer.style.pointerEvents = 'auto';
  const el = layer.firstElementChild;
  let entry = null;
  entry = registerModal({
    layer, el,
    onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal(entry); } },
    onClose: () => { if (currentInfoModal === entry) currentInfoModal = null; },
  });
  currentInfoModal = entry;
  el.querySelector('[data-info-close]').addEventListener('click', () => closeModal(entry));
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeModal(entry); });

  if (item.isImage) {
    const img = new Image();
    img.onload = () => {
      if (!el.isConnected) return;
      const d = el.querySelector('[data-info="dims"]');
      if (d) d.textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
    };
    img.onerror = () => {
      const d = el.querySelector('[data-info="dims"]');
      if (d) d.textContent = 'Unavailable';
    };
    img.src = rawUrl(item);
  }

  try {
    const res = await api(`/api/item?path=${encodeURIComponent(item.path)}&size=1`);
    if (!el.isConnected) return;
    const fresh = res.item || item;
    const stats = res.folderStats;
    const kindEl = el.querySelector('[data-info="kind"]');
    if (kindEl) kindEl.textContent = fresh.kind || (fresh.isDirectory ? 'Folder' : 'Document');
    const sizeEl = el.querySelector('[data-info="size"]');
    if (sizeEl) {
      if (fresh.isDirectory) {
        if (stats) {
          const label = `${formatBytes(stats.size)} for ${plural(stats.files, 'file')} and ${plural(stats.folders, 'folder')}${stats.partial ? ' (partial)' : ''}`;
          sizeEl.textContent = label;
        } else {
          sizeEl.textContent = '--';
        }
      } else {
        sizeEl.textContent = formatBytes(fresh.size);
      }
    }
    const tagsEl = el.querySelector('[data-info="tags"]');
    if (tagsEl) tagsEl.innerHTML = infoTagTagsHTML(item.path);
  } catch (err) {
    if (!el.isConnected) return;
    const sizeEl = el.querySelector('[data-info="size"]');
    if (sizeEl) sizeEl.textContent = '--';
  }
}

/* ------------------------------------------------------------------ */
/* Quick Look                                                          */
/* ------------------------------------------------------------------ */

function qlFallbackHTML(item, note) {
  const meta = [item.kind || (item.isDirectory ? 'Folder' : 'Document'), item.isDirectory ? '' : formatBytes(item.size)].filter(Boolean).join(' — ');
  return `<div class="ql-fallback">${fileIcon(item, { size: 148 })}` +
    `<div class="ql-name">${esc(item.name)}</div>` +
    `<div class="ql-kind">${esc(meta)}</div>` +
    `${note ? `<div class="ql-meta">${esc(note)}</div>` : ''}` +
    `<button class="ql-open-btn" type="button" data-ql="open2">Open with Default App</button></div>`;
}

function itemExt(item) {
  if (!item) return '';
  const e = item.ext || (item.name && item.name.includes('.') ? item.name.split('.').pop() : '');
  return String(e || '').toLowerCase().replace(/^\./, '');
}
function isMarkdownItem(item) { return ['md', 'markdown', 'mdown', 'mkd'].includes(itemExt(item)); }
function isDocxItem(item) { return itemExt(item) === 'docx'; }
function isCsvItem(item) { return ['csv', 'tsv'].includes(itemExt(item)); }

/* ------------------------------------------------------------------ */
/* Enhanced Quick Look: Markdown                                       */
/* ------------------------------------------------------------------ */

function resolveRelativePath(baseFile, rel) {
  let r = String(rel || '').replace(/\\/g, '/');
  if (!r) return baseFile;
  const isWin = /^[A-Za-z]:[\\/]/.test(baseFile) || baseFile.includes('\\');
  const sep = isWin ? '\\' : '/';
  if (/^[A-Za-z]:[\\/]/.test(r) || r.startsWith('/')) {
    return isWin ? r.replace(/\//g, '\\') : r;
  }
  const parts = String(baseFile).split(/[\\/]/);
  parts.pop();
  for (const seg of r.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (parts.length > 1) parts.pop(); continue; }
    parts.push(seg);
  }
  return parts.join(sep);
}

function mdImageSrc(raw, item) {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(u)) return u;
  if (/^https?:\/\//i.test(u)) return u;
  if (/^(javascript|vbscript|file):/i.test(u)) return '';
  const clean = u.split(/[?#]/)[0];
  return rawUrl({ path: resolveRelativePath(item.path, clean), mtime: item.mtime || 0 });
}

function sanitizeLinkUrl(raw) {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/^#/.test(u)) return u;
  if (/^(https?:|mailto:)/i.test(u)) return u;
  return '';
}

function parseMdLink(src, start) {
  if (src[start] !== '[') return null;
  let depth = 0;
  let i = start;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) break; }
  }
  if (depth !== 0 || src[i + 1] !== '(') return null;
  const label = src.slice(start + 1, i);
  let j = i + 2;
  while (j < src.length && /\s/.test(src[j])) j++;
  let url = '';
  if (src[j] === '<') {
    const end = src.indexOf('>', j + 1);
    if (end === -1) return null;
    url = src.slice(j + 1, end);
    j = end + 1;
  } else {
    let pdepth = 0;
    const s = j;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '\\') { j++; continue; }
      if (c === '(') pdepth++;
      else if (c === ')') { if (pdepth === 0) break; pdepth--; }
      else if (/\s/.test(c) && pdepth === 0) break;
    }
    url = src.slice(s, j);
  }
  while (j < src.length && /\s/.test(src[j])) j++;
  if (j < src.length && (src[j] === '"' || src[j] === "'")) {
    const q = src[j];
    const end = src.indexOf(q, j + 1);
    if (end !== -1) j = end + 1;
    while (j < src.length && /\s/.test(src[j])) j++;
  }
  if (src[j] !== ')') return null;
  return { text: label, url: url.replace(/\\([()\\])/g, '$1'), end: j + 1 };
}

function renderMdInline(src, ctx) {
  let out = '';
  let i = 0;
  const n = src.length;
  const special = /[\\`!\[<*_~]/;
  while (i < n) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < n && /[\\`*_{}\[\]()#+\-.!>~|]/.test(src[i + 1])) {
      out += esc(src[i + 1]);
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (src[i + ticks] === '`') ticks++;
      const close = src.indexOf('`'.repeat(ticks), i + ticks);
      if (close !== -1) {
        let code = src.slice(i + ticks, close);
        if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
        out += `<code class="md-inline-code">${esc(code)}</code>`;
        i = close + ticks;
        continue;
      }
    }
    if (ch === '!' && src[i + 1] === '[') {
      const link = parseMdLink(src, i + 1);
      if (link) {
        const s = mdImageSrc(link.url, ctx.item);
        if (s) out += `<img class="md-image" src="${esc(s)}" alt="${esc(link.text)}" loading="lazy">`;
        else out += esc(link.text);
        i = link.end;
        continue;
      }
    }
    if (ch === '[') {
      const link = parseMdLink(src, i);
      if (link) {
        const href = sanitizeLinkUrl(link.url);
        const inner = renderMdInline(link.text, ctx);
        if (href && href.startsWith('#')) out += `<a class="md-link" href="${esc(href)}">${inner}</a>`;
        else if (href) out += `<a class="md-link" href="${esc(href)}" data-ql-link="${esc(href)}" title="本机预览不会直接跳转，点击复制链接">${inner}</a>`;
        else out += inner;
        i = link.end;
        continue;
      }
    }
    if (ch === '<') {
      const auto = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/i.exec(src.slice(i));
      if (auto) {
        const href = sanitizeLinkUrl(auto[1]);
        if (href) out += `<a class="md-link" href="${esc(href)}" data-ql-link="${esc(href)}" title="本机预览不会直接跳转，点击复制链接">${esc(auto[1])}</a>`;
        i += auto[0].length;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      const dbl = src.slice(i, i + 2) === ch + ch;
      if (dbl) {
        const close = src.indexOf(ch + ch, i + 2);
        if (close > i + 2) {
          out += `<strong>${renderMdInline(src.slice(i + 2, close), ctx)}</strong>`;
          i = close + 2;
          continue;
        }
      }
      const prev = i > 0 ? src[i - 1] : '';
      if (ch === '_' && /[A-Za-z0-9]/.test(prev)) { out += esc(ch); i++; continue; }
      const close = src.indexOf(ch, i + 1);
      if (close > i + 1 && src[close + 1] !== ch) {
        out += `<em>${renderMdInline(src.slice(i + 1, close), ctx)}</em>`;
        i = close + 1;
        continue;
      }
    }
    if (ch === '~' && src[i + 1] === '~') {
      const close = src.indexOf('~~', i + 2);
      if (close > i + 2) {
        out += `<del>${renderMdInline(src.slice(i + 2, close), ctx)}</del>`;
        i = close + 2;
        continue;
      }
    }
    if (ch === '\n') { out += '<br>'; i++; continue; }
    const next = src.slice(i + 1).search(special);
    if (next === -1) { out += esc(src.slice(i)); break; }
    if (next === 0) { out += esc(ch); i++; }
    else { out += esc(src.slice(i, i + 1 + next)); i += 1 + next; }
  }
  return out;
}

function mdListMarker(line) {
  const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
  if (!m) return null;
  return {
    indent: m[1].replace(/\t/g, '    ').length,
    ordered: /\d/.test(m[2]),
    num: parseInt(m[2], 10) || 1,
    content: m[3],
  };
}

function splitMdRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function isMdTableSep(line) {
  if (!line || !line.includes('-') || !line.includes('|')) return false;
  const cells = splitMdRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isMdBlockStart(line, next) {
  if (!line.trim()) return true;
  if (/^\s{0,3}(```+|~~~+)/.test(line)) return true;
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  if (/^\s{0,3}>/.test(line)) return true;
  if (/^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) return true;
  if (mdListMarker(line)) return true;
  if (line.includes('|') && next !== undefined && isMdTableSep(next)) return true;
  return false;
}

function parseMdList(lines, start, baseIndent, ctx) {
  const first = mdListMarker(lines[start]);
  if (!first) return { html: '', next: start };
  const ordered = first.ordered;
  const items = [];
  let current = null;
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const nxt = mdListMarker(lines[j] || '');
      if (nxt && nxt.indent >= baseIndent && nxt.ordered === ordered) { i = j; continue; }
      break;
    }
    const m = mdListMarker(line);
    if (m && m.indent === baseIndent && m.ordered === ordered) {
      if (current) items.push(current);
      let content = m.content;
      let task = null;
      const tm = /^\[([ xX])\]\s+(.*)$/.exec(content);
      if (tm) { task = tm[1].toLowerCase() === 'x'; content = tm[2]; }
      current = { content, task, parts: [] };
      i++;
      continue;
    }
    if (m && m.indent > baseIndent && current) {
      const sub = parseMdList(lines, i, m.indent, ctx);
      if (sub.next > i) { current.parts.push({ type: 'nested', html: sub.html }); i = sub.next; continue; }
    }
    if (current && m && m.indent < baseIndent) break;
    if (current && !m) {
      const lead = line.match(/^\s*/)[0].replace(/\t/g, '    ').length;
      if (lead > baseIndent || !mdListMarker(line)) {
        current.parts.push({ type: 'text', text: line.trim() });
        i++;
        continue;
      }
    }
    break;
  }
  if (current) items.push(current);
  const tag = ordered ? 'ol' : 'ul';
  let html = `<${tag}${ordered && first.num !== 1 ? ` start="${first.num}"` : ''}>`;
  for (const it of items) {
    let inner = renderMdInline(it.content, ctx);
    let extra = '';
    for (const part of it.parts) {
      if (part.type === 'nested') extra += part.html;
      else inner += (inner ? ' ' : '') + renderMdInline(part.text, ctx);
    }
    const cls = it.task !== null ? ' class="md-task-item"' : '';
    const box = it.task !== null ? `<input type="checkbox" disabled${it.task ? ' checked' : ''} aria-label="task"> ` : '';
    html += `<li${cls}>${box}<span>${inner}</span>${extra}</li>`;
  }
  html += `</${tag}>`;
  return { html, next: i };
}

function renderMarkdown(md, item) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const ctx = { item };
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^\s{0,3}(```+|~~~+)\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      const lang = fence[2] || '';
      const closeRe = new RegExp('^\\s{0,3}' + ch + '{' + len + ',}\\s*$');
      i++;
      const buf = [];
      while (i < lines.length && !closeRe.test(lines[i])) { buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      html += `<div class="md-code-block"><div class="md-code-head"><span class="md-code-lang">${esc(lang || 'code')}</span></div><pre><code>${esc(buf.join('\n'))}</code></pre></div>`;
      continue;
    }
    const hm = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (hm) {
      const lvl = hm[1].length;
      html += `<h${lvl}>${renderMdInline(hm[2], ctx)}</h${lvl}>`;
      i++;
      continue;
    }
    if (i + 1 < lines.length && /^\s{0,3}(=+|-+)\s*$/.test(lines[i + 1]) && line.trim() && !isMdBlockStart(line, lines[i + 1])) {
      const lvl = lines[i + 1].trim()[0] === '=' ? 1 : 2;
      html += `<h${lvl}>${renderMdInline(line.trim(), ctx)}</h${lvl}>`;
      i += 2;
      continue;
    }
    if (/^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) { html += '<hr>'; i++; continue; }
    if (/^\s{0,3}>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        q.push(lines[i].replace(/^\s{0,3}> ?/, ''));
        i++;
      }
      html += `<blockquote>${renderMarkdown(q.join('\n'), item)}</blockquote>`;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isMdTableSep(lines[i + 1])) {
      const head = splitMdRow(line);
      const align = splitMdRow(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { rows.push(splitMdRow(lines[i])); i++; }
      const cell = (tag, text, idx) => `<${tag}${align[idx] ? ` style="text-align:${align[idx]}"` : ''}>${renderMdInline(text || '', ctx)}</${tag}>`;
      html += `<div class="md-table-wrap"><table><thead><tr>${head.map((c, idx) => cell('th', c, idx)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, idx) => cell('td', r[idx] || '', idx)).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    if (mdListMarker(line)) {
      const res = parseMdList(lines, i, mdListMarker(line).indent, ctx);
      html += res.html;
      i = res.next;
      continue;
    }
    const p = [];
    while (i < lines.length && lines[i].trim() && !isMdBlockStart(lines[i], lines[i + 1])) { p.push(lines[i].trim()); i++; }
    if (p.length) html += `<p>${renderMdInline(p.join(' '), ctx)}</p>`;
    else { i++; }
  }
  return html;
}

/* ------------------------------------------------------------------ */
/* Enhanced Quick Look: DOCX (Mammoth in browser)                      */
/* ------------------------------------------------------------------ */

let mammothLoadingPromise = null;
function ensureMammoth() {
  if (window.mammoth) return Promise.resolve(window.mammoth);
  if (!mammothLoadingPromise) {
    mammothLoadingPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/mammoth.browser.min.js';
      s.async = true;
      s.onload = () => {
        if (window.mammoth) resolve(window.mammoth);
        else { mammothLoadingPromise = null; reject(new Error('The Word document engine failed to load.')); }
      };
      s.onerror = () => { mammothLoadingPromise = null; reject(new Error('The Word document engine failed to load.')); };
      document.head.appendChild(s);
    });
  }
  return mammothLoadingPromise;
}

function sanitizeHtmlFragment(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  tpl.content.querySelectorAll('script,style,iframe,object,embed,link,meta,base,form,input,button,textarea,select').forEach((n) => n.remove());
  tpl.content.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'src' || name === 'xlink:href') && /^\s*(javascript|vbscript|file):/i.test(attr.value)) el.removeAttribute(attr.name);
    }
    if (el.tagName === 'A' && el.hasAttribute('href')) el.setAttribute('data-ql-link', el.getAttribute('href'));
  });
  return tpl.innerHTML;
}

async function renderDocxPreview(body, item, ql, token, setSubtitle) {
  body.classList.add('is-doc');
  body.innerHTML = `<div class="ql-paper"><div class="ql-docx-loading"><div class="ql-loading"></div><span>Opening Word document…</span></div></div>`;
  let resp;
  try { resp = await fetch(rawUrl(item)); } catch { throw new Error('The document couldn’t be read.'); }
  if (!resp.ok) throw new Error('The document couldn’t be read.');
  const buf = await resp.arrayBuffer();
  if (token !== ql.token) return;
  const mammoth = await ensureMammoth();
  if (token !== ql.token) return;
  const result = await mammoth.convertToHtml({ arrayBuffer: buf }, {
    styleMap: [
      "p[style-name='Title'] => h1.ql-doc-title:fresh",
      "p[style-name='Subtitle'] => p.ql-doc-subtitle:fresh",
    ],
  });
  if (token !== ql.token) return;
  const clean = sanitizeHtmlFragment(result.value || '');
  if (!clean.trim()) { ql.showFallback('This Word document doesn’t contain readable content.'); return; }
  body.innerHTML = `<div class="ql-paper"><article class="ql-prose ql-docx">${clean}</article></div>`;
}

/* ------------------------------------------------------------------ */
/* Enhanced Quick Look: PDF (PDF.js canvas viewer)                     */
/* ------------------------------------------------------------------ */

let pdfjsLoadingPromise = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfjsLoadingPromise) {
    pdfjsLoadingPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/pdfjs/legacy/pdf.min.js';
      s.async = true;
      s.onload = () => {
        if (!window.pdfjsLib) { pdfjsLoadingPromise = null; reject(new Error('The PDF engine failed to load.')); return; }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/legacy/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      };
      s.onerror = () => { pdfjsLoadingPromise = null; reject(new Error('The PDF engine failed to load.')); };
      document.head.appendChild(s);
    });
  }
  return pdfjsLoadingPromise;
}

async function renderPdfPreview(body, item, ql, token, setSubtitle) {
  body.classList.add('is-pdf');
  body.innerHTML = `<div class="ql-pdf-shell">
    <div class="ql-pdf-toolbar">
      <button class="ql-pdf-btn" type="button" data-pdf="out" title="Zoom out">−</button>
      <span class="ql-pdf-zoom">100%</span>
      <button class="ql-pdf-btn" type="button" data-pdf="in" title="Zoom in">+</button>
      <button class="ql-pdf-btn ql-pdf-fit" type="button" data-pdf="fit">Fit width</button>
      <span class="ql-pdf-count">Loading PDF…</span>
    </div>
    <div class="ql-pdf-scroll"><div class="ql-loading ql-pdf-loading"></div></div>
  </div>`;
  const shell = body.querySelector('.ql-pdf-shell');
  const scroll = body.querySelector('.ql-pdf-scroll');
  const countEl = body.querySelector('.ql-pdf-count');
  const zoomEl = body.querySelector('.ql-pdf-zoom');
  const docState = {
    destroyed: false, loadingTask: null, doc: null, obs: null,
    scale: 1, fitScale: 1, pages: [], token,
  };
  const cleanup = () => {
    docState.destroyed = true;
    if (docState.obs) { try { docState.obs.disconnect(); } catch { /* ignore */ } docState.obs = null; }
    if (docState.doc) { try { docState.doc.destroy(); } catch { /* ignore */ } docState.doc = null; }
    else if (docState.loadingTask) { try { docState.loadingTask.destroy(); } catch { /* ignore */ } }
    docState.loadingTask = null;
    docState.pages = [];
  };
  ql.cleanupFns.push(cleanup);

  const pdfjs = await loadPdfJs();
  if (docState.destroyed || token !== ql.token) return;
  docState.loadingTask = pdfjs.getDocument({
    url: rawUrl(item),
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
  });
  const pdf = await docState.loadingTask.promise;
  if (docState.destroyed || token !== ql.token) { try { pdf.destroy(); } catch { /* ignore */ } return; }
  docState.doc = pdf;
  const totalPages = pdf.numPages;
  const maxPages = 150;
  const shownPages = Math.min(totalPages, maxPages);
  countEl.textContent = `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`;
  setSubtitle(`${item.kind || 'PDF document'} · ${plural(totalPages, 'page')} · ${formatBytes(item.size)}`);

  const page1 = await pdf.getPage(1);
  if (docState.destroyed || token !== ql.token) return;
  const baseVp1 = page1.getViewport({ scale: 1 });
  const fitForWidth = () => {
    const available = Math.max(220, scroll.clientWidth - 48);
    return clamp(available / baseVp1.width, 0.35, 2.6);
  };
  docState.fitScale = fitForWidth();
  docState.scale = docState.fitScale;

  const frag = document.createDocumentFragment();
  for (let n = 1; n <= shownPages; n++) {
    const page = n === 1 ? page1 : await pdf.getPage(n);
    if (docState.destroyed || token !== ql.token) return;
    const vp = page.getViewport({ scale: 1 });
    const wrap = document.createElement('div');
    wrap.className = 'ql-pdf-page is-loading';
    wrap.dataset.page = String(n);
    const badge = document.createElement('span');
    badge.className = 'ql-pdf-page-badge';
    badge.textContent = `${n} / ${totalPages}`;
    const canvas = document.createElement('canvas');
    wrap.append(canvas, badge);
    frag.appendChild(wrap);
    docState.pages.push({ num: n, page, wrap, canvas, renderedScale: null, busy: false, baseW: vp.width, baseH: vp.height });
  }
  scroll.innerHTML = '';
  scroll.appendChild(frag);
  if (totalPages > shownPages) {
    const note = document.createElement('div');
    note.className = 'ql-pdf-more';
    note.innerHTML = `Showing the first ${shownPages} of ${totalPages} pages. <button type="button" class="ql-pdf-open-more">Open with Default App</button> to view the full document.`;
    note.querySelector('.ql-pdf-open-more').addEventListener('click', () => {
      closeQuickLook();
      openWithDefault(item);
    });
    scroll.appendChild(note);
  }

  const applySizes = () => {
    for (const e of docState.pages) {
      const w = e.baseW * docState.scale;
      const h = e.baseH * docState.scale;
      e.wrap.style.width = `${w}px`;
      e.wrap.style.height = `${h}px`;
      e.canvas.style.width = `${w}px`;
      e.canvas.style.height = `${h}px`;
    }
  };
  const updateZoom = () => { zoomEl.textContent = `${Math.round((docState.scale / docState.fitScale) * 100)}%`; };
  const renderEntry = async (e) => {
    if (docState.destroyed || e.busy || e.renderedScale === docState.scale) return;
    e.busy = true;
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = e.page.getViewport({ scale: docState.scale * dpr });
      const c = e.canvas;
      c.width = Math.max(1, Math.round(viewport.width));
      c.height = Math.max(1, Math.round(viewport.height));
      c.style.width = `${e.baseW * docState.scale}px`;
      c.style.height = `${e.baseH * docState.scale}px`;
      const ctx = c.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await e.page.render({ canvasContext: ctx, viewport }).promise;
      if (docState.destroyed) return;
      e.renderedScale = docState.scale;
      e.wrap.classList.remove('is-loading');
    } catch (err) {
      if (!docState.destroyed) e.wrap.classList.add('is-error');
    } finally {
      e.busy = false;
    }
  };
  const renderVisible = () => {
    const sr = scroll.getBoundingClientRect();
    for (const e of docState.pages) {
      if (e.busy) continue;
      const r = e.wrap.getBoundingClientRect();
      if (r.bottom >= sr.top - 420 && r.top <= sr.bottom + 420) renderEntry(e);
    }
  };
  applySizes();
  updateZoom();
  docState.obs = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const idx = Number(en.target.dataset.page) - 1;
      const e = docState.pages[idx];
      if (e) renderEntry(e);
    }
  }, { root: scroll, rootMargin: '480px 0px' });
  docState.pages.forEach((e) => docState.obs.observe(e.wrap));

  const setScale = (next) => {
    docState.scale = clamp(next, 0.3, 3.2);
    for (const e of docState.pages) { e.renderedScale = null; e.wrap.classList.add('is-loading'); }
    applySizes();
    updateZoom();
    renderVisible();
  };
  shell.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pdf]');
    if (!btn) return;
    const act = btn.dataset.pdf;
    if (act === 'in') setScale(docState.scale * 1.16);
    else if (act === 'out') setScale(docState.scale / 1.16);
    else if (act === 'fit') { docState.fitScale = fitForWidth(); setScale(docState.fitScale); }
  });
}

/* ------------------------------------------------------------------ */
/* Enhanced Quick Look: image / video / audio / text / CSV             */
/* ------------------------------------------------------------------ */

function renderImagePreview(body, item, ql, token, setSubtitle) {
  body.classList.add('is-image');
  body.innerHTML = `<div class="ql-image-stage">
    <div class="ql-image-frame"><img class="ql-image" alt="${esc(item.name)}" draggable="false"></div>
    <div class="ql-image-bar">
      <span class="ql-image-dims">Loading image…</span>
      <div class="ql-image-zoom" role="group" aria-label="Zoom">
        <button type="button" data-img-zoom="out" title="Zoom out">−</button>
        <span class="ql-image-zoom-label">100%</span>
        <button type="button" data-img-zoom="in" title="Zoom in">+</button>
        <button type="button" class="ql-img-fit" data-img-zoom="fit">Fit</button>
      </div>
    </div>
  </div>`;
  const stage = body.querySelector('.ql-image-stage');
  const frame = body.querySelector('.ql-image-frame');
  const img = body.querySelector('.ql-image');
  const dims = body.querySelector('.ql-image-dims');
  const zoomLabel = body.querySelector('.ql-image-zoom-label');
  let naturalW = 0;
  let naturalH = 0;
  let scale = 1;
  let fit = 1;
  const apply = () => {
    if (!naturalW) return;
    img.style.width = `${Math.max(1, Math.round(naturalW * scale))}px`;
    img.style.height = `${Math.max(1, Math.round(naturalH * scale))}px`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  const computeFit = () => {
    const fw = Math.max(120, frame.clientWidth - 38);
    const fh = Math.max(120, frame.clientHeight - 38);
    fit = Math.min(1, fw / naturalW, fh / naturalH);
    scale = fit;
    apply();
  };
  img.onload = () => {
    if (ql.token !== token) return;
    naturalW = img.naturalWidth || 1;
    naturalH = img.naturalHeight || 1;
    dims.textContent = `${naturalW} × ${naturalH} · ${formatBytes(item.size)}`;
    setSubtitle(`${item.kind || 'Image'} · ${naturalW} × ${naturalH} · ${formatBytes(item.size)}`);
    computeFit();
  };
  img.onerror = () => { if (ql.token === token) ql.showFallback('This image can’t be displayed.'); };
  const ro = new ResizeObserver(() => { if (naturalW && Math.abs(scale - fit) < 0.015) computeFit(); });
  ro.observe(frame);
  ql.cleanupFns.push(() => ro.disconnect());
  stage.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-img-zoom]');
    if (!btn || !naturalW) return;
    const act = btn.dataset.imgZoom;
    if (act === 'in') scale = clamp(scale * 1.25, 0.1, 4);
    else if (act === 'out') scale = clamp(scale / 1.25, 0.1, 4);
    else computeFit();
    apply();
  });
  img.src = rawUrl(item);
}

function formatDuration(sec) {
  if (!isFinite(sec) || sec < 0) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

function renderVideoPreview(body, item, ql, token, setSubtitle) {
  body.classList.add('is-media', 'is-video');
  body.innerHTML = `<div class="ql-video-stage">
    <div class="ql-video-frame"><video controls playsinline preload="metadata" src="${esc(rawUrl(item))}"></video></div>
    <div class="ql-media-meta">
      <span class="ql-chip">${esc(item.kind || 'Video')}</span>
      <span class="ql-chip">${esc(formatBytes(item.size))}</span>
      <span class="ql-chip ql-chip-dim" hidden></span>
      <span class="ql-chip ql-chip-dur" hidden></span>
    </div>
  </div>`;
  const v = body.querySelector('video');
  const dimEl = body.querySelector('.ql-chip-dim');
  const durEl = body.querySelector('.ql-chip-dur');
  v.addEventListener('error', () => {
    if (token === ql.token) ql.showFallback('This video format can’t be played in preview. Open with Default App to play it.');
  }, { once: true });
  v.addEventListener('loadedmetadata', () => {
    if (token !== ql.token) return;
    let dimText = '';
    if (v.videoWidth && v.videoHeight) {
      dimText = `${v.videoWidth} × ${v.videoHeight}`;
      dimEl.textContent = dimText;
      dimEl.hidden = false;
    }
    let durText = '';
    if (isFinite(v.duration)) {
      durText = formatDuration(v.duration);
      durEl.textContent = durText;
      durEl.hidden = false;
    }
    setSubtitle([item.kind || 'Video', formatBytes(item.size), dimText, durText].filter(Boolean).join(' · '));
  }, { once: true });
}

function renderAudioPreview(body, item, ql, token, setSubtitle) {
  body.classList.add('is-media', 'is-audio');
  body.innerHTML = `<div class="ql-audio-card">
    <div class="ql-audio-cover">${fileIcon(item, { size: 112 })}<div class="ql-audio-waves" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
    <div class="ql-audio-info">
      <div class="ql-name">${esc(item.name)}</div>
      <div class="ql-kind">${esc(item.kind || 'Audio')} · ${esc(formatBytes(item.size))}</div>
      <audio controls preload="metadata" src="${esc(rawUrl(item))}"></audio>
      <div class="ql-media-meta">
        <span class="ql-chip">${esc(item.kind || 'Audio')}</span>
        <span class="ql-chip">${esc(formatBytes(item.size))}</span>
        <span class="ql-chip ql-chip-dur" hidden></span>
      </div>
    </div>
  </div>`;
  const au = body.querySelector('audio');
  const durEl = body.querySelector('.ql-chip-dur');
  if (au) {
    au.addEventListener('error', () => { if (token === ql.token) ql.showFallback('This audio file can’t be played.'); }, { once: true });
    au.addEventListener('loadedmetadata', () => {
      if (token !== ql.token || !isFinite(au.duration)) return;
      const dur = formatDuration(au.duration);
      durEl.textContent = dur;
      durEl.hidden = false;
      const kindEl = body.querySelector('.ql-kind');
      if (kindEl) kindEl.textContent = `${item.kind || 'Audio'} · ${formatBytes(item.size)} · ${dur}`;
      setSubtitle([item.kind || 'Audio', formatBytes(item.size), dur].filter(Boolean).join(' · '));
    }, { once: true });
  }
}

async function renderTextPreview(body, item, ql, token, setSubtitle) {
  const res = await api(`/api/text?path=${encodeURIComponent(item.path)}&max=524288`);
  if (ql.token !== token) return;
  const ext = itemExt(item);
  let text = res.text || '';
  if (['json', 'jsonc'].includes(ext)) {
    try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep original */ }
  }
  const lineCount = text ? text.split('\n').length : 0;
  const lang = (ext || 'text').toUpperCase();
  body.className = 'quicklook-body is-doc';
  body.innerHTML = `<div class="ql-code-card">
    <div class="ql-code-head">
      <span class="ql-code-lang">${esc(lang)}</span>
      <span class="ql-code-stats">${lineCount ? plural(lineCount, 'line') : 'Empty'} · ${esc(formatBytes(res.size || item.size))}${res.truncated ? ' · Truncated' : ''}</span>
    </div>
    <pre class="ql-code"><code>${esc(text || ' ')}</code></pre>
    ${res.truncated ? '<div class="ql-note">Showing the first part of this file. Open with Default App to view the rest.</div>' : ''}
  </div>`;
}

function parseDelimitedText(text, delim) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuote) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQuote = false;
      } else cell += c;
    } else if (c === '"' && cell === '') {
      inQuote = true;
    } else if (c === delim) {
      row.push(cell); cell = '';
    } else if (c === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else if (c !== '\r') {
      cell += c;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function renderCsvPreview(body, item, ql, token, setSubtitle) {
  const res = await api(`/api/text?path=${encodeURIComponent(item.path)}&max=524288`);
  if (ql.token !== token) return;
  const delim = itemExt(item) === 'tsv' ? '\t' : ',';
  let rows = parseDelimitedText(res.text || '', delim).filter((r) => r.some((c) => c !== ''));
  if (!rows.length) rows = [['']];
  const maxRows = 600;
  const totalRows = rows.length;
  const shown = rows.slice(0, maxRows);
  const header = shown[0] || [];
  const bodyRows = shown.slice(1);
  const cols = Math.max(...shown.map((r) => r.length));
  body.className = 'quicklook-body is-doc';
  const cellHtml = (tag, val) => `<${tag}>${esc(val == null ? '' : val)}</${tag}>`;
  body.innerHTML = `<div class="ql-paper ql-sheet-paper">
    <div class="ql-sheet-head"><span class="ql-sheet-title">${esc(item.name)}</span><span class="ql-sheet-stats">${plural(totalRows, 'row')} · ${plural(cols, 'column')} · ${esc(formatBytes(item.size))}</span></div>
    <div class="ql-table-wrap"><table class="ql-table">
      <thead><tr><th class="ql-row-index">#</th>${Array.from({ length: cols }, (_, idx) => cellHtml('th', header[idx] ?? '')).join('')}</tr></thead>
      <tbody>${bodyRows.map((r, ri) => `<tr><td class="ql-row-index">${ri + 1}</td>${Array.from({ length: cols }, (_, idx) => cellHtml('td', r[idx] ?? '')).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${totalRows > maxRows || res.truncated ? `<div class="ql-note">${totalRows > maxRows ? `Showing the first ${maxRows} of ${totalRows} rows.` : 'Showing the first part of this file.'}</div>` : ''}
  </div>`;
}

async function renderMarkdownPreview(body, item, ql, token, setSubtitle) {
  const res = await api(`/api/text?path=${encodeURIComponent(item.path)}&max=524288`);
  if (ql.token !== token) return;
  const html = renderMarkdown(res.text || '', item);
  body.className = 'quicklook-body is-doc';
  body.innerHTML = `<div class="ql-paper"><article class="ql-prose ql-markdown">${html || '<p class="ql-empty-doc">This Markdown document is empty.</p>'}</article>${res.truncated ? '<div class="ql-note">Showing the first part of this document because it’s too large to display in full.</div>' : ''}</div>`;
}

/* ------------------------------------------------------------------ */
/* Quick Look shell                                                     */
/* ------------------------------------------------------------------ */

function runQuickLookCleanup(ql) {
  if (!ql || !ql.cleanupFns) return;
  for (const fn of ql.cleanupFns.splice(0)) {
    try { fn(); } catch (err) { console.error(err); }
  }
}

function setQuickLookSubtitle(ql, text) {
  const sub = ql && ql.el && ql.el.querySelector('.ql-subtitle');
  if (sub) sub.textContent = text || '';
}

function openQuickLook(item) {
  if (!item) return;
  if (state.quickLook) closeQuickLook({ immediate: true });
  const order = visibleOrderedPaths();
  let list = order.map(findItem).filter(Boolean);
  if (!list.some((i) => i.path === item.path)) list = [item];
  const layer = createOverlayLayer(`<div class="quicklook" role="dialog" aria-modal="true" aria-label="Quick Look">
    <div class="quicklook-bar">
      <button class="ql-close" type="button" aria-label="Close Quick Look" title="Close"><span>×</span></button>
      <div class="ql-title-group">
        <div class="ql-title"></div>
        <div class="ql-subtitle"></div>
      </div>
      <div class="ql-actions">
        <button class="ql-action" type="button" data-ql="open" title="Open with Default App">${glyph('open', 14)}<span class="ql-action-label">Open with Default App</span></button>
      </div>
    </div>
    <div class="quicklook-body"></div>
    <button class="ql-nav ql-prev" type="button" aria-label="Previous" title="Previous">${glyph('chevron-left', 19)}</button>
    <button class="ql-nav ql-next" type="button" aria-label="Next" title="Next">${glyph('chevron-right', 19)}</button>
  </div>`);
  const el = layer.firstElementChild;
  const ql = { layer, el, list, index: Math.max(0, list.findIndex((i) => i.path === item.path)), token: 0, item, modal: null, cleanupFns: [], showFallback: () => {} };
  state.quickLook = ql;
  ql.modal = registerModal({
    layer, el, kind: 'quicklook',
    onKey: (e) => {
      if (e.key === 'Escape' || e.code === 'Space') { e.preventDefault(); closeQuickLook(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); quickLookStep(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); quickLookStep(-1); }
    },
    onClose: () => {
      runQuickLookCleanup(ql);
      if (state.quickLook === ql) state.quickLook = null;
    },
  });

  el.querySelector('.ql-close').addEventListener('click', () => closeQuickLook());
  el.querySelector('.ql-prev').addEventListener('click', () => quickLookStep(-1));
  el.querySelector('.ql-next').addEventListener('click', () => quickLookStep(1));
  el.addEventListener('click', (e) => {
    const link = e.target.closest('[data-ql-link]');
    if (link) {
      e.preventDefault();
      const url = link.getAttribute('data-ql-link') || '';
      if (url) copyText(url).then((ok) => showToast(ok ? 'Link copied to clipboard.' : 'Couldn’t copy the link.', { duration: 1800 }));
      return;
    }
    const btn = e.target.closest('[data-ql="open"], [data-ql="open2"]');
    if (!btn) return;
    const it = ql.list[ql.index];
    if (!it) return;
    if (it.isDirectory) { closeQuickLook(); navigate({ kind: 'folder', path: it.path }); return; }
    closeQuickLook();
    openWithDefault(it);
  });
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeQuickLook(); });

  const inView = findItem(item.path);
  if (inView && (state.selection.size !== 1 || !state.selection.has(item.path) || state.lastSelected !== item.path)) {
    state.selection = new Set([item.path]);
    state.lastSelected = item.path;
    syncSelection();
  }
  showQuickLookItem();
}

function showQuickLookItem() {
  const ql = state.quickLook;
  if (!ql) return;
  const item = ql.list[ql.index];
  if (!item) return;
  runQuickLookCleanup(ql);
  ql.item = item;
  const token = (ql.token += 1);
  const el = ql.el;
  el.querySelector('.ql-title').textContent = item.name;
  el.querySelector('.ql-title').title = item.name;
  setQuickLookSubtitle(ql, [item.kind || (item.isDirectory ? 'Folder' : 'Document'), item.isDirectory ? '' : formatBytes(item.size)].filter(Boolean).join(' · '));
  const prev = el.querySelector('.ql-prev');
  const next = el.querySelector('.ql-next');
  const many = ql.list.length > 1;
  const canPrev = ql.index > 0;
  const canNext = ql.index < ql.list.length - 1;
  prev.style.display = many ? '' : 'none';
  next.style.display = many ? '' : 'none';
  prev.style.opacity = canPrev ? '' : '0';
  prev.style.pointerEvents = canPrev ? '' : 'none';
  next.style.opacity = canNext ? '' : '0';
  next.style.pointerEvents = canNext ? '' : 'none';

  const body = el.querySelector('.quicklook-body');
  body.className = 'quicklook-body';
  body.innerHTML = '<div class="ql-loading"></div>';

  const showFallback = (note) => {
    if (ql.token !== token) return;
    body.className = 'quicklook-body';
    body.innerHTML = qlFallbackHTML(item, note);
  };
  ql.showFallback = showFallback;
  const setSubtitle = (text) => { if (ql.token === token) setQuickLookSubtitle(ql, text); };
  const runAsync = (fn) => {
    Promise.resolve().then(fn).catch((err) => {
      if (ql.token === token) showFallback(err && err.message ? err.message : 'Preview failed.');
    });
  };

  if (item.isImage) {
    renderImagePreview(body, item, ql, token, setSubtitle);
  } else if (item.isPdf) {
    runAsync(() => renderPdfPreview(body, item, ql, token, setSubtitle));
  } else if (item.isVideo) {
    renderVideoPreview(body, item, ql, token, setSubtitle);
  } else if (item.isAudio) {
    renderAudioPreview(body, item, ql, token, setSubtitle);
  } else if (isMarkdownItem(item)) {
    runAsync(() => renderMarkdownPreview(body, item, ql, token, setSubtitle));
  } else if (isDocxItem(item)) {
    runAsync(() => renderDocxPreview(body, item, ql, token, setSubtitle));
  } else if (item.isText && isCsvItem(item)) {
    runAsync(() => renderCsvPreview(body, item, ql, token, setSubtitle));
  } else if (item.isText) {
    runAsync(() => renderTextPreview(body, item, ql, token, setSubtitle));
  } else if (item.isDirectory) {
    if (state.location.kind === 'trash') {
      showFallback('Put this item back to browse its contents.');
      return;
    }
    runAsync(async () => {
      const res = await api(`/api/list?path=${encodeURIComponent(item.path)}`);
      if (ql.token !== token) return;
      const kids = res.items.slice(0, 16);
      body.className = 'quicklook-body is-folder';
      body.innerHTML = `<div class="ql-folder-summary">
        ${fileIcon(item, { size: 118 })}
        <h3>${esc(item.name)}</h3>
        <div class="ql-kind">Folder · ${plural(res.items.length, 'item')}</div>
        ${res.items.length
          ? `<div class="ql-folder-list">${kids.map((k) => `<span>${k.isDirectory ? glyph('folder', 13) : ''}${esc(k.name)}</span>`).join('')}${res.items.length > kids.length ? `<span class="muted">+ ${res.items.length - kids.length} more</span>` : ''}</div>`
          : '<div class="ql-kind">This folder is empty</div>'}
      </div>`;
    });
  } else {
    showFallback(null);
  }
}

function quickLookStep(dir) {
  const ql = state.quickLook;
  if (!ql) return;
  const next = ql.index + dir;
  if (next < 0 || next >= ql.list.length) return;
  ql.index = next;
  const item = ql.list[ql.index];
  if (findItem(item.path)) {
    state.selection = new Set([item.path]);
    state.lastSelected = item.path;
    syncSelection();
  }
  showQuickLookItem();
}

function closeQuickLook(opts) {
  const ql = state.quickLook;
  if (!ql) return;
  closeModal(ql.modal, opts);
}

function quickLookSelection() {
  if (state.quickLook) { closeQuickLook(); return; }
  if (!state.items.length && !state.selection.size) return;
  const sel = selectionInOrder();
  const item = sel[0] || gallerySelectedItem() || state.items[0];
  if (!item) return;
  openQuickLook(item);
}

/* ------------------------------------------------------------------ */
/* Floating menus & context menus                                      */
/* ------------------------------------------------------------------ */

function openFloatingMenu(items, x, y, id = 'float') {
  closePopup();
  const el = document.createElement('div');
  el.className = 'menu-popup';
  el.appendChild(buildMenuItems(items));
  els.menuRoot.appendChild(el);
  positionFloating(el, x, y);
  activePopup = { el, trigger: null, id, type: 'float' };
  return el;
}

function unavailable(label) {
  showToast(`${label} isn’t available in this demo.`, { duration: 2400 });
}

function toggleKeepFoldersTop() {
  state.keepFoldersTop = !state.keepFoldersTop;
  savePrefs();
  reSortAll();
  pruneSelection();
  render();
  syncSettingsUI();
}

async function openInfoForPath(path) {
  if (!path) return;
  const known = findItem(path);
  if (known) { openInfo(known); return; }
  try {
    const res = await api(`/api/item?path=${encodeURIComponent(path)}`);
    openInfo(res.item);
  } catch (err) {
    openAlert('The item’s information couldn’t be retrieved.', err.message);
  }
}

function openItemContextMenu(e, el) {
  const path = el.dataset.path;
  if (!path) return;
  if (!state.selection.has(path)) selectOnly(path);
  const sel = selectionInOrder();
  if (!sel.length && findItem(path)) sel.push(findItem(path));
  const inTrash = state.location.kind === 'trash';
  const single = sel.length === 1 ? sel[0] : null;
  const items = [];
  if (inTrash) {
    items.push(
      { label: sel.length === 1 ? `Put Back “${truncate(sel[0].name, 26)}”` : `Put Back ${plural(sel.length, 'item')}`, icon: 'restore', disabled: !sel.length, onClick: restoreSelection },
      { label: 'Quick Look', icon: 'eye', shortcut: 'Space', disabled: !sel.length, onClick: quickLookSelection },
      { sep: true },
      { label: 'Get Info', icon: 'info', disabled: !single, onClick: () => openInfo(single) },
      { sep: true },
      { label: 'Delete Immediately…', icon: 'trash', danger: true, disabled: !sel.length, onClick: deleteSelectionPermanently },
    );
  } else {
    items.push(
      { label: 'Open', icon: 'open', disabled: !single, onClick: () => openItem(single) },
      { label: 'Quick Look', icon: 'eye', shortcut: 'Space', disabled: !sel.length, onClick: quickLookSelection },
      { label: 'Open in Default App', icon: 'open', disabled: !single || single.isDirectory, onClick: () => openWithDefault(single) },
      { sep: true },
      { label: 'Get Info', icon: 'info', shortcut: '⌘I', disabled: !single, onClick: () => openInfo(single) },
      { label: 'Rename', icon: 'pencil', shortcut: '↵', disabled: !single, onClick: renameSelected },
      { label: 'Duplicate', icon: 'copy', shortcut: '⌘D', disabled: !sel.length, onClick: duplicateSelection },
      { sep: true },
      { tags: {
        active: TAG_COLORS.filter((t) => sel.length && sel.every((i) => getTags(i.path).includes(t))),
        onToggle: (tag, add) => { toggleTagForPaths(sel.map((i) => i.path), tag, add); },
      } },
      { sep: true },
      { label: 'Copy', icon: 'copy', shortcut: '⌘C', disabled: !sel.length, onClick: () => copySelection(false) },
      { label: 'Copy Path', icon: 'copy', disabled: !sel.length, onClick: copyPathOfSelection },
      { label: revealLabel(), icon: 'folder', disabled: !single, onClick: () => revealItem(single) },
      { sep: true },
      { label: 'Move to Trash', icon: 'trash', shortcut: '⌘⌫', disabled: !sel.length, danger: true, onClick: trashSelection },
    );
  }
  openCtxMenu(items, e.clientX, e.clientY);
}

function openBackgroundContextMenu(e) {
  const inTrash = state.location.kind === 'trash';
  const items = [];
  if (inTrash) {
    items.push(
      { label: 'New Folder', icon: 'folder-plus', disabled: true },
      { sep: true },
      { label: 'Paste Item', icon: 'paste', shortcut: '⌘V', disabled: true },
      { sep: true },
      { label: 'Show View Options', icon: 'sort', onClick: openSettings },
      { label: state.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files', icon: 'eye', onClick: toggleHidden },
      { sep: true },
      { label: 'Empty Trash…', icon: 'trash', danger: true, disabled: !(state.info && state.info.trashCount > 0), onClick: emptyTrash },
    );
  } else {
    const canNew = state.location.kind === 'folder' && state.cwd && !state.search.active;
    items.push(
      { label: 'New Folder', icon: 'folder-plus', shortcut: '⇧⌘N', disabled: !canNew, onClick: newFolder },
      { sep: true },
      { label: 'Get Info', icon: 'info', disabled: state.search.active || state.location.kind !== 'folder', onClick: () => openInfoForPath(state.cwd) },
      { label: 'Paste Item', icon: 'paste', shortcut: '⌘V', disabled: !canPaste(), onClick: pasteInCwd },
      { sep: true },
      { label: 'Show View Options', icon: 'sort', onClick: openSettings },
      { label: state.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files', icon: 'eye', shortcut: '⇧⌘.', onClick: toggleHidden },
      { sep: true },
      { label: 'Copy Path', icon: 'copy', onClick: copyPathOfSelection },
      { label: revealLabel(), icon: 'folder', disabled: state.location.kind !== 'folder' || !state.cwd, onClick: () => revealItem({ path: state.cwd, name: locationTitle() }) },
    );
  }
  openCtxMenu(items, e.clientX, e.clientY);
}

function openSortMenu(anchor) {
  const rect = anchor.getBoundingClientRect();
  const items = [
    { label: 'Name', checked: state.sortKey === 'name', onClick: () => setSort('name', 'asc') },
    { label: 'Kind', checked: state.sortKey === 'kind', onClick: () => setSort('kind', 'asc') },
    { label: 'Date Modified', checked: state.sortKey === 'date', onClick: () => setSort('date', 'asc') },
    { label: 'Size', checked: state.sortKey === 'size', onClick: () => setSort('size', 'asc') },
    { sep: true },
    { label: state.sortDir === 'asc' ? 'Reverse Order' : 'Normal Order', onClick: () => setSort(state.sortKey, state.sortDir === 'asc' ? 'desc' : 'asc') },
    { sep: true },
    { label: 'Keep Folders on Top', checked: state.keepFoldersTop, onClick: toggleKeepFoldersTop },
  ];
  openFloatingMenu(items, rect.left, rect.bottom + 6, 'sort');
}

function openMoreMenu(anchor) {
  const rect = anchor.getBoundingClientRect();
  const sel = selectedItems();
  const single = sel.length === 1 ? sel[0] : null;
  const inTrash = state.location.kind === 'trash';
  let items;
  if (inTrash) {
    items = [
      { label: 'Put Back', disabled: !sel.length, onClick: restoreSelection },
      { label: 'Quick Look', shortcut: 'Space', disabled: !sel.length, onClick: quickLookSelection },
      { label: 'Get Info', shortcut: '⌘I', disabled: !single, onClick: () => openInfo(single) },
      { sep: true },
      { label: 'Delete Immediately…', danger: true, disabled: !sel.length, onClick: deleteSelectionPermanently },
      { sep: true },
      { label: 'Empty Trash…', danger: true, disabled: !(state.info && state.info.trashCount > 0), onClick: emptyTrash },
    ];
  } else {
    items = [
      { label: 'New Folder', shortcut: '⇧⌘N', disabled: state.location.kind !== 'folder' || state.search.active, onClick: newFolder },
      { sep: true },
      { label: 'Get Info', shortcut: '⌘I', disabled: !single, onClick: () => openInfo(single) },
      { label: 'Rename', shortcut: '↵', disabled: !single, onClick: renameSelected },
      { label: 'Duplicate', shortcut: '⌘D', disabled: !sel.length, onClick: duplicateSelection },
      { sep: true },
      { label: 'Copy', shortcut: '⌘C', disabled: !sel.length, onClick: () => copySelection(false) },
      { label: 'Cut', shortcut: '⌘X', disabled: !sel.length, onClick: () => copySelection(true) },
      { label: 'Paste', shortcut: '⌘V', disabled: !canPaste(), onClick: pasteInCwd },
      { sep: true },
      { label: 'Move to Trash', shortcut: '⌘⌫', disabled: !sel.length, danger: true, onClick: trashSelection },
      { sep: true },
      { label: state.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files', checked: state.showHidden, onClick: toggleHidden },
      { label: 'Show View Options', onClick: openSettings },
    ];
  }
  openFloatingMenu(items, rect.right - 232, rect.bottom + 6, 'more');
}

function openShareMenu(anchor) {
  const rect = anchor.getBoundingClientRect();
  const sel = selectedItems();
  const single = sel.length === 1 ? sel[0] : null;
  const items = [
    { label: sel.length > 1 ? `Copy ${sel.length} Paths` : 'Copy Path', disabled: !sel.length && !(state.location.kind === 'folder' && state.cwd), onClick: copyPathOfSelection },
    { label: revealLabel(), disabled: !single, onClick: () => revealItem(single) },
    { label: 'Open in Default App', disabled: !single || single.isDirectory, onClick: () => openWithDefault(single) },
    { sep: true },
    { label: 'AirDrop', shortcut: 'Unavailable', disabled: true },
  ];
  openFloatingMenu(items, rect.right - 232, rect.bottom + 6, 'share');
}

/* ------------------------------------------------------------------ */
/* Menu bar menu definitions                                           */
/* ------------------------------------------------------------------ */

function buildMenu(id) {
  const sel = selectedItems();
  const inTrash = state.location.kind === 'trash';
  const sf = (state.info && state.info.specialFolders) || {};
  const single = sel.length === 1 ? sel[0] : null;
  switch (id) {
    case 'apple':
      return [
        { label: 'About This Mac', onClick: openAbout },
        { sep: true },
        { label: 'System Settings…', onClick: openSettings },
        { label: 'App Store…', onClick: () => unavailable('App Store') },
        { sep: true },
        { label: 'Sleep', onClick: () => unavailable('Sleep') },
        { label: 'Restart…', onClick: () => unavailable('Restart') },
        { label: 'Shut Down…', onClick: () => unavailable('Shut Down') },
        { sep: true },
        { label: 'Lock Screen', shortcut: '⌃⌘Q', onClick: () => unavailable('Lock Screen') },
      ];
    case 'finder':
      return [
        { label: 'About Finder', onClick: openAbout },
        { sep: true },
        { label: 'Settings…', shortcut: '⌘,', onClick: openSettings },
        { sep: true },
        { label: 'Empty Trash…', disabled: !(state.info && state.info.trashCount > 0), onClick: emptyTrash },
        { sep: true },
        { label: 'Hide Finder', shortcut: '⌘H', disabled: true },
        { label: 'Quit Finder', shortcut: '⌘Q', onClick: () => showToast('Finder keeps running so you can browse your files.', { duration: 2600 }) },
      ];
    case 'file':
      return [
        { label: 'New Finder Window', shortcut: '⌘N', onClick: restoreWindow },
        { label: 'New Folder', shortcut: '⇧⌘N', disabled: inTrash || state.location.kind !== 'folder' || state.search.active, onClick: newFolder },
        { sep: true },
        { label: 'Open', shortcut: '⌘O', disabled: !single, onClick: () => openItem(single) },
        { label: 'Quick Look', shortcut: 'Space', disabled: !state.items.length && !sel.length, onClick: quickLookSelection },
        { label: 'Get Info', shortcut: '⌘I', disabled: !single, onClick: () => openInfo(single) },
        { label: 'Rename', shortcut: '↵', disabled: !single || inTrash, onClick: renameSelected },
        { label: 'Duplicate', shortcut: '⌘D', disabled: !sel.length || inTrash, onClick: duplicateSelection },
        { sep: true },
        { label: inTrash ? 'Put Back' : 'Move to Trash', shortcut: '⌘⌫', disabled: !sel.length, onClick: () => (inTrash ? restoreSelection() : trashSelection()) },
        { sep: true },
        { label: 'Close Window', shortcut: '⌘W', onClick: () => setWindowState('closed') },
        { sep: true },
        { label: 'Find', shortcut: '⌘F', onClick: focusSearch },
      ];
    case 'edit':
      return [
        { label: 'Undo', shortcut: '⌘Z', disabled: !state.lastUndo, onClick: undoLast },
        { label: 'Redo', shortcut: '⇧⌘Z', disabled: true },
        { sep: true },
        { label: 'Cut', shortcut: '⌘X', disabled: !sel.length || inTrash, onClick: () => copySelection(true) },
        { label: 'Copy', shortcut: '⌘C', disabled: !sel.length || inTrash, onClick: () => copySelection(false) },
        { label: 'Paste', shortcut: '⌘V', disabled: !canPaste(), onClick: pasteInCwd },
        { label: 'Select All', shortcut: '⌘A', disabled: !state.items.length, onClick: selectAll },
        { sep: true },
        { label: 'Copy Path', shortcut: '⌥⌘C', onClick: copyPathOfSelection },
        { label: 'Tags…', disabled: !sel.length || inTrash, onClick: () => openTagPicker(els.btnTag) },
      ];
    case 'view':
      return [
        { label: 'as Icons', shortcut: '⌘1', checked: state.view === 'icon', onClick: () => setView('icon') },
        { label: 'as List', shortcut: '⌘2', checked: state.view === 'list', onClick: () => setView('list') },
        { label: 'as Columns', shortcut: '⌘3', checked: state.view === 'column', onClick: () => setView('column') },
        { label: 'as Gallery', shortcut: '⌘4', checked: state.view === 'gallery', onClick: () => setView('gallery') },
        { sep: true },
        { label: 'Sort by Name', checked: state.sortKey === 'name', onClick: () => setSort('name', 'asc') },
        { label: 'Sort by Kind', checked: state.sortKey === 'kind', onClick: () => setSort('kind', 'asc') },
        { label: 'Sort by Date Modified', checked: state.sortKey === 'date', onClick: () => setSort('date', 'asc') },
        { label: 'Sort by Size', checked: state.sortKey === 'size', onClick: () => setSort('size', 'asc') },
        { sep: true },
        { label: 'Keep Folders on Top', checked: state.keepFoldersTop, onClick: toggleKeepFoldersTop },
        { sep: true },
        { label: state.showSidebar ? 'Hide Sidebar' : 'Show Sidebar', shortcut: '⌥⌘S', onClick: toggleSidebar },
        { label: state.showPathbar ? 'Hide Path Bar' : 'Show Path Bar', shortcut: '⌥⌘P', onClick: togglePathbar },
        { label: state.showHidden ? 'Hide Hidden Files' : 'Show Hidden Files', shortcut: '⇧⌘.', onClick: toggleHidden },
        { sep: true },
        { label: 'Activity Log…', onClick: openActivityLog },
      ];
    case 'go': {
      const items = [
        { label: 'Back', shortcut: '⌘[', disabled: state.historyIndex <= 0, onClick: goBack },
        { label: 'Forward', shortcut: '⌘]', disabled: state.historyIndex >= state.history.length - 1, onClick: goForward },
        { label: 'Enclosing Folder', shortcut: '⌘↑', disabled: inTrash || (!state.cwd && state.location.kind !== 'tag'), onClick: goUp },
        { sep: true },
      ];
      if (sf.home) items.push({ label: 'Home', shortcut: '⇧⌘H', onClick: () => navigate(sf.home) });
      if (sf.desktop) items.push({ label: 'Desktop', shortcut: '⇧⌘D', onClick: () => navigate(sf.desktop) });
      if (sf.documents) items.push({ label: 'Documents', shortcut: '⇧⌘O', onClick: () => navigate(sf.documents) });
      if (sf.downloads) items.push({ label: 'Downloads', shortcut: '⌥⌘L', onClick: () => navigate(sf.downloads) });
      if (sf.applications) items.push({ label: 'Applications', shortcut: '⇧⌘A', onClick: () => navigate(sf.applications) });
      if (sf.pictures) items.push({ label: 'Pictures', onClick: () => navigate(sf.pictures) });
      if (sf.music) items.push({ label: 'Music', onClick: () => navigate(sf.music) });
      if (sf.videos) items.push({ label: 'Videos', onClick: () => navigate(sf.videos) });
      items.push({ sep: true });
      items.push({ label: 'Trash', shortcut: '⇧⌘⌫', onClick: () => navigate({ kind: 'trash' }) });
      for (const d of (state.info && state.info.drives) || []) {
        if (!d.isSystem) items.push({ label: d.name, onClick: () => navigate(d.path) });
      }
      return items;
    }
    case 'window':
      return [
        { label: 'Minimize', shortcut: '⌘M', disabled: state.windowState !== 'normal', onClick: () => setWindowState('minimized') },
        { label: 'Zoom', disabled: state.windowState === 'closed', onClick: toggleZoom },
        { sep: true },
        { label: state.showSidebar ? 'Hide Sidebar' : 'Show Sidebar', onClick: toggleSidebar },
        { sep: true },
        { label: state.windowState === 'normal' ? 'Bring All to Front' : 'Show Finder Window', onClick: restoreWindow },
        { sep: true },
        { label: truncate(locationTitle(), 30), checked: state.windowState === 'normal', disabled: true, onClick: () => {} },
      ];
    case 'help':
      return [
        { label: 'Keyboard Shortcuts', onClick: openShortcuts },
        { sep: true },
        { label: 'About This Demo', onClick: openAbout },
      ];
    default:
      return [];
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function closeSettings() {
  if (!state.settings) return;
  closeModal(state.settings.modal, { immediate: true });
  state.settings = null;
}

function openSettings() {
  if (state.settings) { closeModal(state.settings.modal, { immediate: true }); state.settings = null; }
  const layer = createOverlayLayer(`<div class="settings-window" role="dialog" aria-modal="true" aria-label="Finder Settings">
    <div class="panel-head">
      <button class="panel-close" type="button" data-close aria-label="Close"><span>×</span></button>
      <span class="panel-title">Finder Settings</span>
    </div>
    <div class="settings-body">
      <div class="set-section-title">Appearance</div>
      <div class="set-group">
        <div class="set-row">
          <div class="set-label">Appearance<small>Choose how windows, menus and the sidebar look.</small></div>
          <div class="seg" data-seg="theme">
            <button class="seg-btn" type="button" data-value="light">Light</button>
            <button class="seg-btn" type="button" data-value="dark">Dark</button>
            <button class="seg-btn" type="button" data-value="auto">Auto</button>
          </div>
        </div>
        <div class="set-row">
          <div class="set-label">Default view<small>The layout used to show items in a folder.</small></div>
          <div class="seg" data-seg="view">
            <button class="seg-btn" type="button" data-value="icon">Icons</button>
            <button class="seg-btn" type="button" data-value="list">List</button>
            <button class="seg-btn" type="button" data-value="column">Columns</button>
            <button class="seg-btn" type="button" data-value="gallery">Gallery</button>
          </div>
        </div>
      </div>
      <div class="set-section-title">Sidebar &amp; Items</div>
      <div class="set-group">
        <div class="set-row"><div class="set-label">Show sidebar</div><input class="switch" type="checkbox" data-set="showSidebar" aria-label="Show sidebar"></div>
        <div class="set-row"><div class="set-label">Show path bar</div><input class="switch" type="checkbox" data-set="showPathbar" aria-label="Show path bar"></div>
        <div class="set-row"><div class="set-label">Show hidden files<small>Files and folders whose names begin with a dot.</small></div><input class="switch" type="checkbox" data-set="showHidden" aria-label="Show hidden files"></div>
        <div class="set-row"><div class="set-label">Keep folders on top<small>When sorting items inside a folder.</small></div><input class="switch" type="checkbox" data-set="keepFoldersTop" aria-label="Keep folders on top"></div>
      </div>
      <div class="set-section-title">System Integration</div>
      <div class="set-group">
        <div class="set-row">
          <div class="set-label">Replace Windows File Explorer<small>Force folders and drives opened from Windows to launch Expl instead of File Explorer.</small></div>
          <input class="switch" type="checkbox" data-set="shellOverride" aria-label="Replace Windows File Explorer">
        </div>
        <div class="set-row set-info-row">
          <div class="set-label"><small id="shellOverrideStatus">Checking system integration…</small></div>
        </div>
      </div>
      <div class="set-footer">
        <span class="hint">Appearance preferences are remembered on this computer.</span>
        <button class="mac-btn" type="button" data-reset>Reset All</button>
      </div>
    </div>
  </div>`);
  const el = layer.firstElementChild;
  let entry = null;
  entry = registerModal({
    layer, el,
    onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); closeModal(entry); } },
    onClose: () => { if (state.settings && state.settings.modal === entry) state.settings = null; },
  });
  state.settings = { layer, el, modal: entry };
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeModal(entry); });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { closeModal(entry); return; }
    const segBtn = e.target.closest('.seg-btn');
    if (segBtn) {
      const seg = segBtn.closest('.seg');
      if (seg.dataset.seg === 'theme') setTheme(segBtn.dataset.value);
      else if (seg.dataset.seg === 'view') { setView(segBtn.dataset.value); syncSettingsUI(); }
      return;
    }
    if (e.target.closest('[data-reset]')) {
      state.theme = 'auto';
      state.view = 'icon';
      state.sortKey = 'name';
      state.sortDir = 'asc';
      state.showHidden = false;
      state.showPathbar = true;
      state.showSidebar = true;
      state.sidebarWidth = 222;
      state.keepFoldersTop = true;
      savePrefs();
      applyTheme();
      applySidebarState();
      reSortAll();
      updateViewSwitch();
      render();
      syncSettingsUI();
    }
  });
  el.addEventListener('change', (e) => {
    const sw = e.target.closest('[data-set]');
    if (!sw) return;
    const key = sw.dataset.set;
    if (key === 'shellOverride') { toggleShellOverride(sw.checked); return; }
    if (key === 'showHidden' && state.showHidden !== sw.checked) { toggleHidden(); return; }
    if (key === 'showSidebar' && state.showSidebar !== sw.checked) { toggleSidebar(); return; }
    if (key === 'showPathbar' && state.showPathbar !== sw.checked) { togglePathbar(); return; }
    if (key === 'keepFoldersTop' && state.keepFoldersTop !== sw.checked) { toggleKeepFoldersTop(); return; }
    syncSettingsUI();
  });
  syncSettingsUI();
  loadShellOverrideStatus();
}

/* ------------------------------------------------------------------ */
/* Windows shell integration (replace File Explorer)                   */
/* ------------------------------------------------------------------ */

function shellOverrideNativeAvailable() {
  return !!(tauriCore && state.info && state.info.platform === 'win32');
}

function shellOverrideStatusText() {
  const sh = state.shellOverride || {};
  if (sh.loading) return 'Checking system integration…';
  if (sh.error) return `Couldn’t update integration: ${sh.error}`;
  if (!sh.supported) return sh.note || 'Only available in the Windows desktop app.';
  if (sh.busy) return 'Updating Windows File Explorer associations…';
  if (sh.enabled) return `Active — folders and drives now open with Expl${sh.exePath ? ` (${sh.exePath})` : ''}. Turn off to restore File Explorer.`;
  return 'Off — Windows File Explorer keeps opening folders and drives normally.';
}

async function loadShellOverrideStatus() {
  if (!shellOverrideNativeAvailable()) {
    state.shellOverride = {
      supported: false, enabled: false, loading: false, busy: false, error: null, exePath: null,
      note: tauriCore ? 'Only available on Windows.' : 'Only available in the Windows desktop app.',
    };
    syncSettingsUI();
    return;
  }
  state.shellOverride = { ...state.shellOverride, loading: true, error: null };
  syncSettingsUI();
  try {
    const res = await tauriCore.invoke('api_shell_override_status');
    state.shellOverride = {
      supported: !!res.supported, enabled: !!res.enabled, loading: false, busy: false, error: null,
      exePath: res.exePath || null, note: res.note || '',
    };
  } catch (err) {
    state.shellOverride = {
      supported: false, enabled: false, loading: false, busy: false,
      error: (typeof err === 'string' ? err : (err && err.message) || 'Unknown error'), exePath: null, note: '',
    };
  }
  syncSettingsUI();
}

async function toggleShellOverride(enabled) {
  const sh = state.shellOverride || {};
  if (sh.loading || sh.busy) { syncSettingsUI(); return; }
  if (!shellOverrideNativeAvailable() || !sh.supported) { syncSettingsUI(); return; }
  if (enabled) {
    const ok = await runDialog({
      iconHTML: glyph('alert', 46),
      title: 'Replace Windows File Explorer?',
      message: 'Expl will become the system handler for opening folders and drives. This writes to your current-user registry (HKCU) and is fully reversed when you turn this switch off. If you move or uninstall Expl, turn it off first (or run Expl from the new location and turn it off there).',
      confirmLabel: 'Replace Explorer', cancelLabel: 'Cancel',
    });
    if (!ok) { syncSettingsUI(); return; }
  }
  state.shellOverride = { ...state.shellOverride, busy: true, error: null };
  syncSettingsUI();
  try {
    const res = await tauriCore.invoke('api_set_shell_override', { enabled });
    state.shellOverride = {
      supported: !!res.supported, enabled: !!res.enabled, loading: false, busy: false, error: null,
      exePath: res.exePath || null, note: res.note || '',
    };
    showToast(res.enabled ? 'Expl now replaces File Explorer for folders and drives.' : 'Windows File Explorer restored.', { duration: 2400 });
  } catch (err) {
    const msg = typeof err === 'string' ? err : (err && err.message) || 'Couldn’t update the system setting.';
    state.shellOverride = { ...state.shellOverride, busy: false, error: msg };
    showToast(msg, { duration: 3600 });
  }
  syncSettingsUI();
}

function syncSettingsUI() {
  const s = state.settings;
  if (!s || !s.el || !s.el.isConnected) return;
  const el = s.el;
  $$('.seg', el).forEach((seg) => {
    const kind = seg.dataset.seg;
    const cur = kind === 'theme' ? state.theme : kind === 'view' ? state.view : null;
    $$('.seg-btn', seg).forEach((b) => b.classList.toggle('active', b.dataset.value === cur));
  });
  const sh = state.shellOverride || {};
  $$('[data-set]', el).forEach((sw) => {
    const key = sw.dataset.set;
    if (key === 'shellOverride') {
      sw.checked = !!sh.enabled;
      sw.disabled = !!sh.loading || !!sh.busy || !sh.supported;
      sw.setAttribute('aria-busy', sh.busy ? 'true' : 'false');
      return;
    }
    sw.checked = key === 'showHidden' ? state.showHidden
      : key === 'showSidebar' ? state.showSidebar
        : key === 'showPathbar' ? state.showPathbar
          : key === 'keepFoldersTop' ? state.keepFoldersTop
            : false;
  });
  const statusEl = el.querySelector('#shellOverrideStatus');
  if (statusEl) {
    statusEl.textContent = shellOverrideStatusText();
    statusEl.classList.toggle('is-error', !!sh.error);
    statusEl.classList.toggle('is-active', !!sh.enabled && !sh.loading && !sh.busy);
  }
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts, About                                           */
/* ------------------------------------------------------------------ */

function openShortcuts() {
  const groups = [
    ['Navigate', [
      ['Back', '⌘['], ['Forward', '⌘]'], ['Enclosing folder', '⌘↑'], ['Home', '⇧⌘H'],
      ['Desktop', '⇧⌘D'], ['Downloads', '⌥⌘L'], ['Search', '⌘F'],
    ]],
    ['View', [
      ['as Icons', '⌘1'], ['as List', '⌘2'], ['as Columns', '⌘3'], ['as Gallery', '⌘4'],
      ['Show / hide sidebar', '⌥⌘S'], ['Show / hide path bar', '⌥⌘P'], ['Show / hide hidden files', '⇧⌘.'], ['Quick Look', 'Space'],
    ]],
    ['Organize', [
      ['New folder', '⇧⌘N'], ['Rename', '↵'], ['Duplicate', '⌘D'], ['Move to Trash', '⌘⌫'],
      ['Get Info', '⌘I'], ['Copy', '⌘C'], ['Cut', '⌘X'], ['Paste', '⌘V'],
      ['Select all', '⌘A'], ['Copy path', '⌥⌘C'], ['Undo', '⌘Z'],
    ]],
  ];
  const layer = createOverlayLayer(`<div class="settings-window" style="width:min(660px, calc(100vw - 36px))" role="dialog" aria-modal="true" aria-label="Keyboard Shortcuts">
    <div class="panel-head">
      <button class="panel-close" type="button" data-close aria-label="Close"><span>×</span></button>
      <span class="panel-title">Keyboard Shortcuts</span>
    </div>
    <div class="settings-body">
      <div class="shortcuts-grid">
        ${groups.map(([title, rows]) => `<div><h4>${esc(title)}</h4>${rows.map(([label, key]) => `<div class="shortcut-row"><span>${esc(label)}</span><kbd>${esc(key)}</kbd></div>`).join('')}</div>`).join('')}
      </div>
      <div class="set-footer"><span class="hint">On Windows and Linux, use Ctrl in place of ⌘ and Alt in place of ⌥.</span></div>
    </div>
  </div>`);
  const el = layer.firstElementChild;
  let entry = null;
  entry = registerModal({
    layer, el,
    onKey: (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); closeModal(entry); } },
  });
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeModal(entry); });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(entry); });
}

function openAbout() {
  const info = state.info || {};
  const os = info.platform === 'win32' ? `Windows · ${info.hostname || ''}`
    : info.platform === 'darwin' ? `macOS · ${info.hostname || ''}` : `Linux · ${info.hostname || ''}`;
  const layer = createOverlayLayer(`<div class="about-window" role="dialog" aria-modal="true" aria-label="About Finder">
    <button class="panel-close" type="button" data-close aria-label="Close"><span>×</span></button>
    <div class="about-logo">${appleLogo(74)}</div>
    <h2>Finder</h2>
    <div class="about-sub">Version 1.0 — macOS-style file manager</div>
    <dl class="about-specs">
      <div class="as-row"><dt>Runtime</dt><dd>${esc(info.runtime || `Node.js ${info.node || ''}`.trim())}</dd></div>
      <div class="as-row"><dt>System</dt><dd>${esc(os)}</dd></div>
      <div class="as-row"><dt>Display</dt><dd>${esc(`${window.screen.width} × ${window.screen.height}`)} · ${window.devicePixelRatio || 1}x</dd></div>
      <div class="as-row"><dt>Home</dt><dd>${esc(info.home || '')}</dd></div>
      <div class="as-row"><dt>Built with</dt><dd>Zero dependencies</dd></div>
    </dl>
    <div class="about-actions"><button class="mac-btn primary" type="button" data-close>OK</button></div>
  </div>`);
  const el = layer.firstElementChild;
  let entry = null;
  entry = registerModal({
    layer, el,
    onKey: (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); closeModal(entry); } },
  });
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeModal(entry); });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(entry); });
}

/* ------------------------------------------------------------------ */
/* Window controls & sidebar resizer                                   */
/* ------------------------------------------------------------------ */

function initWindowControls() {
  els.traffic?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tl]');
    if (!b) return;
    const act = b.dataset.tl;
    if (tauriWindow) {
      // 桌面壳：直接控制原生窗口（关闭 / 最小化 / 缩放）
      if (act === 'close') tauriWindow.close();
      else if (act === 'min') tauriWindow.minimize();
      else if (act === 'zoom') tauriWindow.toggleMaximize();
      return;
    }
    if (act === 'close') setWindowState('closed');
    else if (act === 'min') { if (state.windowState === 'normal') setWindowState('minimized'); else restoreWindow(); }
    else if (act === 'zoom') toggleZoom();
  });
  els.toolbar.addEventListener('dblclick', (e) => {
    // 桌面壳：双击最大化/还原由 Tauri 对 data-tauri-drag-region 的内置脚本处理
    // （mousedown detail===2 → internal_toggle_maximize），这里不能再切一次，否则会切回原状。
    if (tauriWindow) return;
    if (e.target.closest('button, input, .search-box, .view-switch, .tb-title')) return;
    toggleZoom();
  });
  els.win.addEventListener('animationend', () => { els.win.style.animation = 'none'; }, { once: true });
  if (tauriWindow && typeof tauriWindow.onResized === 'function') {
    const syncMaximized = async () => {
      try { els.win.classList.toggle('is-maximized', await tauriWindow.isMaximized()); } catch { /* ignore */ }
    };
    tauriWindow.onResized(syncMaximized);
    syncMaximized();
  }
}

function initSidebarResizer() {
  const rz = els.sidebarResizer;
  let startX = 0;
  let startW = 0;
  let dragging = false;
  const onMove = (e) => {
    if (!dragging) return;
    const w = clamp(startW + (e.clientX - startX), 168, 380);
    state.sidebarWidth = Math.round(w);
    els.win.style.setProperty('--sidebar-w', `${state.sidebarWidth}px`);
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    els.win.classList.remove('is-resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    savePrefs();
  };
  rz.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !state.showSidebar) return;
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startW = els.sidebar.getBoundingClientRect().width;
    try { rz.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    els.win.classList.add('is-resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });
  rz.addEventListener('pointermove', onMove);
  rz.addEventListener('pointerup', onUp);
  rz.addEventListener('pointercancel', onUp);
  rz.addEventListener('dblclick', () => {
    state.sidebarWidth = 222;
    els.win.style.setProperty('--sidebar-w', `${state.sidebarWidth}px`);
    savePrefs();
  });
}

/* ------------------------------------------------------------------ */
/* List view expansion                                                 */
/* ------------------------------------------------------------------ */

async function toggleExpand(path, force) {
  const item = findItem(path);
  if (!item || !item.isDirectory) return;
  const open = force != null ? force : !state.expanded.has(path);
  if (!open) {
    state.expanded.delete(path);
    renderContent({ preserveScroll: true });
    updateStatus();
    return;
  }
  if (!state.childCache.has(path)) {
    try {
      const listing = await api(`/api/list?path=${encodeURIComponent(path)}`);
      state.childCache.set(path, listing.items);
    } catch (err) {
      showToast(`Can’t open “${truncate(item.name, 32)}”. ${err.message}`, { duration: 3400 });
      return;
    }
  }
  state.expanded.add(path);
  renderContent({ preserveScroll: true });
  updateStatus();
  rebuildIndex();
  scrollPathIntoView(path);
}

/* ------------------------------------------------------------------ */
/* Marquee (rubber-band) selection                                     */
/* ------------------------------------------------------------------ */

const MARQUEE_THRESHOLD = 4;
const MARQUEE_EDGE = 28;
let marqueeDrag = null;
let suppressClickAfterMarquee = false;

function isMarqueeDragging() {
  return !!(marqueeDrag && marqueeDrag.active);
}

function marqueeScopeForTarget(target) {
  if (!target || !target.closest) return null;
  if (target.closest('[data-path], [data-action], button, input, textarea, select, a, .list-col, .list-header, .disclosure, .col-preview, .gallery-stage, .empty-state')) return null;
  const view = effectiveView();
  let scope = null;
  if (view === 'icon') scope = target.closest('.view-icon');
  else if (view === 'list') scope = target.closest('.list-body');
  else if (view === 'column') scope = target.closest('.col-column');
  else if (view === 'gallery') scope = target.closest('.gallery-strip');
  if (!scope || !els.content.contains(scope)) return null;
  return { el: scope, view };
}

function marqueeSelectorForView(view) {
  if (view === 'icon') return '.icon-item[data-path]';
  if (view === 'list') return '.list-row[data-path]';
  if (view === 'column') return '.col-item[data-path]';
  return '.strip-item[data-path]';
}

function marqueeSelectionRect(m) {
  const sr = m.scopeEl.getBoundingClientRect();
  const raw = {
    left: Math.min(m.startX, m.clientX), right: Math.max(m.startX, m.clientX),
    top: Math.min(m.startY, m.clientY), bottom: Math.max(m.startY, m.clientY),
  };
  return {
    left: Math.max(raw.left, sr.left),
    right: Math.min(raw.right, sr.right),
    top: Math.max(raw.top, sr.top),
    bottom: Math.min(raw.bottom, sr.bottom),
  };
}

function paintMarqueeSelection(m) {
  const sel = state.selection;
  m.scopeEl.querySelectorAll(m.selector).forEach((el) => {
    const path = el.dataset.path;
    if (!path) return;
    const blockedAncestor = m.view === 'column' && el.classList.contains('ancestor');
    el.classList.toggle('selected', !blockedAncestor && sel.has(path));
  });
}

function updateMarqueeSelection(m) {
  const rect = marqueeSelectionRect(m);
  if (rect.right < rect.left || rect.bottom < rect.top) return;
  const contentRect = els.content.getBoundingClientRect();
  if (m.overlay) {
    m.overlay.style.left = `${Math.round(rect.left - contentRect.left)}px`;
    m.overlay.style.top = `${Math.round(rect.top - contentRect.top)}px`;
    m.overlay.style.width = `${Math.max(0, Math.round(rect.right - rect.left))}px`;
    m.overlay.style.height = `${Math.max(0, Math.round(rect.bottom - rect.top))}px`;
  }
  const next = new Set(m.base);
  let lastHit = null;
  m.scopeEl.querySelectorAll(m.selector).forEach((el) => {
    const path = el.dataset.path;
    if (!path) return;
    if (m.view === 'column' && el.classList.contains('ancestor')) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    if (r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom) {
      next.add(path);
      lastHit = path;
    }
  });
  let changed = next.size !== state.selection.size;
  if (!changed) for (const p of next) if (!state.selection.has(p)) { changed = true; break; }
  if (changed) {
    state.selection = next;
    if (lastHit) state.lastSelected = lastHit;
    else if (m.additive) {
      if (!state.lastSelected || !next.has(state.lastSelected)) {
        state.lastSelected = next.size ? [...next][next.size - 1] : null;
      }
    } else {
      state.lastSelected = null;
    }
    updateStatus();
  }
  paintMarqueeSelection(m);
}

function autoScrollMarqueeScope(m) {
  const sc = m.scopeEl;
  const r = sc.getBoundingClientRect();
  let dx = 0;
  let dy = 0;
  const canV = sc.scrollHeight > sc.clientHeight + 1;
  const canH = sc.scrollWidth > sc.clientWidth + 1;
  if (canV) {
    if (m.clientY < r.top + MARQUEE_EDGE) {
      const f = clamp((r.top + MARQUEE_EDGE - m.clientY) / MARQUEE_EDGE, 0, 1);
      dy = -Math.max(2, Math.round(f * 18));
    } else if (m.clientY > r.bottom - MARQUEE_EDGE) {
      const f = clamp((m.clientY - (r.bottom - MARQUEE_EDGE)) / MARQUEE_EDGE, 0, 1);
      dy = Math.max(2, Math.round(f * 18));
    }
  }
  if (canH) {
    if (m.clientX < r.left + MARQUEE_EDGE) {
      const f = clamp((r.left + MARQUEE_EDGE - m.clientX) / MARQUEE_EDGE, 0, 1);
      dx = -Math.max(2, Math.round(f * 18));
    } else if (m.clientX > r.right - MARQUEE_EDGE) {
      const f = clamp((m.clientX - (r.right - MARQUEE_EDGE)) / MARQUEE_EDGE, 0, 1);
      dx = Math.max(2, Math.round(f * 18));
    }
  }
  if (!dx && !dy) return false;
  const top = sc.scrollTop;
  const left = sc.scrollLeft;
  if (dy) sc.scrollTop += dy;
  if (dx) sc.scrollLeft += dx;
  return sc.scrollTop !== top || sc.scrollLeft !== left;
}

function marqueeTick() {
  const m = marqueeDrag;
  if (!m || !m.active) return;
  const scrolled = autoScrollMarqueeScope(m);
  if (m.dirty || scrolled) {
    m.dirty = false;
    updateMarqueeSelection(m);
  }
  m.raf = requestAnimationFrame(marqueeTick);
}

function beginMarquee(m) {
  m.active = true;
  m.base = m.additive ? new Set(m.initialSelection) : new Set();
  state.selection = new Set(m.base);
  if (!m.additive) state.lastSelected = null;
  const overlay = document.createElement('div');
  overlay.className = 'selection-marquee';
  overlay.setAttribute('aria-hidden', 'true');
  els.content.appendChild(overlay);
  m.overlay = overlay;
  els.content.classList.add('is-marquee-selecting');
  updateMarqueeSelection(m);
  m.raf = requestAnimationFrame(marqueeTick);
}

function onMarqueePointerMove(e) {
  const m = marqueeDrag;
  if (!m || e.pointerId !== m.pointerId) return;
  m.clientX = e.clientX;
  m.clientY = e.clientY;
  if (!m.active) {
    if (Math.hypot(m.clientX - m.startX, m.clientY - m.startY) < MARQUEE_THRESHOLD) return;
    beginMarquee(m);
  }
  e.preventDefault();
  m.dirty = true;
  updateMarqueeSelection(m);
}

function finishMarquee(cancelled = false) {
  const m = marqueeDrag;
  if (!m) return;
  marqueeDrag = null;
  window.removeEventListener('pointermove', onMarqueePointerMove, true);
  window.removeEventListener('pointerup', onMarqueePointerUp, true);
  window.removeEventListener('pointercancel', onMarqueePointerUp, true);
  if (m.raf) cancelAnimationFrame(m.raf);
  if (m.overlay) m.overlay.remove();
  els.content.classList.remove('is-marquee-selecting');
  if (!m.active) return;
  if (cancelled) {
    state.selection = m.initialSelection;
    state.lastSelected = m.initialLastSelected;
  }
  syncSelection();
  suppressClickAfterMarquee = true;
  setTimeout(() => { suppressClickAfterMarquee = false; }, 0);
}

function onMarqueePointerUp(e) {
  const m = marqueeDrag;
  if (!m || e.pointerId !== m.pointerId) return;
  m.clientX = e.clientX;
  m.clientY = e.clientY;
  if (!m.active && Math.hypot(m.clientX - m.startX, m.clientY - m.startY) >= MARQUEE_THRESHOLD) beginMarquee(m);
  finishMarquee(false);
}

function onContentPointerDown(e) {
  if (e.button !== 0 || inlineRenameState || marqueeDrag) return;
  if (e.pointerType === 'touch') return;
  const scope = marqueeScopeForTarget(e.target);
  if (!scope) return;
  // Scrollbar-only hit test for containers: compute from actual pointerdown event.
  const sr = scope.el.getBoundingClientRect();
  if (e.target === scope.el) {
    const sbV = scope.el.offsetWidth - scope.el.clientWidth;
    const sbH = scope.el.offsetHeight - scope.el.clientHeight;
    if (sbV > 0 && scope.el.scrollHeight > scope.el.clientHeight && e.clientX > sr.left + scope.el.clientWidth) return;
    if (sbH > 0 && scope.el.scrollWidth > scope.el.clientWidth && e.clientY > sr.top + scope.el.clientHeight) return;
  }
  marqueeDrag = {
    pointerId: e.pointerId, scopeEl: scope.el, view: scope.view, selector: marqueeSelectorForView(scope.view),
    startX: e.clientX, startY: e.clientY, clientX: e.clientX, clientY: e.clientY,
    additive: !!(e.metaKey || e.ctrlKey), active: false, dirty: false,
    initialSelection: new Set(state.selection), initialLastSelected: state.lastSelected,
    base: null, overlay: null, raf: 0,
  };
  window.addEventListener('pointermove', onMarqueePointerMove, true);
  window.addEventListener('pointerup', onMarqueePointerUp, true);
  window.addEventListener('pointercancel', onMarqueePointerUp, true);
}

function onMarqueeKeyDown(e) {
  if (e.key !== 'Escape' || !marqueeDrag) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  finishMarquee(true);
}

/* ------------------------------------------------------------------ */
/* Event wiring: content, sidebar, path bar, toolbar                   */
/* ------------------------------------------------------------------ */

function onContentClick(e) {
  if (suppressClickAfterMarquee) { suppressClickAfterMarquee = false; return; }
  if (inlineRenameState) return;
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    if (actionEl.dataset.action === 'go-home' && state.info) navigate(state.info.home);
    return;
  }
  const disc = e.target.closest('.disclosure');
  if (disc) {
    const row = disc.closest('.list-row');
    if (row && row.dataset.dir === '1') toggleExpand(row.dataset.path);
    return;
  }
  const sortCol = e.target.closest('.list-col[data-sort]');
  if (sortCol) { setSort(sortCol.dataset.sort); return; }
  const pathEl = e.target.closest('[data-path]');
  if (pathEl && els.content.contains(pathEl)) {
    const path = pathEl.dataset.path;
    const view = effectiveView();
    if (e.metaKey || e.ctrlKey) { toggleSelect(path); return; }
    if (e.shiftKey) { selectRange(path); return; }
    const item = findItem(path);
    if (view === 'column' && item && item.isDirectory && state.location.kind === 'folder' && !state.search.active) {
      selectOnly(path);
      navigate({ kind: 'folder', path: item.path }, { push: true });
      return;
    }
    selectOnly(path);
    return;
  }
  if (e.target.closest('.view, .empty-state')) clearSelection();
}

function onContentDblClick(e) {
  if (inlineRenameState) return;
  if (e.target.closest('.disclosure, .list-col, .empty-state, [data-action], input')) return;
  const pathEl = e.target.closest('[data-path]');
  if (!pathEl || !els.content.contains(pathEl)) return;
  const item = findItem(pathEl.dataset.path);
  if (item) openItem(item);
}

function onContentContextMenu(e) {
  if (inlineRenameState) return;
  if (e.target.closest('input')) return;
  const pathEl = e.target.closest('[data-path]');
  if (pathEl && els.content.contains(pathEl)) {
    e.preventDefault();
    openItemContextMenu(e, pathEl);
    return;
  }
  if (e.target.closest('.view, .empty-state, .content')) {
    e.preventDefault();
    openBackgroundContextMenu(e);
  }
}

function initContentEvents() {
  els.content.addEventListener('scroll', onVirtualScroll, true);
  els.content.addEventListener('scroll', () => { if (marqueeDrag && marqueeDrag.active) marqueeDrag.dirty = true; }, true);
  els.content.addEventListener('pointerdown', onContentPointerDown);
  window.addEventListener('keydown', onMarqueeKeyDown, true);
  window.addEventListener('blur', () => { if (marqueeDrag) finishMarquee(true); });
  els.content.addEventListener('click', onContentClick);
  els.content.addEventListener('dblclick', onContentDblClick);
  els.content.addEventListener('contextmenu', onContentContextMenu);
  // Replace broken image thumbnails with their vector fallback icons.
  els.content.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('thumb-img')) replaceBrokenThumb(t);
  }, true);
}

function initSidebarEvents() {
  els.sidebarContent.addEventListener('click', (e) => {
    const el = e.target.closest('.sb-item');
    if (!el) return;
    if (inlineRenameState) { inlineRenameState.input.blur(); return; }
    if (state.windowState !== 'normal') restoreWindow();
    const kind = el.dataset.navKind;
    if (kind === 'tag') navigate({ kind: 'tag', tag: el.dataset.navTag });
    else if (kind === 'trash') navigate({ kind: 'trash' });
    else navigate({ kind: 'folder', path: el.dataset.navPath });
  });
  els.sidebarContent.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.sb-item');
    if (!el) return;
    e.preventDefault();
    const kind = el.dataset.navKind;
    if (kind === 'trash') {
      openCtxMenu([
        { label: 'Open Trash', icon: 'trash', onClick: () => navigate({ kind: 'trash' }) },
        { sep: true },
        { label: 'Empty Trash…', icon: 'trash', danger: true, disabled: !(state.info && state.info.trashCount > 0), onClick: emptyTrash },
      ], e.clientX, e.clientY);
    } else if (kind === 'tag') {
      openCtxMenu([
        { label: `Open “${TAG_LABELS[el.dataset.navTag]}” Tag`, icon: 'tag', onClick: () => navigate({ kind: 'tag', tag: el.dataset.navTag }) },
      ], e.clientX, e.clientY);
    } else {
      const p = el.dataset.navPath;
      openCtxMenu([
        { label: `Open “${el.title || el.querySelector('.sb-label').textContent}”`, icon: 'folder', onClick: () => navigate({ kind: 'folder', path: p }) },
        { sep: true },
        {
          label: 'Copy Path', icon: 'copy',
          onClick: async () => {
            const ok = await copyText(p);
            showToast(ok ? 'Copied path to clipboard' : 'Couldn’t copy to the clipboard', { duration: 2000 });
          },
        },
        { label: revealLabel(), icon: 'folder', onClick: () => revealItem({ path: p, name: el.title || p }) },
      ], e.clientX, e.clientY);
    }
  });
  els.pathbar.addEventListener('click', (e) => {
    const seg = e.target.closest('[data-nav-path]');
    if (!seg) return;
    navigate({ kind: 'folder', path: seg.dataset.navPath });
  });
  els.pathbar.addEventListener('contextmenu', (e) => {
    const seg = e.target.closest('[data-nav-path]');
    if (!seg) return;
    e.preventDefault();
    const p = seg.dataset.navPath;
    openCtxMenu([
      { label: 'Open', icon: 'folder', onClick: () => navigate({ kind: 'folder', path: p }) },
      { label: 'Copy Path', icon: 'copy', onClick: async () => { const ok = await copyText(p); showToast(ok ? 'Copied path to clipboard' : 'Couldn’t copy to the clipboard', { duration: 2000 }); } },
      { label: revealLabel(), icon: 'folder', onClick: () => revealItem({ path: p, name: seg.title || p }) },
    ], e.clientX, e.clientY);
  });
}

function toggleFloating(anchor, open, id) {
  if (activePopup && activePopup.trigger === anchor) { closePopup(); return; }
  open(anchor);
  if (activePopup) { activePopup.trigger = anchor; activePopup.id = id; }
}

function initToolbarEvents() {
  els.btnSidebar.addEventListener('click', toggleSidebar);
  els.btnBack.addEventListener('click', goBack);
  els.btnForward.addEventListener('click', goForward);
  els.tbTitle.addEventListener('click', () => { if (!els.tbTitle.disabled) goUp(); });
  els.viewSwitch.addEventListener('click', (e) => {
    const b = e.target.closest('.vs-btn');
    if (b) setView(b.dataset.view);
  });
  els.btnSort.addEventListener('click', () => toggleFloating(els.btnSort, openSortMenu, 'sort'));
  els.btnShare.addEventListener('click', () => toggleFloating(els.btnShare, openShareMenu, 'share'));
  els.btnMore.addEventListener('click', () => toggleFloating(els.btnMore, openMoreMenu, 'more'));
  els.btnTag.addEventListener('click', () => {
    if (activePopup && activePopup.trigger === els.btnTag) { closePopup(); return; }
    openTagPicker(els.btnTag);
  });

  els.searchInput.addEventListener('input', onSearchInput);
  els.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (els.searchInput.value) exitSearch(); else els.searchInput.blur();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = els.searchInput.value.trim();
      if (q) runSearch(q);
    }
  });
  els.searchClear.addEventListener('click', () => { exitSearch(); els.searchInput.focus(); });
}

/* ------------------------------------------------------------------ */
/* Event wiring: menu bar, status items, dock                          */
/* ------------------------------------------------------------------ */

function initMenubarEvents() {
  els.menubarMenus?.addEventListener('click', (e) => {
    const trg = e.target.closest('.menu-trigger');
    if (!trg) return;
    if (activePopup && activePopup.type === 'menubar' && activePopup.id === trg.dataset.menu) { closePopup(); return; }
    openMenuBar(trg.dataset.menu);
  });
  els.menubarMenus?.addEventListener('pointerover', (e) => {
    const trg = e.target.closest('.menu-trigger');
    if (!trg || trg.contains(e.relatedTarget)) return;
    if (activePopup && activePopup.type === 'menubar' && activePopup.id !== trg.dataset.menu) openMenuBar(trg.dataset.menu);
  });
  els.menubarStatus?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    const s = btn.dataset.status;
    if (s === 'search') { closePopup(); focusSearch(); }
    else if (s === 'cc') { toggleCCPopover(btn); }
    else if (s === 'wifi') {
      state.ui.wifi = !state.ui.wifi;
      const cc = $('#ccPopover');
      if (cc) syncCCPopover(cc);
      showToast(state.ui.wifi ? 'Wi-Fi is on' : 'Wi-Fi is off', { duration: 1800 });
    } else if (s === 'battery') {
      showToast('Battery is running on wall power.', { duration: 2200 });
    }
  });
}

function initDockEvents() {
  els.dock?.addEventListener('click', (e) => {
    const b = e.target.closest('.dock-item');
    if (!b) return;
    const app = b.dataset.app;
    if (app === 'finder') { restoreWindow(); return; }
    if (app === 'trash') {
      if (state.windowState !== 'normal') { setWindowState('normal'); refresh({ keepSelection: true, silent: true }); }
      navigate({ kind: 'trash' });
      return;
    }
    if (app === 'settings') {
      if (state.windowState !== 'normal') { setWindowState('normal'); refresh({ keepSelection: true, silent: true }); }
      openSettings();
      return;
    }
    bounceDock(app);
    if (app === 'calendar') {
      const now = new Date();
      showToast(`${DAYS_LONG[now.getDay()]}, ${MONTHS_LONG[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`, { duration: 2600 });
      return;
    }
    unavailable(b.dataset.label || app);
  });
}

function initOutsideDismiss() {
  document.addEventListener('pointerdown', (e) => {
    if (!activePopup) return;
    const p = activePopup;
    if (p.el.contains(e.target)) return;
    if (p.trigger && p.trigger.contains(e.target)) return;
    if (p.type === 'menubar' && e.target.closest('.menu-trigger')) return;
    if (p.id === 'cc' && e.target.closest('[data-status="cc"]')) return;
    closePopup();
  }, true);
  window.addEventListener('resize', () => closePopup());
  document.addEventListener('scroll', (e) => {
    if (activePopup && !activePopup.el.contains(e.target)) closePopup();
  }, true);
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
}

function openSelection() {
  const sel = selectionInOrder();
  if (!sel.length) return;
  openItem(sel[0]);
}

function arrowNavigate(key, extend) {
  const order = visibleOrderedPaths();
  if (!order.length) return;
  let idx = state.lastSelected ? order.findIndex((p) => samePath(p, state.lastSelected)) : -1;
  if (idx < 0) idx = order.findIndex((p) => state.selection.has(p));
  let cols = 1;
  if (effectiveView() === 'icon') {
    const grid = els.content.querySelector('.icon-grid');
    if (grid) {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter((t) => t && t !== 'none');
      cols = Math.max(1, tracks.length);
    }
  }
  let next = idx;
  if (key === 'ArrowRight') next = idx < 0 ? 0 : idx + 1;
  else if (key === 'ArrowLeft') next = idx < 0 ? 0 : idx - 1;
  else if (key === 'ArrowDown') next = idx < 0 ? 0 : idx + cols;
  else if (key === 'ArrowUp') next = idx < 0 ? order.length - 1 : idx - cols;
  next = clamp(next, 0, order.length - 1);
  if (next === idx && state.selection.size) return;
  const path = order[next];
  if (extend) {
    if (state.lastSelected && order.includes(state.lastSelected)) {
      // Keep the anchor while extending the range.
      const anchor = state.lastSelected;
      const a = order.indexOf(anchor);
      const [lo, hi] = a <= next ? [a, next] : [next, a];
      state.selection = new Set(order.slice(lo, hi + 1));
      syncSelection({ scroll: true });
    } else {
      selectRange(path);
    }
  } else {
    selectOnly(path, { scroll: true });
  }
}

function typeSelect(key) {
  const now = Date.now();
  if (now - state.typeBuf.time > 900) state.typeBuf.text = '';
  state.typeBuf.text += key.toLowerCase();
  state.typeBuf.time = now;
  const prefix = state.typeBuf.text;
  const order = visibleOrderedPaths();
  let start = state.lastSelected ? order.findIndex((p) => samePath(p, state.lastSelected)) + 1 : 0;
  for (let n = 0; n < order.length; n += 1) {
    const p = order[(start + n) % order.length];
    const it = findItem(p);
    if (it && String(it.name).toLowerCase().startsWith(prefix)) {
      selectOnly(p, { scroll: true });
      return;
    }
  }
}

function handleModifiedShortcut(e, lower) {
  const shift = e.shiftKey;
  const alt = e.altKey;

  // View modes
  if (!shift && !alt && ['1', '2', '3', '4'].includes(lower)) {
    setView(VIEW_KEYS[Number(lower) - 1]);
    return true;
  }
  // Clipboard & editing
  if (!alt && lower === 'a' && !shift) { selectAll(); return true; }
  if (!alt && lower === 'c' && !shift) { if (state.selection.size) copySelection(false); return true; }
  if (!alt && lower === 'x' && !shift) { if (state.selection.size) copySelection(true); return true; }
  if (!alt && lower === 'v' && !shift) { if (canPaste()) pasteInCwd(); return true; }
  if (!alt && lower === 'd' && !shift) { if (state.selection.size) duplicateSelection(); return true; }
  if (!alt && lower === 'z' && !shift) { undoLast(); return true; }
  if (!alt && lower === 'z' && shift) { return true; }
  if (!alt && lower === 'i' && !shift) { const sel = selectionInOrder(); if (sel.length === 1) openInfo(sel[0]); return true; }
  if (!alt && lower === 'f' && !shift) { focusSearch(); return true; }
  if (!alt && lower === 'o' && !shift) { openSelection(); return true; }
  if (!alt && lower === 'n' && shift) { if (state.location.kind === 'folder' && !state.search.active) newFolder(); return true; }
  if (!alt && lower === 'n' && !shift) { restoreWindow(); return true; }
  if (!alt && lower === 'w' && !shift) { if (tauriWindow) tauriWindow.close(); else setWindowState('closed'); return true; }
  if (!alt && lower === 'm' && !shift) { if (tauriWindow) tauriWindow.minimize(); else if (state.windowState === 'normal') setWindowState('minimized'); return true; }
  if (!alt && lower === 'q' && !shift) { showToast('Finder keeps running so you can browse your files.', { duration: 2400 }); return true; }
  if (!alt && lower === ',' && !shift) { openSettings(); return true; }
  if (lower === 'c' && alt && !shift) { copyPathOfSelection(); return true; }
  if (lower === 's' && alt && !shift) { toggleSidebar(); return true; }
  if (lower === 'p' && alt && !shift) { togglePathbar(); return true; }
  if (lower === 'l' && alt && !shift) { const sf = state.info && state.info.specialFolders; if (sf && sf.downloads) navigate(sf.downloads); return true; }
  if (lower === '.' && shift && !alt) { toggleHidden(); return true; }

  // Go menu
  if (lower === '[' && !shift && !alt) { goBack(); return true; }
  if (lower === ']' && !shift && !alt) { goForward(); return true; }
  if (e.key === 'ArrowUp' && !shift && !alt) { goUp(); return true; }
  if (e.key === 'ArrowDown' && !shift && !alt) { openSelection(); return true; }
  if (lower === 'h' && shift && !alt) { if (state.info) navigate(state.info.home); return true; }
  if (lower === 'd' && shift && !alt) { const sf = state.info && state.info.specialFolders; if (sf && sf.desktop) navigate(sf.desktop); return true; }
  if (lower === 'o' && shift && !alt) { const sf = state.info && state.info.specialFolders; if (sf && sf.documents) navigate(sf.documents); return true; }
  if (lower === 'a' && shift && !alt) { const sf = state.info && state.info.specialFolders; if (sf && sf.applications) navigate(sf.applications); return true; }
  if (e.key === 'Backspace' && shift && !alt) { navigate({ kind: 'trash' }); return true; }
  if (e.key === 'Backspace' && !shift && !alt) {
    if (state.location.kind === 'trash') restoreSelection();
    else if (state.selection.size) trashSelection();
    return true;
  }
  return false;
}

function initKeyboard() {
  document.addEventListener('keydown', (e) => {
    // 1. Modal dialogs and Quick Look receive every key first.
    const modal = topModal();
    if (modal) {
      if (typeof modal.onKey === 'function') modal.onKey(e);
      return;
    }
    if (inlineRenameState) return;

    // 2. Escape closes transient popups.
    if (activePopup && e.key === 'Escape') { e.preventDefault(); closePopup(); return; }

    // 3. Inputs and search fields keep their native behavior.
    if (isTypingTarget(e.target)) return;

    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;

    if (mod) {
      if (handleModifiedShortcut(e, lower)) e.preventDefault();
      return;
    }

    if (key === ' ' || e.code === 'Space') {
      e.preventDefault();
      quickLookSelection();
      return;
    }
    if (key === 'Escape') {
      if (state.search.active) { exitSearch(); return; }
      if (activePopup) { closePopup(); return; }
      clearSelection();
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      e.preventDefault();
      arrowNavigate(key, e.shiftKey);
      return;
    }
    if (key === 'Enter') {
      if (e.altKey) { e.preventDefault(); openSelection(); return; }
      const sel = selectionInOrder();
      if (sel.length === 1 && state.location.kind !== 'trash') { e.preventDefault(); renameSelected(); }
      else if (sel.length > 1) { e.preventDefault(); }
      return;
    }
    if (key === 'F2') {
      const sel = selectionInOrder();
      if (sel.length === 1 && state.location.kind !== 'trash') { e.preventDefault(); renameSelected(); }
      return;
    }
    if (key === 'Delete') {
      if (state.location.kind === 'trash') { if (state.selection.size) deleteSelectionPermanently(); }
      else if (state.selection.size) trashSelection();
      e.preventDefault();
      return;
    }
    if (key === 'Backspace') {
      // Plain Backspace does not delete in Finder; Alt+Backspace does nothing either.
      return;
    }
    if (key.length === 1 && !e.altKey && !e.metaKey && !e.ctrlKey && /[a-z0-9]/i.test(key)) {
      typeSelect(key);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Drag & drop                                                         */
/* ------------------------------------------------------------------ */

function clearDropTargets() {
  $$('.drop-target', document).forEach((el) => el.classList.remove('drop-target'));
  state.dropTarget = null;
}

function dropDestinationFor(e) {
  const t = e.target && e.target.closest ? e.target : null;
  if (!t) return null;
  // Content items: only folders accept drops.
  const itemEl = t.closest('[data-path][data-dir="1"]');
  if (itemEl && els.content.contains(itemEl) && !state.search.active) {
    const dest = itemEl.dataset.path;
    if (state.dragPaths.some((p) => samePath(p, dest))) return null;
    if (state.dragPaths.some((p) => isSameOrInside(dest, p))) return null;
    return { el: itemEl, dest };
  }
  // Sidebar folders and drives.
  const sb = t.closest('.sb-item[data-nav-kind="folder"]');
  if (sb && els.sidebar.contains(sb)) {
    const dest = sb.dataset.navPath;
    if (dest && !state.dragPaths.some((p) => samePath(p, dest)) && !state.dragPaths.some((p) => isSameOrInside(dest, p))) {
      return { el: sb, dest };
    }
  }
  // Path bar segments.
  const seg = t.closest('.path-seg[data-nav-path]');
  if (seg && els.pathbar.contains(seg)) {
    const dest = seg.dataset.navPath;
    if (dest && !state.dragPaths.some((p) => samePath(p, dest)) && !state.dragPaths.some((p) => isSameOrInside(dest, p))) {
      return { el: seg, dest };
    }
  }
  // Toolbar title = enclosing folder.
  if (t.closest('#tbTitle') && state.location.kind === 'folder' && state.listing && state.listing.parent && !state.search.active) {
    const dest = state.listing.parent;
    if (!state.dragPaths.some((p) => samePath(p, dest)) && !state.dragPaths.some((p) => isSameOrInside(dest, p))) {
      return { el: els.tbTitle, dest };
    }
  }
  return null;
}

function initDragAndDrop() {
  els.content.addEventListener('dragstart', (e) => {
    if (state.location.kind === 'trash') return;
    const src = e.target.closest && e.target.closest('[data-path]');
    if (!src || !els.content.contains(src)) return;
    const path = src.dataset.path;
    if (!path) return;
    if (!state.selection.has(path)) selectOnly(path);
    const paths = selectionInOrder().map((i) => i.path).filter(Boolean);
    if (!paths.length) return;
    state.dragPaths = paths;
    try {
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('text/plain', paths.join('\n'));
      e.dataTransfer.setData('application/x-finder-paths', JSON.stringify(paths));
    } catch { /* ignore */ }
    paths.forEach((p) => {
      const el = [...els.content.querySelectorAll('[data-path]')].find((n) => n.dataset.path === p);
      if (el) el.classList.add('dragging');
    });
  });

  els.content.addEventListener('dragend', () => {
    state.dragPaths = [];
    $$('.dragging', els.content).forEach((el) => el.classList.remove('dragging'));
    clearDropTargets();
  });

  document.addEventListener('dragover', (e) => {
    if (!state.dragPaths.length) return;
    const hit = dropDestinationFor(e);
    if (!hit) { clearDropTargets(); return; }
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    if (state.dropTarget !== hit.el) {
      clearDropTargets();
      hit.el.classList.add('drop-target');
      state.dropTarget = hit.el;
    }
  });

  document.addEventListener('dragleave', (e) => {
    if (!state.dragPaths.length) return;
    if (!e.relatedTarget) clearDropTargets();
  });

  document.addEventListener('drop', async (e) => {
    if (!state.dragPaths.length) return;
    const hit = dropDestinationFor(e);
    const paths = state.dragPaths.slice();
    state.dragPaths = [];
    $$('.dragging', els.content).forEach((el) => el.classList.remove('dragging'));
    clearDropTargets();
    if (!hit) return;
    e.preventDefault();
    if (hit.el === els.tbTitle) {
      // Move one level up; the selection is preserved through the refresh below.
      await movePathsTo(paths, hit.dest);
      return;
    }
    await movePathsTo(paths, hit.dest);
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

function initToolbarIcons() {
  els.btnSidebar.innerHTML = glyph('sidebar', 19);
  els.btnBack.innerHTML = glyph('chevron-left', 20);
  els.btnForward.innerHTML = glyph('chevron-right', 20);
  els.btnSort.innerHTML = glyph('sort', 19);
  els.btnShare.innerHTML = glyph('share', 19);
  els.btnTag.innerHTML = glyph('tag', 19);
  els.btnMore.innerHTML = glyph('more', 19);
  els.searchClear.innerHTML = glyph('x', 10);
  $$('[data-glyph]', els.toolbar).forEach((el) => {
    el.innerHTML = glyph(el.dataset.glyph, 17);
  });
  if (!els.tbTitle.querySelector('.tb-title-chev')) {
    els.tbTitle.insertAdjacentHTML('beforeend', `<span class="tb-title-chev">${glyph('chevron-down', 11)}</span>`);
  }
}

let clockTimer = null;
let focusRefreshBusy = false;

async function refreshOnFocus() {
  if (focusRefreshBusy || !state.info || state.windowState !== 'normal') return;
  if (state.search.active || inlineRenameState || state.dragPaths.length || isMarqueeDragging() || modalStack.length) return;
  if (Date.now() - state.lastRefresh < 1200) return;
  focusRefreshBusy = true;
  const scrolled = captureScroll();
  try {
    await refresh({ keepSelection: true, silent: true });
    restoreScroll(scrolled);
  } finally {
    focusRefreshBusy = false;
  }
}

/* 文件监听触发的自动刷新：外部程序改动当前目录 → 静默重列（保留选择与滚动位置） */
let autoRefreshBusy = false;
async function autoRefreshFromWatch(ev) {
  if (autoRefreshBusy || !tauriCore) return;
  if (!state.info || state.location.kind !== 'folder' || document.hidden) return;
  if (state.search.active || inlineRenameState || state.dragPaths.length || isMarqueeDragging() || modalStack.length) return;
  const changed = ev && ev.payload && ev.payload.path;
  if (changed && state.cwd && !samePath(changed, state.cwd)) return;
  autoRefreshBusy = true;
  const scrolled = captureScroll();
  try {
    await refresh({ keepSelection: true, silent: true });
    restoreScroll(scrolled);
  } finally {
    autoRefreshBusy = false;
  }
}

/* Liquid Glass: drive the pointer-following refraction glow on the chrome
   surfaces (sidebar, toolbar, bottom bar) with a single rAF-throttled write. */
function initLiquidGlass() {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const surfaces = document.querySelectorAll('.sidebar, .toolbar, .bottom-bar');
  for (const el of surfaces) {
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const paint = () => {
      raf = 0;
      el.style.setProperty('--lg-glow-x', lastX.toFixed(1) + 'px');
      el.style.setProperty('--lg-glow-y', lastY.toFixed(1) + 'px');
    };
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      lastX = e.clientX - r.left;
      lastY = e.clientY - r.top;
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: true });
    const clear = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      el.style.setProperty('--lg-glow-x', '-999px');
      el.style.setProperty('--lg-glow-y', '-999px');
    };
    el.addEventListener('pointerleave', clear, { passive: true });
    el.addEventListener('pointercancel', clear, { passive: true });
  }
}

async function initApp() {
  injectSprite();
  applyTheme();
  applySidebarState();
  initToolbarIcons();

  initLiquidGlass();
  initWindowControls();
  initSidebarResizer();
  initContentEvents();
  initSidebarEvents();
  initToolbarEvents();
  initOutsideDismiss();
  initKeyboard();
  initDragAndDrop();

  if (mediaDark.addEventListener) {
    mediaDark.addEventListener('change', () => { if (state.theme === 'auto') applyTheme(); });
  } else if (mediaDark.addListener) {
    mediaDark.addListener(() => { if (state.theme === 'auto') applyTheme(); });
  }

  try {
    state.info = await api('/api/info');
  } catch (err) {
    els.content.innerHTML = `<div class="empty-state"><span class="es-ico">${glyph('alert', 56)}</span>` +
      `<div class="es-title">Can’t Reach the Finder Service</div>` +
      `<div class="es-sub">${esc(err.message || 'Start the local server and reload this page.')}</div></div>`;
    return;
  }

  buildSidebar();
  await loadTags();

  let startup = null;
  if (tauriCore) {
    try { startup = await tauriCore.invoke('api_startup_target'); } catch { startup = null; }
  }
  const startupSelect = startup && startup.select ? [startup.select] : null;
  let loc = startup && startup.directory ? { kind: 'folder', path: startup.directory } : readSavedLocation();
  if (!loc) loc = { kind: 'folder', path: state.info.home };
  if (loc.kind === 'folder' && !loc.path) loc = { kind: 'folder', path: state.info.home };

  state.history = [{ ...loc }];
  state.historyIndex = 0;
  await applyHistoryLocation(loc, startupSelect);
  // If the remembered folder no longer exists, fall back to the home folder.
  if (state.error && loc.kind === 'folder' && !samePath(loc.path, state.info.home)) {
    state.history = [{ kind: 'folder', path: state.info.home }];
    state.historyIndex = 0;
    await applyHistoryLocation(state.history[0]);
  }
  refreshTrashCount();
  document.documentElement.classList.add('app-ready');

  // Like Finder, pick up external changes when the window regains focus.
  window.addEventListener('focus', () => { refreshOnFocus(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshOnFocus(); });
  // Desktop shell: Rust-side directory watcher pushes finder-fs-changed after debounce.
  if (tauriEvent) {
    try {
      tauriEvent.listen('finder-fs-changed', (ev) => { autoRefreshFromWatch(ev); });
    } catch { /* ignore */ }
  }
}

initApp();

/* 桌面壳调试桥：仅暴露传输层与视图辅助函数，供集成自测 / 排障在控制台直接调用（不参与任何业务流程） */
try { window.__finder = { api, rawUrl, state }; } catch { /* ignore */ }

