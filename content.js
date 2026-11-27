(() => {
  if (window.__tteLoaded) return;
  window.__tteLoaded = true;

  const P = window.TTEParser;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const state = {
    container: null, picked: false, status: 'idle', progress: 0,
    tokens: [], entries: null, warnings: 0, error: null, cancel: false, scanId: 0, lastTime: null,
  };

  // ---------- detection ----------
  function isScrollStyle(el) {
    const oy = getComputedStyle(el).overflowY;
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  }

  // Scrollable ancestor that holds the most "mm:ss" text nodes = the transcript list.
  function findContainer() {
    if (!document.body) return null;
    const counts = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (t.length > 8 || !P.TIME_RE.test(t)) continue;
      for (let el = n.parentElement; el && el !== document.body; el = el.parentElement) {
        if (isScrollStyle(el) && el.clientHeight > 80) { counts.set(el, (counts.get(el) || 0) + 1); break; }
      }
    }
    let best = null, bestN = 0;
    for (const [el, c] of counts) if (c > bestN) { best = el; bestN = c; }
    return bestN >= 3 ? best : null;
  }

  function ensureContainer() {
    if (state.container && state.container.isConnected) return state.container;
    if (state.status === 'scanning') return state.container;
    state.container = findContainer();
    state.picked = false;
    return state.container;
  }

  const owns = () => !!ensureContainer() || !!state.entries;

  function publicState() {
    let count = 0;
    if (state.entries) count = state.entries.length;
    else for (const t of state.tokens) if (t.t === 'h') count++;
    return {
      status: state.status, progress: state.progress, count, lastTime: state.lastTime,
      warnings: state.warnings, empty: state.empty || 0, error: state.error, scanId: state.scanId,
      hasContainer: !!(state.container && state.container.isConnected), picked: state.picked,
    };
  }

  // ---------- scanning ----------
  let lastReport = 0;
  function report(force) {
    const now = Date.now();
    if (!force && now - lastReport < 200) return;
    lastReport = now;
    overlay.update();
    browser.runtime.sendMessage({ type: 'progress', pct: state.progress * 100, status: state.status }).catch(() => {});
  }

  function trackLastTime() {
    for (let i = state.tokens.length - 1; i >= 0; i--) {
      if (state.tokens[i].t === 'h') { state.lastTime = state.tokens[i].time; return; }
    }
  }

  // Waits for the delay, then re-reads until the panel text stops changing
  // (Teams sometimes paints the new lines a few ms after the scroll).
  async function stableText(el, delay) {
    await sleep(delay);
    let prev = el.innerText;
    for (let i = 0; i < 15; i++) {
      await sleep(120);
      const cur = el.innerText;
      if (cur === prev) return cur;
      prev = cur;
    }
    return prev;
  }

  function finishEntries() {
    state.entries = P.toEntries(state.tokens);
    const headers = state.tokens.filter((t) => t.t === 'h').length;
    state.empty = Math.max(0, headers - state.entries.filter((e) => e.time).length);
  }

  async function scan(opts) {
    const el = ensureContainer();
    if (!el || state.status === 'scanning') return;
    const delay = Math.max(80, Number(opts && opts.delay) || 300);

    Object.assign(state, {
      status: 'scanning', cancel: false, tokens: [], entries: null, progress: 0,
      warnings: 0, empty: 0, error: null, lastTime: null, scanId: state.scanId + 1,
    });
    report(true);

    try {
      el.scrollTop = 0;
      P.merge(state.tokens, P.tokenize(await stableText(el, delay * 2)));

      const baseStep = Math.max(120, el.clientHeight * 0.6);
      let step = baseStep, stall = 0;

      while (!state.cancel) {
        if (!el.isConnected) throw new Error('El panel de transcripción desapareció (¿cambiaste de pestaña en Teams?).');
        const before = el.scrollTop;
        el.scrollTop = before + step;
        const snap = P.tokenize(await stableText(el, delay));
        const r = P.merge(state.tokens, snap);
        if (r.gap) {
          if (step > 60) { el.scrollTop = before; step /= 2; await sleep(delay); continue; }
          state.tokens.push({ t: 'g' }, ...snap); // could not align: keep data, flag it
          state.warnings++;
          r.added = snap.length;
        } else {
          step = Math.min(baseStep, step * 1.5);
        }

        const max = el.scrollHeight - el.clientHeight;
        state.progress = max > 0 ? Math.min(1, el.scrollTop / max) : 1;
        trackLastTime();
        report();

        const atBottom = el.scrollTop >= max - 4 || el.scrollTop === before;
        if (atBottom && !r.added) {
          if (++stall >= 3) break; // wait a bit in case more lines lazy-load
          await sleep(delay);
        } else stall = 0;
      }

      finishEntries();
      state.status = state.cancel ? 'cancelled' : 'done';
      if (!state.cancel) state.progress = 1;
    } catch (e) {
      finishEntries();
      state.status = 'error';
      state.error = String(e.message || e);
    }
    report(true);
    overlay.finish();
  }

  // ---------- in-page overlay ----------
  const overlay = (() => {
    let host, $bar, $txt, $btn, hideTimer;
    function ensure() {
      clearTimeout(hideTimer);
      if (host && host.isConnected) return;
      host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:16px;bottom:16px;';
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          .card{font:13px/1.4 system-ui,sans-serif;background:#292929;color:#eee;border:1px solid #444;
            border-radius:10px;padding:12px 14px;width:260px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
          .t{font-weight:600;margin-bottom:8px}
          .track{height:6px;background:#3d3d3d;border-radius:3px;overflow:hidden}
          .bar{height:100%;width:0;background:#7f85f5;transition:width .2s}
          .txt{margin-top:8px;color:#bbb}
          button{margin-top:8px;background:none;border:1px solid #666;color:#eee;border-radius:6px;padding:3px 10px;cursor:pointer;font:inherit}
          button:hover{background:#3a3a3a}
        </style>
        <div class="card"><div class="t">Transcripción de Teams</div>
          <div class="track"><div class="bar"></div></div><div class="txt"></div><button>Cancelar</button></div>`;
      $bar = root.querySelector('.bar');
      $txt = root.querySelector('.txt');
      $btn = root.querySelector('button');
      $btn.addEventListener('click', () => { if (state.status === 'scanning') state.cancel = true; else host.remove(); });
      document.documentElement.appendChild(host);
    }
    function update() {
      ensure();
      const s = publicState();
      $bar.style.width = (s.progress * 100).toFixed(1) + '%';
      $txt.textContent = `${Math.round(s.progress * 100)}% · ${s.count} intervenciones${s.lastTime ? ' · va en ' + s.lastTime : ''}`;
      $btn.textContent = state.status === 'scanning' ? 'Cancelar' : 'Cerrar';
    }
    function message(text, ms) {
      ensure();
      $bar.style.width = '100%';
      $txt.textContent = text;
      $btn.textContent = 'Cerrar';
      hideTimer = setTimeout(() => host.remove(), ms);
    }
    function finish() {
      const n = state.entries ? state.entries.length : 0;
      const msg = {
        done: `Listo ✓ ${n} intervenciones. Abre la extensión para exportar.`,
        cancelled: `Cancelado. ${n} intervenciones parciales disponibles.`,
        error: `Error: ${state.error}`,
      }[state.status];
      message(msg, 8000);
    }
    return { update, message, finish };
  })();

  // ---------- manual pick ----------
  let pick = null;
  function scrollAncestor(el) {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (isScrollStyle(n) && n.scrollHeight > n.clientHeight + 10) return n;
    }
    return el;
  }
  function startPick() {
    if (pick) return;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #7f85f5;background:rgba(127,133,245,.15);border-radius:4px';
    document.documentElement.appendChild(box);
    const block = (e) => { e.preventDefault(); e.stopPropagation(); };
    const move = (e) => {
      const r = scrollAncestor(e.target).getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const click = (e) => {
      block(e);
      const el = scrollAncestor(e.target);
      stopPick();
      state.container = el;
      state.picked = true;
      overlay.message('Panel seleccionado ✓ Abre la extensión y pulsa "Extraer".', 5000);
      browser.runtime.sendMessage({ type: 'pickDone' }).catch(() => {});
    };
    const key = (e) => { if (e.key === 'Escape') stopPick(); };
    const evs = { mousemove: move, click, mousedown: block, pointerdown: block, mouseup: block, pointerup: block, keydown: key };
    for (const [k, f] of Object.entries(evs)) document.addEventListener(k, f, true);
    pick = { box, evs };
  }
  function stopPick() {
    if (!pick) return;
    for (const [k, f] of Object.entries(pick.evs)) document.removeEventListener(k, f, true);
    pick.box.remove();
    pick = null;
  }

  // ---------- messaging ----------
  // Messages are broadcast to every frame; only the frame holding the transcript answers.
  browser.runtime.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'status':
        return owns() ? Promise.resolve(publicState()) : undefined;
      case 'scan':
        if (!owns() || !ensureContainer()) return undefined;
        scan(msg.opts);
        return Promise.resolve({ ok: true });
      case 'cancel':
        if (state.status !== 'scanning') return undefined;
        state.cancel = true;
        return Promise.resolve({ ok: true });
      case 'result':
        return state.entries ? Promise.resolve({ entries: state.entries, scanId: state.scanId }) : undefined;
      case 'pick':
        startPick();
        return undefined;
      case 'stopPick':
        stopPick();
        return undefined;
      case 'diagnose': {
        const el = ensureContainer();
        if (!el) return undefined;
        return Promise.resolve({
          url: location.origin + location.pathname,
          element: `${el.tagName.toLowerCase()}#${el.id}.${[...el.classList].join('.')}`,
          text: el.innerText.slice(0, 4000),
          html: el.outerHTML.slice(0, 25000),
        });
      }
    }
    return undefined;
  });
})();
