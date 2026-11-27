const P = window.TTEParser;
const $ = (id) => document.getElementById(id);

const DEFAULTS = { delay: 300, timestamps: true, merge: true, gaps: false, gapMin: 3, saveAs: false };
let opts = { ...DEFAULTS };
let tab = null;
let entries = null;
let loadedScanId = null;
let pollTimer = null;

async function send(msg) {
  try { return await browser.tabs.sendMessage(tab.id, msg); }
  catch (e) { return { __err: String(e.message || e) }; }
}

function toast(text, ms = 2200) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

function saveOpts() { browser.storage.local.set({ opts }); }

// ---------- state rendering ----------
async function refresh() {
  const st = await send({ type: 'status' });
  render(st);
  clearTimeout(pollTimer);
  if (st && st.status === 'scanning') pollTimer = setTimeout(refresh, 300);
}

function render(st) {
  const found = st && !st.__err;
  $('view-notfound').hidden = found;
  $('view-main').hidden = !found;
  if (!found) {
    const isTeams = /teams\.(microsoft|live|cloud)|sharepoint|stream/.test(tab.url || '');
    $('nf-msg').textContent = !isTeams
      ? 'Esta pestaña no parece ser Microsoft Teams.'
      : st && /Receiving end/i.test(st.__err)
        ? 'La extensión aún no está cargada en esta página. Recarga la pestaña de Teams (F5) y vuelve a intentar.'
        : 'No encuentro el panel de transcripción en esta pestaña.';
    return;
  }

  const scanning = st.status === 'scanning';
  $('btn-scan').hidden = scanning;
  $('btn-cancel').hidden = !scanning;
  $('sel-speed').disabled = scanning;
  $('btn-scan').textContent = st.status === 'idle' ? 'Extraer transcripción' : 'Volver a extraer';
  $('progress-wrap').hidden = st.status === 'idle';
  $('progress-bar').style.width = (st.progress * 100).toFixed(1) + '%';
  $('progress-text').textContent =
    `${Math.round(st.progress * 100)}% · ${st.count} intervenciones${st.lastTime ? ' · va en ' + st.lastTime : ''}`;

  const statusEl = $('status');
  statusEl.className = 'status';
  statusEl.textContent = {
    idle: st.picked ? 'Panel seleccionado manualmente ✓' : 'Transcripción detectada ✓',
    scanning: 'Extrayendo… (puedes cerrar este popup)',
    done: `Extracción completa ✓`,
    cancelled: 'Cancelado — resultado parcial',
    error: `Error: ${st.error}`,
  }[st.status];
  if (st.status === 'error') statusEl.classList.add('warn');
  if (st.warnings) {
    statusEl.textContent += ` · ${st.warnings} posible(s) salto(s) de scroll; prueba velocidad "Seguro"`;
    statusEl.classList.add('warn');
  }
  if (st.empty) {
    statusEl.textContent += ` · ${st.empty} intervención(es) sin texto (no alcanzó a cargar); prueba "Seguro"`;
    statusEl.classList.add('warn');
  }
  if (['done', 'cancelled'].includes(st.status) && !st.warnings && !st.empty) statusEl.textContent += ' · sin huecos detectados';

  const hasResult = ['done', 'cancelled', 'error'].includes(st.status);
  if (hasResult && loadedScanId !== st.scanId) loadResult();
  if (!hasResult) $('export').hidden = true;
}

async function loadResult() {
  const res = await send({ type: 'result' });
  if (!res || res.__err || !res.entries) return;
  entries = res.entries;
  loadedScanId = res.scanId;
  $('export').hidden = false;
  buildSpeakers();
  buildGaps();
  update();
}

// ---------- filters ----------
function buildSpeakers() {
  const counts = new Map();
  for (const e of entries) counts.set(e.speaker, (counts.get(e.speaker) || 0) + 1);
  const box = $('speakers');
  box.textContent = '';
  for (const [name, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    const label = document.createElement('label');
    label.className = 'check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.value = name;
    cb.addEventListener('change', update);
    const txt = document.createElement('span');
    txt.textContent = name;
    const cnt = document.createElement('span');
    cnt.className = 'n';
    cnt.textContent = n;
    label.append(cb, txt, cnt);
    box.append(label);
  }
}

function buildGaps() {
  const box = $('gaps');
  box.textContent = '';
  const gaps = [];
  let prev = null;
  for (const e of entries) {
    if (e.sec == null) continue;
    if (prev && e.sec - prev.sec >= opts.gapMin * 60) gaps.push({ a: prev, b: e });
    prev = e;
  }
  if (!gaps.length) return;
  const title = document.createElement('div');
  title.className = 'muted small';
  title.textContent = `Huecos de ≥ ${opts.gapMin} min sin hablar:`;
  box.append(title);
  for (const g of gaps.slice(0, 10)) {
    const row = document.createElement('div');
    row.className = 'gap';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = `⏸ ${g.a.time} → ${g.b.time} (${P.fmtDur(g.b.sec - g.a.sec)})`;
    const before = document.createElement('button');
    before.className = 'ghost tiny';
    before.textContent = 'hasta aquí';
    before.title = `Hasta = ${g.a.time}`;
    before.onclick = () => { $('in-to').value = g.a.time; update(); };
    const after = document.createElement('button');
    after.className = 'ghost tiny';
    after.textContent = 'desde aquí';
    after.title = `Desde = ${g.b.time}`;
    after.onclick = () => { $('in-from').value = g.b.time; update(); };
    row.append(lbl, before, after);
    box.append(row);
  }
}

function filtered() {
  const from = P.parseUserTime($('in-from').value);
  const to = P.parseUserTime($('in-to').value);
  $('in-from').classList.toggle('invalid', Number.isNaN(from));
  $('in-to').classList.toggle('invalid', Number.isNaN(to));
  const sel = new Set([...document.querySelectorAll('#speakers input:checked')].map((c) => c.value));
  const out = [];
  let lastSec = null;
  for (const e of entries) {
    const sec = e.sec != null ? e.sec : lastSec;
    if (e.sec != null) lastSec = e.sec;
    if (from != null && !Number.isNaN(from) && sec != null && sec < from) continue;
    if (to != null && !Number.isNaN(to) && sec != null && sec > to) continue;
    if (!sel.has(e.speaker)) continue;
    out.push({ ...e, sec });
  }
  return { list: out, invalid: Number.isNaN(from) || Number.isNaN(to), reversed: from != null && to != null && from > to };
}

function meetingTitle() {
  const t = (tab.title || '').split(' | ')[0].trim();
  return t && !/^microsoft teams$/i.test(t) ? t : 'Transcripción Teams';
}

function buildText(list) {
  return P.renderText(list, opts, { title: meetingTitle(), exportedAt: new Date().toLocaleString('es-CO') });
}

function update() {
  if (!entries) return;
  const { list, invalid, reversed } = filtered();
  const s = $('summary');
  if (invalid) s.textContent = 'Hora inválida. Usa mm:ss, h:mm:ss o minutos.';
  else if (reversed) s.textContent = '"Desde" es mayor que "Hasta".';
  else if (!list.length) s.textContent = 'Nada que exportar con estos filtros.';
  else s.textContent = `Se exportarán ${list.length} de ${entries.length} intervenciones · ${list[0].time || '?'} → ${list[list.length - 1].time || '?'}`;
  const text = list.length ? buildText(list) : '';
  $('preview').textContent = text.split('\n').slice(6, 22).join('\n');
  $('btn-download').disabled = $('btn-copy').disabled = !list.length || invalid;
}

function fileName() {
  let n = ($('in-filename').value || meetingTitle()).replace(/[\\/:*?"<>|]+/g, '-').trim();
  if (!/\.txt$/i.test(n)) n += '.txt';
  return n;
}

// ---------- actions ----------
async function download() {
  const { list } = filtered();
  const res = await browser.runtime.sendMessage({ type: 'download', text: buildText(list), filename: fileName(), saveAs: opts.saveAs });
  toast(res && res.ok ? 'Descargado ✓' : `No se pudo descargar: ${res && res.error}`);
}

async function copy() {
  const { list } = filtered();
  await navigator.clipboard.writeText(buildText(list));
  toast('Copiado al portapapeles ✓');
}

async function pickManually() {
  await send({ type: 'pick' });
  window.close(); // let the user click on the page
}

async function diagnose() {
  const d = await send({ type: 'diagnose' });
  if (!d || d.__err) return toast('No hay panel detectado para diagnosticar.');
  await navigator.clipboard.writeText(JSON.stringify(d, null, 2));
  toast('Diagnóstico copiado. Pégalo a quien te ayude a ajustar la extensión.', 3500);
}

// ---------- init ----------
function bindOptions() {
  $('sel-speed').value = String(opts.delay);
  $('chk-ts').checked = opts.timestamps;
  $('chk-merge').checked = opts.merge;
  $('chk-gaps').checked = opts.gaps;
  $('chk-saveas').checked = opts.saveAs;
  $('in-gapmin').value = opts.gapMin;

  $('sel-speed').onchange = (e) => { opts.delay = Number(e.target.value); saveOpts(); };
  $('chk-ts').onchange = (e) => { opts.timestamps = e.target.checked; saveOpts(); update(); };
  $('chk-merge').onchange = (e) => { opts.merge = e.target.checked; saveOpts(); update(); };
  $('chk-gaps').onchange = (e) => { opts.gaps = e.target.checked; saveOpts(); update(); };
  $('chk-saveas').onchange = (e) => { opts.saveAs = e.target.checked; saveOpts(); };
  $('in-gapmin').onchange = (e) => {
    opts.gapMin = Math.max(1, Number(e.target.value) || 3);
    saveOpts();
    if (entries) buildGaps();
    update();
  };
}

document.addEventListener('DOMContentLoaded', async () => {
  [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const stored = await browser.storage.local.get('opts');
  opts = { ...DEFAULTS, ...(stored.opts || {}) };
  bindOptions();
  $('in-filename').value = meetingTitle() + ' - transcripcion.txt';

  $('btn-scan').onclick = async () => {
    entries = null;
    loadedScanId = null;
    $('export').hidden = true;
    await send({ type: 'scan', opts: { delay: opts.delay } });
    refresh();
  };
  $('btn-cancel').onclick = async () => { await send({ type: 'cancel' }); refresh(); };
  $('in-from').oninput = update;
  $('in-to').oninput = update;
  $('btn-range-reset').onclick = () => { $('in-from').value = ''; $('in-to').value = ''; update(); };
  const setAll = (v) => { document.querySelectorAll('#speakers input').forEach((c) => (c.checked = v)); update(); };
  $('btn-sp-all').onclick = () => setAll(true);
  $('btn-sp-none').onclick = () => setAll(false);
  $('btn-download').onclick = download;
  $('btn-copy').onclick = copy;
  $('btn-pick').onclick = pickManually;
  $('btn-pick-nf').onclick = pickManually;
  $('btn-diag').onclick = diagnose;

  refresh();
});
