'use strict';

const state = {
  notes: [],
  activeId: null,
  filter: '',
  fullscreen: false,
  saveTimer: null,
};

const el = {
  list: document.getElementById('note-list'),
  search: document.getElementById('search'),
  title: document.getElementById('note-title'),
  body: document.getElementById('note-body'),
  preview: document.getElementById('note-preview'),
  panes: document.getElementById('editor-panes'),
  modeEdit: document.getElementById('mode-edit'),
  modeSplit: document.getElementById('mode-split'),
  modePreview: document.getElementById('mode-preview'),
  save: document.getElementById('status-save'),
  stats: document.getElementById('status-stats'),
  runtime: document.getElementById('status-runtime'),
  btnNew: document.getElementById('btn-new'),
  btnDelete: document.getElementById('btn-delete'),
  btnMin: document.getElementById('btn-min'),
  btnMax: document.getElementById('btn-max'),
  btnFull: document.getElementById('btn-full'),
  btnClose: document.getElementById('btn-close'),
  dragRegion: document.getElementById('drag-region'),
};

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderMarkdown(source) {
  const lines = String(source || '').split(/\r?\n/);
  const out = [];
  let inCode = false;
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      closeList();
      if (!inCode) {
        out.push('<pre><code>');
        inCode = true;
      } else {
        out.push('</code></pre>');
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      out.push(`${escapeHtml(line)}\n`);
      continue;
    }
    if (/^###\s+/.test(line)) {
      closeList();
      out.push(`<h3>${formatInline(line.slice(4))}</h3>`);
    } else if (/^##\s+/.test(line)) {
      closeList();
      out.push(`<h2>${formatInline(line.slice(3))}</h2>`);
    } else if (/^#\s+/.test(line)) {
      closeList();
      out.push(`<h1>${formatInline(line.slice(2))}</h1>`);
    } else if (/^>\s+/.test(line)) {
      closeList();
      out.push(`<blockquote>${formatInline(line.slice(2))}</blockquote>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${formatInline(line.slice(2))}</li>`);
    } else if (!line.trim()) {
      closeList();
    } else {
      closeList();
      out.push(`<p>${formatInline(line)}</p>`);
    }
  }
  closeList();
  if (inCode) out.push('</code></pre>');
  return out.join('');
}

function renderPreview() {
  el.preview.innerHTML = renderMarkdown(el.body.value);
}

function setMode(mode) {
  el.panes.className = `editor-panes ${mode}`;
  el.modeEdit.classList.toggle('active', mode === 'edit');
  el.modeSplit.classList.toggle('active', mode === 'split');
  el.modePreview.classList.toggle('active', mode === 'preview');
}

function updateStats() {
  const words = el.body.value.trim() ? el.body.value.trim().split(/\s+/).length : 0;
  el.stats.textContent = `${words} words · ${el.body.value.length} chars`;
}

function updateNativeTitle(title) {
  const full = title ? `${title} — Caliris Notes` : 'Caliris Notes';
  document.title = full;
  if (window.caliris?.window?.setTitle) {
    window.caliris.window.setTitle(full).catch(() => {});
  }
}

function renderList() {
  const q = state.filter.trim().toLowerCase();
  const visible = q
    ? state.notes.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
    : state.notes;

  el.list.innerHTML = '';
  for (const note of visible) {
    const item = document.createElement('li');
    item.className = `note-item${note.id === state.activeId ? ' active' : ''}`;
    const title = document.createElement('div');
    title.className = 'note-item-title';
    title.textContent = note.title || 'Untitled Note';
    const meta = document.createElement('div');
    meta.className = 'note-item-meta';
    meta.textContent = new Date(note.updatedAt).toLocaleString();
    item.append(title, meta);
    item.onclick = () => selectNote(note.id);
    el.list.appendChild(item);
  }
}

function selectNote(id) {
  state.activeId = id;
  const note = state.notes.find((n) => n.id === id);
  el.title.value = note ? note.title : '';
  el.body.value = note ? note.body : '';
  el.title.disabled = !note;
  el.body.disabled = !note;
  el.btnDelete.disabled = !note;
  updateStats();
  renderPreview();
  updateNativeTitle(note ? note.title : '');
  renderList();
}

async function loadNotes() {
  const data = await fetch('/api/notes').then((r) => r.json());
  state.notes = data.notes || [];
  if (!state.activeId || !state.notes.some((n) => n.id === state.activeId)) {
    state.activeId = state.notes[0]?.id || null;
  }
  selectNote(state.activeId);
  el.save.textContent = `Saved in ${data.storage}`;
}

async function createNote() {
  const created = await fetch('/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Untitled Note', body: '' }),
  }).then((r) => r.json());
  state.notes.unshift(created);
  selectNote(created.id);
  el.title.focus();
  el.title.select();
}

async function saveCurrent() {
  if (!state.activeId) return;
  el.save.textContent = 'Saving...';
  const updated = await fetch(`/api/notes/${encodeURIComponent(state.activeId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: el.title.value, body: el.body.value }),
  }).then((r) => r.json());
  const index = state.notes.findIndex((n) => n.id === updated.id);
  if (index >= 0) state.notes[index] = updated;
  el.save.textContent = 'Saved';
  updateNativeTitle(updated.title);
  renderList();
}

function scheduleSave() {
  updateStats();
  renderPreview();
  clearTimeout(state.saveTimer);
  el.save.textContent = 'Editing...';
  state.saveTimer = setTimeout(() => {
    saveCurrent().catch(() => { el.save.textContent = 'Save failed'; });
  }, 300);
}

async function deleteCurrent() {
  if (!state.activeId) return;
  const id = state.activeId;
  await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  state.notes = state.notes.filter((n) => n.id !== id);
  selectNote(state.notes[0]?.id || null);
  el.save.textContent = 'Deleted';
}

function wireDesktopBridge() {
  if (!window.caliris) return;
  window.caliris.app.info().then((info) => {
    el.runtime.textContent = `${info.name} v${info.version} · ${info.platform}/${info.arch}`;
  }).catch(() => {});

  el.btnMin.onclick = () => window.caliris.window.minimize();
  el.btnMax.onclick = () => window.caliris.window.toggleMaximize();
  el.btnFull.onclick = () => {
    state.fullscreen = !state.fullscreen;
    window.caliris.window.setFullscreen(state.fullscreen);
  };
  el.btnClose.onclick = () => window.caliris.window.close();
  el.dragRegion.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) return;
    window.caliris.window.startDragging();
  });
}

el.search.oninput = () => {
  state.filter = el.search.value;
  renderList();
};
el.title.oninput = scheduleSave;
el.body.oninput = scheduleSave;
el.btnNew.onclick = () => createNote();
el.btnDelete.onclick = () => deleteCurrent();

el.modeEdit.onclick = () => setMode('edit');
el.modeSplit.onclick = () => setMode('split');
el.modePreview.onclick = () => setMode('preview');

wireDesktopBridge();
loadNotes().catch(() => { el.save.textContent = 'Could not load notes'; });
