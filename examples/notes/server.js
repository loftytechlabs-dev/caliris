'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const express = require('express');

const app = express();
const notesDir = process.env.CALIRIS_NOTES_DIR || path.join(os.homedir(), '.caliris-notes');
const publicDir = path.join(process.cwd(), 'public');

app.use(express.json({ limit: '1mb' }));
app.use(express.static(publicDir));

function noteFile(id) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) return null;
  return path.join(notesDir, `${id}.json`);
}

async function ensureNotesDir() {
  await fs.mkdir(notesDir, { recursive: true });
  const entries = await fs.readdir(notesDir);
  if (entries.some((name) => name.endsWith('.json'))) return;
  const welcome = {
    id: 'welcome',
    title: 'Welcome to Caliris Notes',
    body: 'This desktop app is packaged with Caliris (Chromium + Express).\n\n- Notes are saved locally in ~/.caliris-notes\n- Window controls use window.caliris\n- Backend runs via Electron\'s embedded Node runtime',
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(path.join(notesDir, 'welcome.json'), JSON.stringify(welcome, null, 2));
}

async function readAllNotes() {
  await ensureNotesDir();
  const entries = await fs.readdir(notesDir);
  const notes = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    try {
      const raw = await fs.readFile(path.join(notesDir, entry), 'utf8');
      notes.push(JSON.parse(raw));
    } catch {}
  }
  return notes.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, notesDir });
});

app.get('/api/notes', async (_req, res) => {
  const notes = await readAllNotes();
  res.json({ notes, storage: notesDir });
});

app.post('/api/notes', async (req, res) => {
  await ensureNotesDir();
  const id = crypto.randomUUID();
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : 'Untitled Note';
  const body = typeof req.body?.body === 'string' ? req.body.body : '';
  const note = { id, title, body, updatedAt: new Date().toISOString() };
  await fs.writeFile(noteFile(id), JSON.stringify(note, null, 2));
  res.status(201).json(note);
});

app.put('/api/notes/:id', async (req, res) => {
  await ensureNotesDir();
  const file = noteFile(req.params.id);
  if (!file) return res.status(400).json({ error: 'Invalid note ID' });
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : 'Untitled Note';
  const body = typeof req.body?.body === 'string' ? req.body.body : '';
  const note = { id: req.params.id, title, body, updatedAt: new Date().toISOString() };
  await fs.writeFile(file, JSON.stringify(note, null, 2));
  res.json(note);
});

app.delete('/api/notes/:id', async (req, res) => {
  const file = noteFile(req.params.id);
  if (!file) return res.status(400).json({ error: 'Invalid note ID' });
  await fs.rm(file, { force: true });
  res.json({ deleted: true, id: req.params.id });
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
app.listen(port, host, () => console.log(`Caliris Notes listening at http://${host}:${port}`));
