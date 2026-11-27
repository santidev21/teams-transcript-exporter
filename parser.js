// Parsing / merging / rendering logic shared by content script and popup.
// Works on the panel's innerText, so it doesn't depend on Teams' CSS classes.
(function (root) {
  'use strict';

  const TIME_RE = /^(?:\d{1,2}:)?\d{1,2}:\d{2}$/;
  const INITIALS_RE = /^[A-ZÁÉÍÓÚÑÜ]{1,3}$/; // avatar initials ("CP", "AC")
  // Screen-reader-only text such as "14 minutos 3 segundos"
  const SR_DURATION_RE = /^(?:\d+\s*(?:horas?|hours?)\s*,?\s*)?\d+\s*(?:minutos?|minutes?)\s*,?\s*(?:y|and)?\s*\d+\s*(?:segundos?|seconds?)$/i;
  const SKIP_RE = [
    /^AI-generated content may be incorrect\.?$/i,
    /^El contenido generado por (la )?IA puede (ser incorrecto|contener errores)\.?$/i,
    /^(Search|Buscar|Download|Descargar|Transcript|Transcripción|Notes|Notas)$/i,
  ];
  const SAME_LINE_HEADER = /^(.{2,80}?)\s+((?:\d{1,2}:)?\d{1,2}:\d{2})$/;

  function looksLikeName(s) {
    if (/[,;:!?¿¡"“”()]/.test(s)) return false;
    const w = s.split(/\s+/);
    if (w.length > 8 || !/^\p{Lu}/u.test(w[0])) return false;
    return w.filter((x) => /^\p{Lu}/u.test(x)).length * 2 >= w.length;
  }

  // Text -> tokens: {t:'h', speaker, time} header | {t:'x', v} text line
  function tokenize(text) {
    const out = [];
    const last = () => out[out.length - 1];
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (!line || SR_DURATION_RE.test(line) || SKIP_RE.some((r) => r.test(line))) continue;
      if (INITIALS_RE.test(line)) { out.push({ t: 'i', v: line }); continue; }

      if (TIME_RE.test(line)) {
        const prev = last();
        if (prev && prev.t === 'x' && prev.v.length <= 80 && !/[.?!…]$/.test(prev.v)) {
          out.pop();
          if (last() && last().t === 'i') out.pop();
          out.push({ t: 'h', speaker: prev.v, time: line });
        } else {
          if (prev && prev.t === 'i') out.pop();
          out.push({ t: 'h', speaker: null, time: line }); // name cut off by virtualization
        }
        continue;
      }

      const m = line.match(SAME_LINE_HEADER);
      if (m && looksLikeName(m[1])) {
        if (last() && last().t === 'i') out.pop();
        out.push({ t: 'h', speaker: m[1], time: m[2] });
        continue;
      }
      out.push({ t: 'x', v: line });
    }
    return out.map((t) => (t.t === 'i' ? { t: 'x', v: t.v } : t));
  }

  const keyOf = (t) => (t.t === 'h' ? 'h|' + t.time : t.t === 'x' ? 'x|' + t.v : 'g');

  // Appends the part of `snap` that comes after the tail of `master`.
  // Returns {added, gap}; gap=true means no overlap was found (scrolled too far).
  // The last tokens of the previous snapshot may have been cut at the edge of the
  // rendered area, so if they don't align we retry ignoring up to 2 of them.
  function merge(master, snap) {
    if (!master.length) { master.push(...snap); return { added: snap.length, gap: false }; }
    const sk = snap.map(keyOf);
    for (let drop = 0; drop <= 2 && master.length - drop > 0; drop++) {
      const end = master.length - drop;
      const tailN = Math.min(6, end);
      const tail = master.slice(end - tailN, end).map(keyOf);
      for (let j = sk.length - 1; j >= 0; j--) {
        if (sk[j] !== tail[tailN - 1]) continue;
        const span = Math.min(tailN, j + 1);
        let ok = true;
        for (let k = 1; k < span; k++) if (sk[j - k] !== tail[tailN - 1 - k]) { ok = false; break; }
        if (!ok) continue;
        for (let k = 0; k < span; k++) {
          const s = snap[j - k], m = master[end - 1 - k];
          if (s.t === 'h' && m.t === 'h' && !m.speaker && s.speaker) m.speaker = s.speaker;
        }
        master.length = end;
        const add = snap.slice(j + 1);
        master.push(...add);
        return { added: Math.max(0, add.length - drop), gap: false };
      }
    }
    return { added: 0, gap: true };
  }

  function toSec(time) {
    if (!time) return null;
    return time.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
  }

  // "" -> null, "15" -> 15 min, "12:45" / "1:02:03" -> seconds, else NaN
  function parseUserTime(s) {
    s = String(s || '').trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return Number(s) * 60;
    if (TIME_RE.test(s)) return toSec(s);
    return NaN;
  }

  function fmtDur(sec) {
    const m = Math.round(sec / 60);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  }

  function toEntries(tokens) {
    const entries = [];
    let cur = null;
    for (const t of tokens) {
      if (t.t === 'h') {
        cur = { speaker: t.speaker || '(Desconocido)', time: t.time, sec: toSec(t.time), lines: [] };
        entries.push(cur);
      } else if (t.t === 'x') {
        if (!cur) { cur = { speaker: '(Desconocido)', time: null, sec: null, lines: [] }; entries.push(cur); }
        cur.lines.push(t.v);
      }
    }
    return entries.filter((e) => e.lines.length);
  }

  function renderText(list, o, meta) {
    const L = [];
    L.push(meta.title || 'Transcripción de Microsoft Teams');
    if (list.length) L.push(`Rango: ${list[0].time || '?'} – ${list[list.length - 1].time || '?'}`);
    L.push(`Intervenciones: ${list.length}`);
    L.push(`Participantes: ${[...new Set(list.map((e) => e.speaker))].join(', ')}`);
    L.push(`Exportado: ${meta.exportedAt || new Date().toLocaleString()}`);
    L.push('='.repeat(60), '');
    let prev = null;
    for (const e of list) {
      const gap = o.gaps && prev && prev.sec != null && e.sec != null && e.sec - prev.sec >= o.gapMin * 60;
      if (gap) L.push(`[··· salto de ${fmtDur(e.sec - prev.sec)} (${prev.time} → ${e.time}) ···]`, '');
      if (o.merge && prev && !gap && prev.speaker === e.speaker) {
        L.pop();
        L.push(...e.lines, '');
      } else {
        L.push(o.timestamps && e.time ? `[${e.time}] ${e.speaker}:` : `${e.speaker}:`);
        L.push(...e.lines, '');
      }
      prev = e;
    }
    return L.join('\n').replace(/\n+$/, '\n');
  }

  const api = { TIME_RE, tokenize, merge, toEntries, toSec, parseUserTime, fmtDur, renderText };
  root.TTEParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
