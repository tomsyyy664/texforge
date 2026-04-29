'use strict';

// ─── STATE ────────────────────────────────────────────────────────────────────
const S = {
  workspace: null,
  tabs: [], activeTab: null,
  settings: {},
  zoom: 1.0, layout: 'split',
  currentPdf: null,
  autoSaveTimer: null, previewTimer: null,
  ctxPath: null,
};

const $ = id => document.getElementById(id);
const ipc = window.api;
const sep = '\\';

// ─── TOAST ────────────────────────────────────────────────────────────────────
function toast(msg, type = 'info') {
  let t = $('_toast');
  if (!t) {
    t = Object.assign(document.createElement('div'), { id: '_toast' });
    t.style.cssText = 'position:fixed;bottom:32px;left:50%;transform:translateX(-50%);padding:7px 18px;font-size:11px;font-family:var(--px);letter-spacing:0.1em;z-index:99999;border:1px solid;pointer-events:none;transition:opacity 0.3s;background:var(--bg0);';
    document.body.appendChild(t);
  }
  const c = { info: '#00ffcc', error: '#ff3355', ok: '#00ffcc' };
  t.style.color = t.style.borderColor = c[type] || c.info;
  t.style.opacity = '1';
  t.textContent = msg;
  clearTimeout(t._t);
  t._t = setTimeout(() => t.style.opacity = '0', 2500);
}

// ─── DIALOG ───────────────────────────────────────────────────────────────────
function askName(def = 'documento') {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:99999;display:flex;align-items:center;justify-content:center;';
    ov.innerHTML = `
      <div style="background:#160022;border:2px solid #ff00aa;padding:24px;min-width:300px;font-family:'Share Tech Mono',monospace;">
        <div style="font-size:11px;color:#00ffcc;letter-spacing:0.15em;margin-bottom:14px;">▸ NOMBRE DEL ARCHIVO</div>
        <input type="text" value="${def}" style="width:100%;background:#0a0010;border:1px solid #00ccaa;color:#00ffcc;padding:8px 10px;font-size:13px;font-family:inherit;box-sizing:border-box;margin-bottom:14px;outline:none;">
        <div style="display:flex;gap:8px;">
          <button data-ok style="flex:1;padding:8px;background:#ff00aa;color:#0a0010;border:none;font-family:inherit;font-size:12px;font-weight:700;letter-spacing:0.1em;cursor:pointer;">✓ CREAR</button>
          <button data-cancel style="flex:1;padding:8px;background:#1e0030;color:#cc99cc;border:1px solid #280040;font-family:inherit;font-size:12px;cursor:pointer;">✕ CANCELAR</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const inp = ov.querySelector('input');
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    const done = val => { document.body.removeChild(ov); resolve(val); };
    ov.querySelector('[data-ok]').onclick = () => done(inp.value.trim() || def);
    ov.querySelector('[data-cancel]').onclick = () => done(null);
    inp.onkeydown = e => { if (e.key === 'Enter') done(inp.value.trim() || def); if (e.key === 'Escape') done(null); };
  });
}

// ─── INIT ─────────────────────────────────────────────────────────────────────
async function init() {
  if (!ipc) { document.body.innerHTML = '<div style="color:#ff3355;padding:40px;font-family:monospace">ERROR: window.api no disponible</div>'; return; }

  S.settings = await ipc.getSettings();
  applySettings(S.settings);

  // Wire everything
  $('btn-minimize').onclick = () => ipc.minimize();
  $('btn-maximize').onclick = () => ipc.maximize();
  $('btn-close').onclick    = () => ipc.close();
  ipc.on('window-state', st => $('btn-maximize').textContent = st === 'maximized' ? 'RST' : 'MAX');

  wireEditor();
  wireSidebar();
  wireCompile();
  wireLayout();
  wireResizer();
  wireLog();
  wireCtxMenus();
  wireKeyboard();
  wireThemePicker();

  setLayout('split');
  await checkEngines();

  // Restore last workspace
  const lastWs = await ipc.getLastWorkspace();
  if (lastWs) await loadWorkspace(lastWs);
}

// ─── SETTINGS ─────────────────────────────────────────────────────────────────
function applySettings(s) {
  const ed = $('editor');
  if (ed) { ed.style.fontSize = (s.fontSize || 12) + 'px'; ed.style.tabSize = s.tabSize || 2; ed.style.whiteSpace = s.wordWrap ? 'pre-wrap' : 'pre'; }
  if (s.accentColor) document.documentElement.style.setProperty('--mg', s.accentColor);
  const sel = $('engine-selector');
  if (sel) sel.value = s.compilEngine || 'pdflatex';
}

// ─── EDITOR ───────────────────────────────────────────────────────────────────
function wireEditor() {
  const ed = $('editor');
  const ln = $('line-numbers');

  ed.addEventListener('input', () => {
    const tab = getTab(); if (tab) { tab.content = ed.value; tab.modified = true; }
    renderTabs(); updateLN(); updateCursor();
    triggerAutoSave(); triggerPreview();
  });

  ed.addEventListener('scroll', () => ln.scrollTop = ed.scrollTop);
  ed.addEventListener('click', updateCursor);
  ed.addEventListener('keyup', updateCursor);

  ed.addEventListener('keydown', e => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const sp = ' '.repeat(S.settings.tabSize || 2), s = ed.selectionStart;
      ed.value = ed.value.slice(0, s) + sp + ed.value.slice(ed.selectionEnd);
      ed.selectionStart = ed.selectionEnd = s + sp.length;
      ed.dispatchEvent(new Event('input'));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveActive(); return; }
    const pairs = { '{': '}', '[': ']', '(': ')' };
    if (pairs[e.key]) {
      e.preventDefault();
      const s = ed.selectionStart, end = ed.selectionEnd, sel = ed.value.slice(s, end);
      ed.value = ed.value.slice(0, s) + e.key + sel + pairs[e.key] + ed.value.slice(end);
      ed.selectionStart = ed.selectionEnd = s + 1 + sel.length;
      ed.dispatchEvent(new Event('input'));
    }
  });

  $('btn-save').onclick   = saveActive;
  $('btn-clean').onclick  = cleanAux;
  $('btn-format').onclick = () => {
    let c = $('editor').value;
    c = c.replace(/\n{3,}/g, '\n\n').replace(/([^\n])(\\begin)/g, '$1\n$2').replace(/(\\end\{[^}]+\})([^\n])/g, '$1\n$2');
    $('editor').value = c;
    $('editor').dispatchEvent(new Event('input'));
    toast('✓ Formato aplicado');
  };
}

function updateLN() {
  const ed = $('editor'), ln = $('line-numbers');
  const n = ed.value.split('\n').length;
  const lh = Math.round((S.settings.fontSize || 12) * 1.7);
  ln.innerHTML = Array.from({ length: n }, (_, i) => `<div style="height:${lh}px">${i+1}</div>`).join('');
  ln.scrollTop = ed.scrollTop;
}

function updateCursor() {
  const ed = $('editor'), text = ed.value.slice(0, ed.selectionStart), lines = text.split('\n');
  $('sb-pos').textContent = `Ln ${lines.length}, Col ${lines[lines.length-1].length+1}`;
}

function triggerAutoSave() {
  if (!S.settings.autoSave) return;
  const tab = getTab();
  if (!tab?.path) return;
  clearTimeout(S.autoSaveTimer);
  S.autoSaveTimer = setTimeout(saveActive, S.settings.autoSaveDelay || 2000);
}

async function saveActive() {
  const tab = getTab(); if (!tab) return;
  if (!tab.path) {
    const p = await ipc.saveFileDialog(tab.name);
    if (!p) return;
    tab.path = p; tab.name = p.split(/[/\\]/).pop();
  }
  const r = await ipc.writeFile(tab.path, tab.content);
  if (r.ok) { tab.modified = false; renderTabs(); toast('✓ Guardado'); }
  else toast('✕ Error: ' + r.error, 'error');
}

async function cleanAux() {
  const tab = getTab();
  if (!tab?.path) { toast('Abre un archivo primero', 'error'); return; }
  const r = await ipc.cleanAux(tab.path);
  if (r.ok) toast(`✓ ${r.cleaned} auxiliares eliminados`);
}

// ─── TABS ──────────────────────────────────────────────────────────────────────
const getTab = () => S.tabs.find(t => t.id === S.activeTab) || null;

function openTab(filePath, content) {
  const ex = S.tabs.find(t => t.path === filePath);
  if (ex) { activateTab(ex.id); return; }
  const id = 'tab-' + Date.now();
  const name = filePath ? filePath.split(/[/\\]/).pop() : 'Sin título';
  S.tabs.push({ id, path: filePath, name, content: content || '', modified: false });
  activateTab(id);
}

function activateTab(id) {
  S.activeTab = id;
  const tab = getTab();
  if (tab) {
    $('editor').value = tab.content;
    $('current-file-title').textContent = tab.name;
    $('sb-file').textContent = tab.name;
    $('editor-file-info').textContent = tab.path || 'Nuevo archivo';
    updateLN(); updateCursor();
    $('editor').focus();
    triggerPreview();
  }
  renderTabs();
}

function closeTab(id) {
  const tab = S.tabs.find(t => t.id === id);
  if (tab?.modified && !confirm(`¿Cerrar "${tab.name}" sin guardar?`)) return;
  const idx = S.tabs.findIndex(t => t.id === id);
  S.tabs.splice(idx, 1);
  if (S.activeTab === id) {
    const next = S.tabs[idx] || S.tabs[idx - 1];
    if (next) activateTab(next.id);
    else { S.activeTab = null; $('editor').value = ''; $('current-file-title').textContent = 'Sin archivo'; $('line-numbers').innerHTML = ''; }
  }
  renderTabs();
}

function renderTabs() {
  const list = $('tabs-list');
  list.innerHTML = '';
  S.tabs.forEach(tab => {
    const d = document.createElement('div');
    d.className = 'tab' + (tab.id === S.activeTab ? ' active' : '');
    d.innerHTML = `<span style="font-size:9px;color:var(--cy)">▸</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis">${tab.name}</span>${tab.modified ? '<span class="tab-modified"></span>' : ''}<button class="tab-close">✕</button>`;
    d.onclick = e => { if (!e.target.classList.contains('tab-close')) activateTab(tab.id); };
    d.querySelector('.tab-close').onclick = e => { e.stopPropagation(); closeTab(tab.id); };
    list.appendChild(d);
  });
}

// ─── SIDEBAR ──────────────────────────────────────────────────────────────────
function wireSidebar() {
  $('btn-open-folder').onclick = $('btn-open-ws-main').onclick = openFolder;
  $('btn-new-file').onclick   = () => newFile();
  $('btn-new-folder').onclick = newFolder;
  $('engine-selector').onchange = e => {
    S.settings.compilEngine = e.target.value;
    $('sb-engine').textContent = e.target.options[e.target.selectedIndex].text;
  };
}

async function openFolder() {
  const p = await ipc.openFolderDialog();
  if (p) await loadWorkspace(p);
}

async function newFile() {
  const name = await askName('documento');
  if (!name) return;
  const fileName = (name.endsWith('.tex') ? name : name + '.tex').replace(/[^a-zA-Z0-9_\-\.áéíóúÁÉÍÓÚñÑ ]/g, '_');
  const template = makeTemplate(fileName.replace('.tex', ''));

  if (S.workspace) {
    const fp = S.workspace + sep + fileName;
    const r = await ipc.writeFile(fp, template);
    if (r.ok) { openTab(fp, template); await renderTree(S.workspace); toast('✓ ' + fileName); }
    else toast('✕ ' + r.error, 'error');
  } else {
    openTab(null, template);
  }
}

async function newFolder() {
  if (!S.workspace) { toast('Abre una carpeta primero', 'error'); return; }
  const name = await askName('nueva-carpeta');
  if (name) { await ipc.createFolder(S.workspace, name); await renderTree(S.workspace); }
}

function makeTemplate(title) {
  return [
    '\\documentclass[12pt]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[spanish]{babel}',
    '\\usepackage[margin=2.5cm]{geometry}',
    '\\usepackage{amsmath, amsfonts}',
    '', `\\title{${title}}`, '\\author{Tu Nombre}', '\\date{\\today}', '',
    '\\begin{document}', '', '\\maketitle', '',
    '\\section{Introducción}', 'Escribe aquí...',
    '', '\\end{document}'
  ].join('\n');
}

async function loadWorkspace(dirPath) {
  S.workspace = dirPath;
  await renderTree(dirPath);
  $('current-file-title').textContent = dirPath.split(/[/\\]/).pop();
  await ipc.saveLastWorkspace(dirPath);
  toast('✓ Carpeta: ' + dirPath.split(/[/\\]/).pop());
}

async function renderTree(dirPath) {
  const items = await ipc.readDir(dirPath);
  const tree = $('file-tree');
  tree.innerHTML = '';
  buildTree(items, tree);
}

function buildTree(items, container) {
  items.forEach(item => {
    if (item.name.startsWith('.')) return;
    if (item.isDir) {
      const w = document.createElement('div');
      w.className = 'tree-folder'; w.dataset.path = item.path;
      w.innerHTML = `<div class="tree-folder-header"><span class="folder-arrow">▶</span><span style="font-size:10px;color:var(--mg)">■</span><span class="folder-label">${item.name}</span></div><div class="tree-folder-children"></div>`;
      w.querySelector('.tree-folder-header').onclick = () => toggleFolder(w);
      w.querySelector('.tree-folder-header').oncontextmenu = e => showCtx(e, item.path, true);
      container.appendChild(w);
    } else {
      const color = S.settings.fileColors?.[item.path] || '';
      const d = document.createElement('div');
      d.className = 'tree-file'; d.dataset.path = item.path;
      d.innerHTML = `<span style="font-size:9px;color:var(--wh3)">▸</span><span class="file-label">${item.name}</span>${color ? `<span class="color-tag ${color}"></span>` : ''}`;
      d.onclick = () => openFromTree(item.path, d);
      d.oncontextmenu = e => showCtx(e, item.path, false);
      container.appendChild(d);
    }
  });
}

async function toggleFolder(el) {
  el.classList.toggle('open');
  if (el.classList.contains('open')) {
    const ch = el.querySelector('.tree-folder-children');
    const items = await ipc.readDir(el.dataset.path);
    ch.innerHTML = ''; buildTree(items, ch);
  }
}

async function openFromTree(filePath, el) {
  document.querySelectorAll('.tree-file').forEach(f => f.classList.remove('active'));
  el?.classList.add('active');
  const r = await ipc.readFile(filePath);
  if (r.ok) openTab(filePath, r.content);
  else toast('✕ No se pudo abrir', 'error');
}

// ─── COMPILE ──────────────────────────────────────────────────────────────────
function wireCompile() {
  $('btn-compile').onclick = () => compileActive();
  ipc.on('compile-log', line => appendLog('info', line));
  ipc.on('compile-progress', ({ pass, total }) => $('log-summary').textContent = `Compilando ${pass}/${total}...`);
}

async function compileActive() {
  const tab = getTab(); if (!tab) { toast('Escribe algo primero', 'error'); return; }
  tab.content = $('editor').value;
  if (!tab.content.trim()) { toast('Escribe algo primero', 'error'); return; }

  if (!tab.path) {
    const name = await askName('documento');
    if (!name) return;
    const fileName = name.endsWith('.tex') ? name : name + '.tex';
    tab.path = S.workspace ? S.workspace + sep + fileName : null;
    if (!tab.path) { const p = await ipc.saveFileDialog(fileName); if (!p) return; tab.path = p; }
    tab.name = tab.path.split(/[/\\]/).pop();
    renderTabs();
  }

  const wr = await ipc.writeFile(tab.path, tab.content);
  if (!wr.ok) { toast('✕ Error al guardar', 'error'); return; }
  tab.modified = false; renderTabs();

  const btn = $('btn-compile'), badge = $('prev-status');
  btn.textContent = '⏳ COMPILING...'; btn.classList.add('running');
  badge.textContent = '■ COMPILANDO'; badge.className = 'status-badge compiling';
  $('log-panel').classList.remove('collapsed');
  $('log-content').innerHTML = '';
  appendLog('info', `▶ ${S.settings.compilEngine || 'pdflatex'} → ${tab.path}`);

  const res = await ipc.compile({ filePath: tab.path, engine: S.settings.compilEngine || 'pdflatex', passes: 2 });

  btn.textContent = '▶ COMPILE'; btn.classList.remove('running');

  if (res.ok && res.pdfPath) {
    badge.textContent = '■ COMPILADO'; badge.className = 'status-badge ok';
    $('log-summary').textContent = `✓ OK · ${res.warnings.length} avisos`;
    appendLog('info', '✓ PDF: ' + res.pdfPath);
    $('sb-errors').classList.add('hidden');
    S.currentPdf = res.pdfPath;
    showPdfSuccess(res.pdfPath);
    await ipc.cleanAux(tab.path);
    ipc.openPdf(res.pdfPath);
    if (S.workspace) await renderTree(S.workspace);
  } else {
    badge.textContent = '■ ERROR'; badge.className = 'status-badge error';
    const errs = res.errors || [];
    $('log-summary').textContent = `✕ ${errs.length} error(es)`;
    if (res.error) appendLog('error', res.error);
    errs.forEach(e => appendLog('error', `  ✕ Línea ${e.line || '?'}: ${e.message}`));
    if (res.log) appendLog('info', res.log.slice(-2000));
    $('sb-errors').textContent = `✕ ${errs.length} error(es)`; $('sb-errors').classList.remove('hidden');
    toast('✕ Error — revisa el log', 'error');
  }
}

function showPdfSuccess(pdfPath) {
  const safe = pdfPath.replace(/\\/g, '\\\\');
  $('preview-content').innerHTML = `
    <div style="padding:32px;text-align:center;">
      <div style="font-size:36px;margin-bottom:10px;color:#00ccaa;">✓</div>
      <div style="font-size:14px;font-weight:700;color:#333;margin-bottom:6px;font-family:monospace;">PDF generado</div>
      <div style="font-size:10px;color:#888;margin-bottom:16px;word-break:break-all;font-family:monospace;">${pdfPath}</div>
      <button onclick="window.api.showInExplorer('${safe}');this.textContent='✓ Abierto!'" style="padding:8px 18px;background:#0a0010;color:#00ffcc;border:1px solid #00ccaa;font-family:monospace;font-size:12px;letter-spacing:0.1em;cursor:pointer;">▸ ABRIR CARPETA</button>
    </div>`;
}

// ─── LAYOUT ───────────────────────────────────────────────────────────────────
function wireLayout() {
  ['split', 'editor', 'preview'].forEach(m => $('btn-layout-' + m).onclick = () => setLayout(m));
}

function setLayout(mode) {
  S.layout = mode;
  $('workspace').className = 'layout-' + mode;
  ['split', 'editor', 'preview'].forEach(m => $('btn-layout-' + m).classList.toggle('active', m === mode));
}

// ─── RESIZER ──────────────────────────────────────────────────────────────────
function wireResizer() {
  const h = $('resize-handle');
  let drag = false, x0, ew0, pw0;
  h.addEventListener('mousedown', e => {
    drag = true; x0 = e.clientX;
    ew0 = $('editor-panel').offsetWidth; pw0 = $('preview-panel').offsetWidth;
    document.body.style.cssText += 'cursor:col-resize;user-select:none;';
  });
  document.addEventListener('mousemove', e => {
    if (!drag) return;
    const nw = Math.max(200, Math.min(ew0 + pw0 - 200, ew0 + e.clientX - x0));
    $('editor-panel').style.flex = 'none'; $('editor-panel').style.width = nw + 'px';
    $('preview-panel').style.flex = '1';
  });
  document.addEventListener('mouseup', () => {
    if (!drag) return; drag = false;
    document.body.style.cursor = ''; document.body.style.userSelect = '';
  });
}

// ─── LOG ──────────────────────────────────────────────────────────────────────
function wireLog() {
  $('btn-toggle-log').onclick = () => $('log-panel').classList.toggle('collapsed');
  $('btn-clear-log').onclick  = () => { $('log-content').innerHTML = ''; $('log-summary').textContent = ''; };
}

function appendLog(type, text) {
  if (!text?.trim()) return;
  const d = document.createElement('div');
  d.className = 'log-' + type; d.textContent = text;
  const lc = $('log-content'); lc.appendChild(d); lc.scrollTop = lc.scrollHeight;
}

// ─── ENGINES ──────────────────────────────────────────────────────────────────
async function checkEngines() {
  const res = await ipc.checkLatex();
  ['pdflatex', 'xelatex', 'lualatex'].forEach(e => {
    const row = $('engine-' + e); if (!row) return;
    const badge = row.querySelector('.engine-badge'), dot = row.querySelector('.engine-dot');
    badge.textContent = res[e] ? 'OK' : '✗';
    badge.className = 'engine-badge ' + (res[e] ? 'ok' : 'missing');
    dot.style.background = res[e] ? 'var(--cy)' : 'var(--rd)';
  });
}

// ─── CONTEXT MENUS ────────────────────────────────────────────────────────────
function wireCtxMenus() {
  document.addEventListener('click', () => {
    ['ctx-file', 'ctx-folder'].forEach(id => $( id).classList.remove('visible'));
    $('color-picker-popup').classList.add('hidden');
  });

  $('ctx-file').addEventListener('click', async e => {
    const action = e.target.closest('.ctx-item')?.dataset.action;
    if (!action || !S.ctxPath) return;
    const p = S.ctxPath;
    if (action === 'open')      await openFromTree(p, document.querySelector(`.tree-file[data-path="${p}"]`));
    if (action === 'rename')    showRename(p);
    if (action === 'color')     showColorPicker(p);
    if (action === 'reveal')    ipc.showInExplorer(p);
    if (action === 'duplicate') {
      const r = await ipc.readFile(p);
      if (r.ok) { const ext = p.includes('.') ? '.' + p.split('.').pop() : ''; await ipc.writeFile(p.replace(/(\.[^.]+)?$/, '_copia$1'), r.content); await renderTree(S.workspace); }
    }
    if (action === 'delete' && confirm(`¿Eliminar "${p.split(/[/\\]/).pop()}"?`)) {
      await ipc.deleteFile(p); if (S.workspace) await renderTree(S.workspace);
    }
  });

  $('ctx-folder').addEventListener('click', async e => {
    const action = e.target.closest('.ctx-item')?.dataset.action;
    if (!action || !S.ctxPath) return;
    const p = S.ctxPath;
    if (action === 'new-file') {
      const name = await askName('nuevo');
      if (name) { const fn = name.endsWith('.tex') ? name : name + '.tex'; await ipc.writeFile(p + sep + fn, makeTemplate(fn.replace('.tex',''))); await renderTree(S.workspace); }
    }
    if (action === 'new-folder') { const n = await askName('carpeta'); if (n) { await ipc.createFolder(p, n); await renderTree(S.workspace); } }
    if (action === 'rename-folder') showRename(p);
    if (action === 'reveal-folder') ipc.showInExplorer(p);
    if (action === 'delete-folder' && confirm(`¿Eliminar carpeta "${p.split(/[/\\]/).pop()}"?`)) {
      await ipc.deleteFile(p); if (S.workspace) await renderTree(S.workspace);
    }
  });
}

function showCtx(e, path, isDir) {
  e.preventDefault(); e.stopPropagation();
  S.ctxPath = path;
  const id = isDir ? 'ctx-folder' : 'ctx-file';
  const other = isDir ? 'ctx-file' : 'ctx-folder';
  const m = $(id);
  m.style.left = e.clientX + 'px'; m.style.top = e.clientY + 'px';
  m.classList.add('visible'); $(other).classList.remove('visible');
}

function showColorPicker(filePath) {
  const pop = $('color-picker-popup');
  pop.style.left = '260px'; pop.style.top = '300px';
  pop.classList.remove('hidden');
  pop.onclick = async e => {
    const sw = e.target.closest('.swatch'); if (!sw) return;
    if (!S.settings.fileColors) S.settings.fileColors = {};
    const c = sw.dataset.color;
    if (c) S.settings.fileColors[filePath] = c; else delete S.settings.fileColors[filePath];
    await ipc.saveSettings(S.settings);
    if (S.workspace) await renderTree(S.workspace);
    pop.classList.add('hidden');
  };
}

function showRename(filePath) {
  const pop = $('rename-popup');
  pop.style.left = '260px'; pop.style.top = '260px';
  $('rename-input').value = filePath.split(/[/\\]/).pop();
  pop.classList.remove('hidden');
  $('rename-input').focus(); $('rename-input').select();
  $('rename-confirm').onclick = async () => {
    const n = $('rename-input').value.trim();
    if (n) { await ipc.renameFile(filePath, n); if (S.workspace) await renderTree(S.workspace); }
    pop.classList.add('hidden');
  };
  $('rename-cancel').onclick = () => pop.classList.add('hidden');
}

$('rename-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') $('rename-confirm').click();
  if (e.key === 'Escape') $('rename-cancel').click();
});

// ─── LIVE PREVIEW ─────────────────────────────────────────────────────────────
const PREVIEW_CSS = `
  .lp-page{width:680px;min-height:880px;background:#fff;color:#111;padding:52px 64px;font-family:'Times New Roman',serif;font-size:12pt;line-height:1.6;box-shadow:0 2px 16px rgba(0,0,0,.18);margin:0 auto;box-sizing:border-box;page-break-after:always}
  .lp-page h1{font-size:17pt;text-align:center;margin:0 0 4px;font-weight:bold}
  .lp-page .da{text-align:center;font-size:11pt;margin:4px 0}
  .lp-page .dd{text-align:center;font-size:10pt;color:#555;margin:4px 0 20px}
  .lp-page hr{border:none;border-top:1px solid #ccc;margin:16px 0}
  .lp-page h2{font-size:14pt;font-weight:bold;margin:20px 0 6px;border-bottom:1px solid #ddd;padding-bottom:2px}
  .lp-page h3{font-size:12pt;font-weight:bold;margin:14px 0 4px}
  .lp-page h4{font-size:11pt;font-weight:bold;font-style:italic;margin:10px 0 4px}
  .lp-page p{margin:6px 0;text-align:justify}
  .lp-page ul,.lp-page ol{margin:6px 0 6px 24px}
  .lp-page li{margin:3px 0}
  .lp-page .mb{display:block;text-align:center;margin:12px 0;font-style:italic;font-size:13pt;background:#f9f9f9;padding:8px;border-left:3px solid #ccc}
  .lp-page .mi{font-style:italic}
  .lp-page table{border-collapse:collapse;margin:12px auto}
  .lp-page td,.lp-page th{border:1px solid #aaa;padding:4px 10px;font-size:11pt}
  .lp-page th{background:#eee;font-weight:bold}
  .lp-page .df{flex:1;border-bottom:1px dotted #aaa;margin:0 4px}
  .lp-page code{font-family:'Courier New',monospace;background:#f4f4f4;padding:1px 4px;font-size:10pt}
  .lp-page pre{font-family:'Courier New',monospace;background:#f4f4f4;padding:10px;font-size:10pt;margin:8px 0}
  .lp-page .ab{margin:12px 32px;font-size:10.5pt}`;

function triggerPreview() {
  clearTimeout(S.previewTimer);
  S.previewTimer = setTimeout(renderPreview, 300);
}

function renderPreview() {
  const tab = getTab();
  const src = (tab ? tab.content : $('editor').value) || '';
  if (!src.trim()) return;

  const bodyM = src.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  const body = bodyM ? bodyM[1] : src;
  const meta = {
    title:  (src.match(/\\title\{([^}]*)\}/)  || [])[1] || '',
    author: (src.match(/\\author\{([^}]*)\}/) || [])[1] || '',
    date:   (src.match(/\\date\{([^}]*)\}/)   || [])[1] || '',
  };

  const html = buildHtml(body, meta);
  // Split into pages at \newpage markers
  const pages = html.split('<hr>').filter(p => p.trim());
  const rendered = pages.length > 0 ? pages : [html];
  $('preview-content').innerHTML = `<style>${PREVIEW_CSS}</style>` +
    rendered.map((p, i) => `<div class="lp-page">${p}</div>`).join('');
  if (window.MathJax?.typesetPromise) window.MathJax.typesetPromise([$('preview-content')]).catch(() => {});
}

function buildHtml(src, { title, author, date }) {
  let out = '';
  if (/\\maketitle/.test(src) && (title || author)) {
    if (title)  out += `<h1>${inline(title)}</h1>`;
    if (author) out += `<div class="da">${inline(author)}</div>`;
    if (date)   out += `<div class="dd">${date === '\\today' ? new Date().toLocaleDateString('es-ES', { day:'numeric', month:'long', year:'numeric' }) : esc(date)}</div>`;
    out += '<hr>';
  }
  src = src
    .replace(/\\maketitle/g, '')
    .replace(/\\tableofcontents/g, '<p><em>[Tabla de contenidos]</em></p>')
    .replace(/\\newpage|\\clearpage/g, '<hr>')
    .replace(/\\noindent\s*/g, '')
    .replace(/\\medskip|\\bigskip|\\smallskip/g, '<br>')
    .replace(/\\hline|\\centering/g, '')
    .replace(/\\label\{[^}]*\}/g, '')
    .replace(/\\ref\{[^}]*\}/g, '<em>[ref]</em>')
    .replace(/\\cite\{[^}]*\}/g, '<sup>[cit]</sup>')
    .replace(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/g, (_, c) => `<div class="ab"><strong>Resumen</strong>${c}</div>`)
    .replace(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g, (_, c) => `<ol>${items(c)}</ol>`)
    .replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g,    (_, c) => `<ul>${items(c)}</ul>`)
    .replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, (_, m) => `<span class="mb">\\[${m.trim()}\\]</span>`)
    .replace(/\\begin\{align\*?\}([\s\S]*?)\\end\{align\*?\}/g,       (_, m) => `<span class="mb">\\[\\begin{aligned}${m.trim()}\\end{aligned}\\]</span>`)
    .replace(/\\begin\{tabular\}\{[^}]*\}([\s\S]*?)\\end\{tabular\}/g, (_, c) => {
      const rows = c.trim().split('\\\\').filter(r => r.trim() && !/^\\hline/.test(r.trim()));
      return `<table>${rows.map(r => `<tr>${r.split('&').map(cell => `<td>${inline(cell.trim())}</td>`).join('')}</tr>`).join('')}</table>`;
    })
    .replace(/\\begin\{verbatim\}([\s\S]*?)\\end\{verbatim\}/g, (_, c) => `<pre>${esc(c)}</pre>`)
    .replace(/\\begin\{figure\*?\}[\s\S]*?\\end\{figure\*?\}/g, '<p><em>[Figura]</em></p>')
    .replace(/\\section\*?\{([^}]*)\}/g,       (_, t) => `\n<h2>${inline(t)}</h2>\n`)
    .replace(/\\subsection\*?\{([^}]*)\}/g,    (_, t) => `\n<h3>${inline(t)}</h3>\n`)
    .replace(/\\subsubsection\*?\{([^}]*)\}/g, (_, t) => `\n<h4>${inline(t)}</h4>\n`)
    .replace(/\n{2,}/g, '\n¶\n');

  src = inline(src);
  for (const part of src.split('¶')) {
    const t = part.trim(); if (!t) continue;
    out += /^<(h[1-6]|ul|ol|table|div|hr|pre)/.test(t) ? t + '\n' : `<p>${t}</p>\n`;
  }
  return out;
}

function items(inner) {
  return inner.split(/\\item/).slice(1).map(i => `<li>${inline(i.replace(/\\dotfill/g, '<span class="df"></span>').trim())}</li>`).join('');
}

function inline(s) {
  if (!s) return '';
  return s
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, m) => `<span class="mb">\\[${m}\\]</span>`)
    .replace(/\$([^$\n]+?)\$/g, (_, m) => `<span class="mi">\\(${m}\\)</span>`)
    .replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\emph\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\underline\{([^}]*)\}/g, '<u>$1</u>')
    .replace(/\\texttt\{([^}]*)\}/g, '<code>$1</code>')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\dotfill/g, '<span class="df"></span>')
    .replace(/\\&/g,'&amp;').replace(/\\%/g,'%').replace(/\\\$/g,'$')
    .replace(/\\#/g,'#').replace(/\\_/g,'_').replace(/\\{/g,'{').replace(/\\}/g,'}')
    .replace(/~~/g,'&nbsp;&nbsp;').replace(/~/g,'&nbsp;')
    .replace(/``/g,'\u201c').replace(/''/g,'\u201d').replace(/`/g,'\u2018')
    .replace(/\\ldots|\\dots/g,'\u2026')
    .replace(/\\[a-zA-Z]+(\[[^\]]*\])?\{([^}]*)\}/g, '$2')
    .replace(/\\[a-zA-Z]+[*]?\s*/g, '');
}

function esc(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

// ─── START ────────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', init);

// ─── KEYBOARD SHORTCUTS ───────────────────────────────────────────────────────
function wireKeyboard() {
  document.addEventListener('keydown', e => {
    const ctrl = e.ctrlKey || e.metaKey;

    // Ctrl+W — cerrar pestaña activa
    if (ctrl && e.key === 'w') {
      e.preventDefault();
      if (S.activeTab) closeTab(S.activeTab);
      return;
    }

    // Ctrl+Tab — siguiente pestaña
    if (ctrl && e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const idx = S.tabs.findIndex(t => t.id === S.activeTab);
      const next = S.tabs[(idx + 1) % S.tabs.length];
      if (next) activateTab(next.id);
      return;
    }

    // Ctrl+Shift+Tab — pestaña anterior
    if (ctrl && e.shiftKey && e.key === 'Tab') {
      e.preventDefault();
      const idx = S.tabs.findIndex(t => t.id === S.activeTab);
      const prev = S.tabs[(idx - 1 + S.tabs.length) % S.tabs.length];
      if (prev) activateTab(prev.id);
      return;
    }

    // F5 — compilar
    if (e.key === 'F5') { e.preventDefault(); compileActive(); return; }

    // Ctrl+N — nuevo archivo
    if (ctrl && e.key === 'n') { e.preventDefault(); newFile(); return; }

    // Ctrl+1/2/3 — layouts
    if (ctrl && e.key === '1') { e.preventDefault(); setLayout('editor'); return; }
    if (ctrl && e.key === '2') { e.preventDefault(); setLayout('split'); return; }
    if (ctrl && e.key === '3') { e.preventDefault(); setLayout('preview'); return; }
  });
}

// ─── THEME PICKER ─────────────────────────────────────────────────────────────
function wireThemePicker() {
  const btn = $('btn-theme');
  const picker = $('theme-picker');
  if (!btn || !picker) return;

  btn.onclick = e => {
    e.stopPropagation();
    picker.style.display = picker.style.display === 'none' ? 'block' : 'none';
  };

  document.addEventListener('click', e => {
    if (!picker.contains(e.target) && e.target !== btn) picker.style.display = 'none';
  });

  // Preset swatches
  document.querySelectorAll('.th-sw').forEach(sw => {
    sw.onclick = () => applyThemeColor(sw.dataset.color);
  });

  // Custom color picker
  const customInput = $('custom-color');
  const applyBtn = $('apply-custom-color');
  if (applyBtn) applyBtn.onclick = () => applyThemeColor(customInput.value);
  if (customInput) customInput.oninput = () => applyThemeColor(customInput.value);
}

function applyThemeColor(color) {
  // Derive a dimmer version for borders/secondary elements
  document.documentElement.style.setProperty('--mg', color);
  // Approximate dim = same color at 70% brightness via filter trick
  const dim = hexDim(color, 0.7);
  const dimmer = hexDim(color, 0.5);
  document.documentElement.style.setProperty('--mg2', dim);
  document.documentElement.style.setProperty('--mg3', hexDim(color, 0.85));

  // Update statusbar color
  const sb = $('statusbar');
  if (sb) sb.style.background = color;

  // Save to settings
  S.settings.accentColor = color;
  ipc.saveSettings(S.settings);

  // Mark active swatch
  document.querySelectorAll('.th-sw').forEach(sw => sw.classList.toggle('active', sw.dataset.color === color));
  toast('✓ Color aplicado');
}

function hexDim(hex, factor) {
  let r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
  r = Math.round(r * factor); g = Math.round(g * factor); b = Math.round(b * factor);
  return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
}
