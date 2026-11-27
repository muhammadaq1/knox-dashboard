/* Knox — Mobile Technician Dashboard (standalone live service)
   Frontend + backend in one Node service.
   Backend does live background checks: GSM forums, Facebook community (public),
   YouTube (transcript summary ONLY when a transcript is actually fetched),
   plus a per-combo solution cache and a daily-refreshed bench feed. */
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

let CATALOG = [];
try { CATALOG = require('./catalog.json'); } catch (e) { try { CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8')); } catch (e2) { CATALOG = []; } }
const DATA_DIR = process.env.VERCEL ? '/tmp' : __dirname;

const TOOLS = [
  { name: 'UnlockTool', color: '#0b3d91', sub: 'UnlockTool.net', q: 'UnlockTool' },
  { name: 'Pandora', color: '#111111', sub: 'Z3X Pandora', q: 'Pandora Tool Z3X' },
  { name: 'Chimera Pro', color: '#e8590c', sub: 'ChimeraTool Pro', q: 'ChimeraTool' },
  { name: 'F64 Ultra', color: '#212529', sub: 'Flash64 Box', q: 'F64 Ultra Flash64' },
];
const JOBS_TYPES = ['FRP', 'MDM', 'KG', 'Bootloader', 'Firmware', 'Network Unlock', 'Dead/Brick'];

/* ---------- tiny fetch helper ---------- */
async function fetchText(url, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } });
    if (!r.ok) return null;
    return await r.text();
  } catch (e) { return null; } finally { clearTimeout(t); }
}
function decodeXml(s = '') {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
/* Bing RSS search — no API key needed */
async function searchWeb(query, count = 6) {
  const url = 'https://www.bing.com/search?format=rss&count=' + count + '&q=' + encodeURIComponent(query);
  const xml = await fetchText(url);
  if (!xml) return [];
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g; let m;
  while ((m = re.exec(xml)) && items.length < count) {
    const block = m[1];
    const pick = (tag) => { const mm = block.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>')); return mm ? decodeXml(mm[1]) : ''; };
    const title = pick('title'), link = pick('link'), desc = pick('description'), pub = pick('pubDate');
    if (title && link) items.push({ title, link, snippet: desc, date: pub || '' });
  }
  return items;
}

/* ---------- YouTube search (scrapes the public results page, no API key) ---------- */
async function searchYouTube(query, count = 5) {
  const html = await fetchText('https://www.youtube.com/results?search_query=' + encodeURIComponent(query), 15000);
  if (!html) return [];
  const out = []; const seen = new Set();
  const re = /"videoRenderer":\{"videoId":"([\w-]{6,})"[\s\S]*?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g; let m;
  while ((m = re.exec(html)) && out.length < count) {
    const id = m[1]; if (seen.has(id)) continue; seen.add(id);
    let title = m[2]; try { title = JSON.parse('"' + title + '"'); } catch (e) {}
    out.push({ title, link: 'https://www.youtube.com/watch?v=' + id, snippet: '', date: '' });
  }
  return out;
}

/* ---------- YouTube transcript ---------- */
function videoIdFromUrl(u) { const m = String(u || '').match(/[?&]v=([\w-]{6,})/) || String(u || '').match(/youtu\.be\/([\w-]{6,})/); return m ? m[1] : null; }
function parseVtt(vtt) {
  const lines = [];
  for (let line of String(vtt || '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('WEBVTT') || line.startsWith('NOTE') || line.includes('-->') || /^\d+$/.test(line)) continue;
    line = line.replace(/<[^>]+>/g, '').trim();
    if (line && lines[lines.length - 1] !== line) lines.push(line);
  }
  return lines.join(' ');
}
async function fetchTranscriptViaInvidious(videoId) {
  const instances = ['https://inv.nadeko.net', 'https://invidious.protokolla.fi'];
  for (const base of instances) {
    try {
      const r = await fetch(base + '/api/v1/captions/' + videoId, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null);
      if (!j || !j.captions || !j.captions.length) continue;
      const track = j.captions.find(c => (c.languageCode || '').startsWith('en')) || j.captions[0];
      if (!track || !track.url) continue;
      const vtt = await fetchText(base + track.url, 12000);
      const text = parseVtt(vtt).replace(/\s+/g, ' ').trim();
      if (text.length > 80) return text;
    } catch (e) { /* try next instance */ }
  }
  return null;
}
async function fetchTranscript(videoId) {
  const direct = await fetchTranscriptDirect(videoId).catch(() => null);
  if (direct) return direct;
  if (process.env.VERCEL) return null; // serverless time budget: skip the slow mirror fallback
  return fetchTranscriptViaInvidious(videoId).catch(() => null);
}
async function fetchTranscriptDirect(videoId) {
  const html = await fetchText('https://www.youtube.com/watch?v=' + videoId, 9000);
  if (!html) return null;
  const m = html.match(/"captionTracks":(\[[\s\S]*?\])\s*,\s*"(?:translationLanguages|audioTracks)"/) || html.match(/"captionTracks":(\[[\s\S]*?\])/);
  if (!m) return null;
  let tracks; try { tracks = JSON.parse(m[1]); } catch (e) { return null; }
  if (!tracks || !tracks.length) return null;
  const track = tracks.find(t => (t.languageCode || '').startsWith('en')) || tracks[0];
  if (!track || !track.baseUrl) return null;
  const xml = await fetchText(track.baseUrl.replace(/\\u0026/g, '&'), 12000);
  if (!xml) return null;
  const lines = [];
  const re = /<text[^>]*>([\s\S]*?)<\/text>/g; let mm;
  while ((mm = re.exec(xml))) { const t = decodeXml(mm[1]); if (t) lines.push(t); }
  const text = lines.join(' ').replace(/\s+/g, ' ').trim();
  return text.length > 80 ? text : null;
}
function summariseTranscript(text) {
  /* Extractive only: pick the sentences from the transcript that sound like steps. Never invent. */
  const clean = text.replace(/\[(music|applause|laughter)[^\]]*\]/gi, ' ');
  const sentences = clean.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 25 && s.length < 300);
  const stepWords = /(first|then|next|now|click|open|select|connect|press|hold|go to|download|install|flash|enter|type|choose|enable|disable|restart|reboot|wait|remove|insert)/i;
  const picked = [];
  for (const s of sentences) { if (stepWords.test(s) && !picked.includes(s)) picked.push(s); if (picked.length >= 6) break; }
  return picked.length ? picked : sentences.slice(0, 4);
}

/* ---------- solution cache (file-backed) ---------- */
const CACHE_FILE = path.join(DATA_DIR, 'cache.json');
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) { cache = {}; }
function saveCache() { try { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache)); } catch (e) {} }
const CACHE_TTL = 6 * 60 * 60 * 1000;

/* ---------- bench jobs (file-backed) ---------- */
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
let jobs = [];
try { jobs = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')); } catch (e) { jobs = []; }
function saveJobs() { try { fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs)); } catch (e) {} }

/* ---------- API: catalog ---------- */
app.get('/api/catalog', (req, res) => {
  const q = String(req.query.q || '').toLowerCase().trim();
  const brand = req.query.brand ? String(req.query.brand) : null;
  let list = CATALOG;
  if (brand) list = list.filter(d => d.brand === brand);
  if (q) {
    const scored = list.map(d => {
      const code = d.modelCode.toLowerCase(), name = (d.brand + ' ' + d.name).toLowerCase();
      let s = -1;
      const bareName = name.replace(d.brand.toLowerCase(), '').trim();
      const nameTokens = name.split(/[^a-z0-9]+/).filter(Boolean);
      if (bareName === q) s = 97;
      else if (nameTokens.includes(q)) s = 96 - (nameTokens.length - 1 - nameTokens.indexOf(q)) * 2;
      else if (code === q) s = 100; else if (code.startsWith(q)) s = 90; else if (code.includes(q)) s = 70;
      else if (name.startsWith(q)) s = 60; else if (name.includes(q)) s = 50;
      else if (q.length >= 2 && code.replace(/[^a-z0-9]/g, '').includes(q.replace(/[^a-z0-9]/g, ''))) s = 40;
      return { d, s };
    }).filter(x => x.s >= 0).sort((a, b) => b.s - a.s || a.d.modelCode.localeCompare(b.d.modelCode));
    list = scored.map(x => x.d);
  }
  const brandCounts = {};
  for (const d of CATALOG) brandCounts[d.brand] = (brandCounts[d.brand] || 0) + 1;
  res.json({ total: CATALOG.length, brandCounts, devices: list.slice(0, 30) });
});
app.get('/api/device/:code', (req, res) => {
  const d = CATALOG.find(x => x.modelCode.toLowerCase() === String(req.params.code).toLowerCase());
  if (!d) return res.status(404).json({ error: 'not found' });
  res.json(d);
});

/* ---------- API: live check ---------- */
async function runCheck(body) {
  const brand = String(body.brand || ''), name = String(body.deviceName || ''), code = String(body.modelCode || '');
  const job = String(body.job || 'FRP'), patch = String(body.patch || ''), bitRaw = String(body.bit || '');
  const bit = brand === 'Samsung' ? bitRaw : ''; // Samsung-only bit rule, enforced server-side too
  const deviceLabel = (brand + ' ' + name + ' ' + code).trim();
  const combo = [deviceLabel, job, patch && ('patch ' + patch), bit && ('bit ' + bit)].filter(Boolean).join(' ');

  const toolChecks = await Promise.all(TOOLS.map(async (tool) => {
    const results = await searchWeb('"' + tool.q + '" ' + code + ' ' + job, 4).catch(() => []);
    const fallback = results.length ? results : await searchWeb(tool.q + ' ' + deviceLabel + ' ' + job + ' support update', 4).catch(() => []);
    const hay = (r) => (r.title + ' ' + r.snippet).toLowerCase();
    const exact = fallback.find(r => hay(r).includes(code.toLowerCase()) || hay(r).includes(name.toLowerCase()));
    const jobHit = fallback.find(r => hay(r).includes(job.toLowerCase().split('/')[0]));
    let verdict = 'No mention yet', evidence = fallback[0] || null;
    if (exact) { verdict = 'Supports it — check evidence'; evidence = exact; }
    else if (jobHit) { verdict = 'Likely — check in tool'; evidence = jobHit; }
    return { tool: tool.name, sub: tool.sub, color: tool.color, verdict, evidence, searchUrl: 'https://www.google.com/search?q=' + encodeURIComponent(tool.q + ' ' + combo) };
  }));
  toolChecks.sort((a, b) => (a.verdict.startsWith('Supports') ? 0 : a.verdict.startsWith('Likely') ? 1 : 2) - (b.verdict.startsWith('Supports') ? 0 : b.verdict.startsWith('Likely') ? 1 : 2));

  const [gsm, mart, fb, yt] = await Promise.all([
    searchWeb('site:gsmhosting.com ' + combo, 5).catch(() => []),
    searchWeb('site:martview-forum.com ' + combo, 5).catch(() => []),
    searchWeb('site:facebook.com ' + combo, 5).catch(() => []),
    searchYouTube(combo, 5).catch(() => []),
  ]);
  let gsmAll = [...gsm, ...mart].filter(r => /gsmhosting|martview/i.test(r.link));
  if (!gsmAll.length) { const g2 = await searchWeb(combo + ' GSM forum solution', 5).catch(() => []); gsmAll = g2; }

  const youtube = await Promise.all(yt.slice(0, 4).map(async (v) => {
    const id = videoIdFromUrl(v.link);
    const entry = { title: v.title, link: v.link, channel: '', date: v.date || '', transcriptStatus: 'unavailable', steps: [] };
    if (id) {
      const transcript = await fetchTranscript(id).catch(() => null);
      if (transcript) { entry.transcriptStatus = 'found'; entry.steps = summariseTranscript(transcript); }
    }
    return entry;
  }));

  return { combo, deviceLabel, job, patch, bit, checkedAt: new Date().toISOString(), tools: toolChecks, sources: { gsm: gsmAll.slice(0, 6), facebook: fb.slice(0, 5), youtube } };
}
app.post('/api/check', async (req, res) => {
  try {
    const key = JSON.stringify(req.body || {});
    const hit = cache[key];
    if (hit && !req.body.force && (Date.now() - hit.at < CACHE_TTL)) return res.json({ ...hit.data, cached: true });
    const data = await runCheck(req.body || {});
    cache[key] = { at: Date.now(), data }; saveCache();
    res.json({ ...data, cached: false });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

/* ---------- API: feed (refreshed on start + every 24h) ---------- */
let feed = { updatedAt: null, items: [] };
async function refreshFeed() {
  const lanes = [
    ...TOOLS.map(t => ({ label: t.name + ' updates', q: t.q + ' latest update new models support' })),
    { label: 'YouTube solutions', q: 'site:youtube.com FRP bypass new security patch solution' },
    { label: 'GSM forums', q: 'site:gsmhosting.com FRP solution latest' },
  ];
  const items = [];
  for (const lane of lanes) {
    const rs = await searchWeb(lane.q, 4).catch(() => []);
    for (const r of rs) items.push({ lane: lane.label, ...r });
  }
  if (items.length) feed = { updatedAt: new Date().toISOString(), items: items.slice(0, 24) };
}
app.get('/api/feed', (req, res) => res.json(feed));
refreshFeed();
setInterval(refreshFeed, 24 * 60 * 60 * 1000);

/* ---------- API: bench jobs ---------- */
app.get('/api/jobs', (req, res) => res.json(jobs));
app.post('/api/jobs', (req, res) => {
  const j = { id: Date.now().toString(36), status: 'intake', createdAt: new Date().toISOString(), ...(req.body || {}) };
  if (j.brand !== 'Samsung') delete j.bit;
  jobs.unshift(j); saveJobs(); res.json(j);
});
app.patch('/api/jobs/:id', (req, res) => {
  const j = jobs.find(x => x.id === req.params.id); if (!j) return res.status(404).json({ error: 'not found' });
  if (req.body.status) j.status = req.body.status; saveJobs(); res.json(j);
});
app.delete('/api/jobs/:id', (req, res) => { jobs = jobs.filter(x => x.id !== req.params.id); saveJobs(); res.json({ ok: true }); });

app.get('/health', (req, res) => res.json({ ok: true, catalog: CATALOG.length, time: new Date().toISOString() }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

module.exports = app;
