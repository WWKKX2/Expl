#!/usr/bin/env node
/*
 * 构建 GitHub Pages 静态演示站（输出到 pages-dist/，不提交）
 * ------------------------------------------------------------------
 * 1. 复制 public/ 前端资源
 * 2. 把 demo-folder/ 复制为 demo-files/（供 <img>/<video> 等直接引用原文件）
 * 3. 扫描 demo-folder/ 生成 demo-data.js（虚拟文件系统清单 + 文本内容）
 * 4. 复制 site-demo/demo-backend.js（浏览器内的 /api/* 模拟后端）
 * 5. 把前端里的根绝对路径（/styles.css、/vendor/…）改写为相对路径，
 *    以适配 GitHub Pages 的项目子路径 https://<user>.github.io/Expl/
 * 6. 在 index.html 注入演示后端脚本与演示标识
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'pages-dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DEMO_DIR = path.join(ROOT, 'demo-folder');
const SHIM_DIR = path.join(ROOT, 'site-demo');

const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'json', 'jsonc', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss',
  'html', 'htm', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'csv', 'tsv', 'log', 'py',
  'rs', 'sh', 'bat', 'ps1', 'sql', 'c', 'h', 'cpp', 'hpp', 'java', 'go', 'rb', 'php', 'swift', 'kt',
]);

function walk(dir, base = dir, out = []) {
  for (const name of fs.readdirSync(dir).sort((a, b) => a.localeCompare(b))) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (st.isDirectory()) {
      out.push({ path: rel, dir: true, size: 0, mtime: Math.round(st.mtimeMs) });
      walk(full, base, out);
    } else {
      const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
      const entry = { path: rel, dir: false, size: st.size, mtime: Math.round(st.mtimeMs), raw: rel };
      if (TEXT_EXTS.has(ext) && st.size <= 512 * 1024) {
        entry.text = fs.readFileSync(full, 'utf8');
      }
      out.push(entry);
    }
  }
  return out;
}

function patch(file, replacements) {
  const full = path.join(OUT, file);
  let text = fs.readFileSync(full, 'utf8');
  for (const [search, replace, { all = false } = {}] of replacements) {
    if (!text.includes(search)) throw new Error(`[build-pages] patch target not found in ${file}: ${search}`);
    text = all ? text.split(search).join(replace) : text.replace(search, replace);
  }
  fs.writeFileSync(full, text);
}

/* 1. clean + copy public/ */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(PUBLIC_DIR, OUT, { recursive: true });

/* 2. demo-files/ (static copies for <img>, <video>, <audio>, pdf.js) */
fs.cpSync(DEMO_DIR, path.join(OUT, 'demo-files'), { recursive: true });

/* 3. demo-data.js */
const entries = walk(DEMO_DIR);
const dataJs = '/* 由 scripts/build-pages.mjs 自动生成，请勿手改 */\n' +
  `window.__EXPL_DEMO_DATA__ = ${JSON.stringify({ source: 'demo-folder', entries })}\n`;
fs.writeFileSync(path.join(OUT, 'demo-data.js'), dataJs, 'utf8');

/* 4. browser-side backend */
fs.copyFileSync(path.join(SHIM_DIR, 'demo-backend.js'), path.join(OUT, 'demo-backend.js'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

/* 5. rewrite root-absolute URLs to relative ones (GitHub Pages project site) */
patch('styles.css', [
  ['url("/css/', 'url("./css/', { all: true }],
]);
patch('css/base.css', [
  ['url("/fonts/inter-var.woff2")', 'url("../fonts/inter-var.woff2")'],
]);
patch('js/app.js', [
  [
    'return `/api/raw?path=${encodeURIComponent(item.path)}&v=${Math.floor(item.mtime || 0)}`;',
    'if (window.__EXPL_DEMO__) return window.__EXPL_DEMO__.rawUrl(item);\n  return `/api/raw?path=${encodeURIComponent(item.path)}&v=${Math.floor(item.mtime || 0)}`;',
  ],
  ["s.src = '/vendor/mammoth.browser.min.js'", "s.src = './vendor/mammoth.browser.min.js'"],
  ["s.src = '/vendor/pdfjs/legacy/pdf.min.js'", "s.src = './vendor/pdfjs/legacy/pdf.min.js'"],
  ["workerSrc = '/vendor/pdfjs/legacy/pdf.worker.min.js'", "workerSrc = './vendor/pdfjs/legacy/pdf.worker.min.js'"],
  ["cMapUrl: '/vendor/pdfjs/cmaps/'", "cMapUrl: './vendor/pdfjs/cmaps/'"],
  ["standardFontDataUrl: '/vendor/pdfjs/standard_fonts/'", "standardFontDataUrl: './vendor/pdfjs/standard_fonts/'"],
]);

/* 6. index.html: relative assets + inject demo scripts + badge */
const badge = '<div id="demoBadge" style="position:fixed;right:14px;bottom:12px;z-index:99999;padding:5px 11px;border-radius:999px;' +
  'font:12px/1.5 -apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;color:rgba(255,255,255,.94);' +
  'background:rgba(30,30,32,.62);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);' +
  'border:1px solid rgba(255,255,255,.18);pointer-events:none;letter-spacing:.2px;white-space:nowrap;">' +
  'GitHub Pages 静态演示 · 数据来自 demo-folder，操作仅保存在内存，刷新后还原</div>';
patch('index.html', [
  ['<title>Finder</title>', '<title>Expl · Finder 风格文件管理器（在线演示）</title>'],
  ['href="/styles.css"', 'href="./styles.css"'],
  [
    '<script type="module" src="/js/app.js"></script>',
    '  <script src="./demo-data.js"></script>\n' +
    '  <script src="./demo-backend.js"></script>\n' +
    '  <script type="module" src="./js/app.js"></script>\n' +
    `  ${badge}`,
  ],
]);

const files = fs.readdirSync(OUT, { recursive: true }).length;
console.log(`[build-pages] pages-dist ready: ${entries.length} demo entries, ${files} output entries`);