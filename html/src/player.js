(function () {
  const T = window.TIMING;               // [{id,title,start,end,segs:[{t0,t1,text}]}]
  const aud = document.getElementById('aud');
  const stage = document.getElementById('stage');
  const wrap = document.getElementById('stageWrap');
  const scenes = T.map(s => document.getElementById(s.id));
  const cap = document.getElementById('cap');
  const fill = document.querySelector('#prog .fill');
  const prog = document.getElementById('prog');
  const timeEl = document.getElementById('time');
  const playBtn = document.getElementById('play');
  const total = T[T.length - 1].end;

  // ---- fit 1280x720 stage into viewport
  function fit() {
    const r = wrap.getBoundingClientRect();
    const k = Math.min(r.width / 1280, r.height / 720);
    stage.style.transform = `scale(${k})`;
    stage.style.left = (r.width - 1280) / 2 + 'px';
    stage.style.top = (r.height - 720) / 2 + 'px';
  }
  addEventListener('resize', fit); fit();

  // ---- tiny python highlighter + line wrapping
  const KW = /\b(def|class|return|import|from|as|if|else|elif|for|in|try|except|with|not|and|or|None|True|False|lambda|raise|async|await|const|let|function|new)\b/g;
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function hiLine(line) {
    const out = []; let i = 0;
    const re = /(#.*$|\/\/.*$|-- .*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|f"(?:[^"\\]|\\.)*")|\b(\d[\d_.]*)\b|\b([A-Z][A-Za-z0-9_]+)(?=\s*\()|\b([a-z_][A-Za-z0-9_]*)(?=\s*\()/g;
    let m;
    while ((m = re.exec(line))) {
      out.push(kw(esc(line.slice(i, m.index))));
      const [tok] = m;
      const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : m[4] ? 'cl' : 'f';
      out.push(`<span class="${cls}">${esc(tok)}</span>`);
      i = m.index + tok.length;
    }
    out.push(kw(esc(line.slice(i))));
    return out.join('');
  }
  function kw(s) { return s.replace(KW, '<span class="k">$1</span>'); }
  document.querySelectorAll('pre.code').forEach(pre => {
    let lines = pre.textContent.replace(/^\n+|\s+$/g, '').split('\n');
    const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));
    lines = lines.map(l => l.slice(ind));
    pre.innerHTML = lines.map(l => `<span class="line">${hiLine(l) || ' '}</span>`).join('');
    // data-hl="seg:lines;seg:lines"  e.g. "1:2-4;3:6,8"
    const map = {};
    (pre.dataset.hl || '').split(';').filter(Boolean).forEach(p => {
      const [s, ls] = p.split(':');
      map[s.trim()] = [];
      ls.split(',').forEach(r => {
        const [a, b] = r.split('-').map(Number);
        for (let x = a; x <= (b || a); x++) map[s.trim()].push(x);
      });
    });
    pre._hl = map;
  });

  // ---- chapters + markers
  T.forEach((s, i) => {
    const mk = document.createElement('div'); mk.className = 'mk';
    mk.style.left = (s.start / total * 100) + '%'; mk.dataset.t = s.title; prog.appendChild(mk);
  });

  // shrink code font until the longest line fits its column (min 10.5px)
  function fitPre(pre) {
    if (pre._fit) return;
    let fs = parseFloat(getComputedStyle(pre).fontSize);
    while (pre.scrollWidth > pre.clientWidth + 1 && fs > 10.5) { fs -= 0.5; pre.style.fontSize = fs + 'px'; }
    pre._fit = pre.clientWidth > 0;
  }
  // ---- left scene navigation
  const toc = document.getElementById('toc'), side = document.getElementById('side');
  const dur = d => { d = Math.round(d); return `${(d / 60) | 0}:${String(d % 60).padStart(2, '0')}`; };
  // combined build: window.PARTS = [{title, sub}], each scene has .part; scenes are grouped under collapsible parts
  const PARTS = window.PARTS || null, partEls = [];
  if (PARTS) {
    toc.classList.add('grouped');
    PARTS.forEach((p, k) => {
      const idx = T.map((s, i) => s.part === k ? i : -1).filter(i => i >= 0);
      const li = document.createElement('li'); li.className = 'part';
      li.innerHTML = `<div class="ph"><span class="pt"></span><span class="d">${dur(T[idx[idx.length - 1]].end - T[idx[0]].start)}</span><button class="arr" aria-label="Expand or collapse"></button></div><ol></ol>`;
      li.querySelector('.pt').textContent = p.title;
      li.querySelector('.ph').onclick = () => go(idx[0]);
      li.querySelector('.arr').onclick = e => { e.stopPropagation(); li.classList.toggle('open'); };
      toc.appendChild(li); partEls.push(li);
    });
  }
  const tocItems = T.map((sc, i) => {
    const li = document.createElement('li'); li.className = 'sc';
    li.innerHTML = `<span></span><span class="d">${dur(sc.end - sc.start)}</span>`;
    li.firstChild.textContent = sc.title;
    li.onclick = () => go(i);
    (PARTS ? partEls[sc.part].querySelector('ol') : toc).appendChild(li); return li;
  });
  const navLinks = [...document.querySelectorAll('header nav a[data-part]')];
  document.querySelectorAll('a[data-part]').forEach(a => a.onclick = e => { e.preventDefault(); go(T.findIndex(s => s.part === +a.dataset.part)); });
  const subEl = document.querySelector('header .sub');
  let curPart = -1;
  function setPart(k) {
    if (!PARTS || k === curPart) return;
    curPart = k;
    partEls.forEach((li, j) => { li.classList.toggle('cur', j === k); li.classList.toggle('open', j === k); });  // entering a part collapses the others
    navLinks.forEach(a => a.classList.toggle('cur', +a.dataset.part === k));
    if (subEl) subEl.textContent = PARTS[k].sub;
  }
  function toggleSide() { side.classList.toggle('hide'); setTimeout(fit, 320); }
  document.getElementById('sideBtn').onclick = toggleSide;
  // ---- mini architecture map (top-right of the slide): highlights the boxes the current scene covers
  const MAP_NODES = {   // id: [x, y, w, h, line1, line2]   (viewBox 460 x 100, wide and short)
    kafka:    [0,    6, 58, 30, 'Kafka', 'stream data'],
    delta:    [0,   56, 58, 30, 'Delta', 'tables'],
    agg:      [76,  12, 66, 30, 'Stream', 'aggregation'],
    lake:     [76,  52, 66, 30, 'Lakehouse', 'offline · ingest'],
    fv:       [148, 34, 66, 22, 'Feature Views', ''],
    lakebase: [220, 12, 62, 70, 'Lakebase', 'online'],
    serve:    [300,  4, 72, 26, 'Model', 'Serving'],
    fserve:   [300, 36, 72, 26, 'Feature', 'Serving'],
    train:    [300, 68, 72, 26, 'Training', 'PIT · MLflow'],
    app:      [394, 36, 64, 26, 'App', ''],
  };
  const MAP_EDGES = [['kafka','agg'],['kafka','lake'],['delta','lake'],['agg','lakebase'],['lake','lakebase'],
    ['lakebase','serve'],['lakebase','fserve'],['serve','app'],['fserve','app'],['lake','train'],['train','serve']];
  const ROUTE = {   // hand-routed connectors so lines never cut through other boxes
    'kafka>agg': 'M58,21 H67 V27 H76', 'kafka>lake': 'M29,36 V46 H67 V60 H76', 'delta>lake': 'M58,71 H76',
    'agg>lakebase': 'M142,27 H220', 'lake>lakebase': 'M142,67 H220',
    'lakebase>serve': 'M282,17 H300', 'lakebase>fserve': 'M282,49 H300',
    'serve>app': 'M372,12 H426 V36', 'fserve>app': 'M372,49 H394',
    'lake>train': 'M109,82 V96 H336 V94', 'train>serve': 'M372,85 H384 V21 H372',
  };
  const hasMap = scenes.some(sc => sc.dataset.map);
  let mapEls = null;
  if (hasMap) {
    const off = [];  // per-scene now: updateMap() sets .mm-off from the scene's data-map-off (or <body data-map-off>)
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.id = 'minimap'; svg.setAttribute('viewBox', '0 0 460 100');
    let html = `<rect class="mm-frame" x="68" y="2" width="222" height="88" rx="8"/><text class="mm-fs" x="181" y="10">Feature Store</text><text class="mm-cap" x="426" y="13">WHERE</text><text class="mm-cap" x="426" y="23">WE ARE</text>`;
    MAP_EDGES.forEach(([a, b]) => {
      html += `<path class="mm-e${off.includes(a) || off.includes(b) ? ' mm-off' : ''}" data-a="${a}" data-b="${b}" d="${ROUTE[a + '>' + b]}"/>`;
    });
    Object.entries(MAP_NODES).forEach(([id, [x, y, w, h, l1, l2]]) => {
      const ty = l2 ? y + h / 2 - 2 : y + h / 2 + 3.5;
      html += `<g class="mm-n${off.includes(id) ? ' mm-off' : ''}" data-id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>` +
        `<text x="${x + w / 2}" y="${ty}">${l1}</text>${l2 ? `<text class="mm-s" x="${x + w / 2}" y="${ty + 10}">${l2}</text>` : ''}</g>`;
    });
    svg.innerHTML = html;
    const wrapMap = document.createElement('div'); wrapMap.className = 'mapWrap';
    wrapMap.append(svg); stage.appendChild(wrapMap);
    mapEls = { wrap: wrapMap, nodes: [...svg.querySelectorAll('.mm-n')], edges: [...svg.querySelectorAll('.mm-e')] };
  }
  // per-sentence override: data-map-seg="0:kafka,agg;2:all" (0-based sentence index); falls back to data-map
  function updateMap(i, j) {
    if (!mapEls) return;
    const shown = !!scenes[i].dataset.map;
    document.body.classList.toggle('has-map', shown); mapEls.wrap.hidden = !shown;
    if (!shown) return;
    const offs = (scenes[i].dataset.mapOff ?? document.body.dataset.mapOff ?? '').split(',').filter(Boolean);
    mapEls.nodes.forEach(g => g.classList.toggle('mm-off', offs.includes(g.dataset.id)));
    mapEls.edges.forEach(e => e.classList.toggle('mm-off', offs.includes(e.dataset.a) || offs.includes(e.dataset.b)));
    const seg = {};
    (scenes[i].dataset.mapSeg || '').split(';').filter(Boolean).forEach(p => { const [k, v] = p.split(':'); seg[k.trim()] = v.trim(); });
    const v = seg[String(j)] ?? scenes[i].dataset.map ?? '';
    const all = v === 'all', on = new Set(v.split(','));
    mapEls.nodes.forEach(g => { const hot = !g.classList.contains('mm-off') && (all || on.has(g.dataset.id)); g.classList.toggle('hot', hot && !all); g.classList.toggle('lit', all && hot); });
    mapEls.edges.forEach(e => e.classList.toggle('hot', !all && on.has(e.dataset.a) && on.has(e.dataset.b)));
  }
  let curScene = -1, curSeg = -2;
  function locate(t) {
    let i = 0; while (i < T.length - 1 && t >= T[i + 1].start) i++;
    const segs = T[i].segs; let j = -1;
    for (let k = 0; k < segs.length; k++) if (t >= segs[k].t0 - 0.05) j = k;
    return [i, j];
  }
  function apply(i, j) {
    if (i !== curScene) {
      scenes.forEach((el, k) => el.classList.toggle('active', k === i));
      curScene = i; curSeg = -2;
      tocItems.forEach((li, k) => { li.classList.toggle('cur', k === i); li.classList.toggle('done', k < i); });
      if (PARTS) setPart(T[i].part);
      // scroll only the side list (scrollIntoView would also scroll overflow:hidden ancestors / the page)
      const li = tocItems[i], top = li.getBoundingClientRect().top - toc.getBoundingClientRect().top + toc.scrollTop;
      if (top < toc.scrollTop) toc.scrollTop = top - 8;
      else if (top + li.offsetHeight > toc.scrollTop + toc.clientHeight)
        toc.scrollTop = top + li.offsetHeight - toc.clientHeight + 8;
      scenes[i].querySelectorAll('pre.code').forEach(fitPre);
    }
    if (j === curSeg) return;
    curSeg = j;
    updateMap(i, j);
    const sc = scenes[i];
    sc.querySelectorAll('[data-s]').forEach(el => {
      el.classList.toggle('on', j >= +el.dataset.s);
      el.classList.toggle('now', j > 0 && j === +el.dataset.s);   // spotlight what this sentence introduces
    });
    sc.querySelectorAll('[data-only]').forEach(el => {
      const set = el.dataset.only.split(',').map(Number);
      el.classList.toggle(el.dataset.cls || 'glow', set.includes(j));
    });
    sc.querySelectorAll('[data-dim]').forEach(el => el.classList.toggle('dim', j >= +el.dataset.dim));
    sc.querySelectorAll('pre.code').forEach(pre => {
      const hl = pre._hl[String(j)] || [];
      [...pre.children].forEach((ln, k) => ln.classList.toggle('hl', hl.includes(k + 1)));
    });
    cap.textContent = j >= 0 ? T[i].segs[j].text : '';
  }
  function fmt(t) { t = Math.max(0, t | 0); return `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`; }
  function tick() {
    const t = aud.currentTime;
    const [i, j] = locate(t); apply(i, j);
    fill.style.width = (t / total * 100) + '%';
    timeEl.textContent = `${fmt(t)} / ${fmt(total)}`;
    if (!aud.paused) requestAnimationFrame(tick);
  }
  function seek(t) { aud.currentTime = Math.max(0, Math.min(total - 0.1, t)); tick(); }
  function go(i) { i = Math.max(0, Math.min(T.length - 1, i)); seek(T[i].start + 0.01); }
  function toggle() { aud.paused ? aud.play() : aud.pause(); }

  aud.addEventListener('play', () => { document.getElementById('start')?.remove(); playBtn.textContent = '❚❚'; requestAnimationFrame(tick); });
  aud.addEventListener('pause', () => { playBtn.textContent = '▶'; tick(); });
  aud.addEventListener('seeked', tick);
  aud.addEventListener('timeupdate', tick);   // fallback when rAF is throttled (background tab, webviews)
  playBtn.onclick = toggle;
  document.getElementById('prev').onclick = () => go(curScene - (aud.currentTime - T[curScene].start > 2 ? 0 : 1));
  document.getElementById('next').onclick = () => go(curScene + 1);
  document.getElementById('back10').onclick = () => seek(aud.currentTime - 5);
  document.getElementById('fwd10').onclick = () => seek(aud.currentTime + 10);
  const fsBtn = document.getElementById('fs');
  function toggleFs() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }
  fsBtn.onclick = toggleFs;
  document.addEventListener('fullscreenchange', () => {
    fsBtn.textContent = document.fullscreenElement ? '✕' : '⛶';
    fsBtn.title = document.fullscreenElement ? 'Exit full screen (F)' : 'Full screen (F)';
    setTimeout(fit, 100);
  });
  // speed: text button opens a small menu; picking a value applies it and closes the menu
  const rateBtn = document.getElementById('rate'), rateMenu = document.getElementById('rateMenu');
  rateBtn.onclick = e => { e.stopPropagation(); rateMenu.hidden = !rateMenu.hidden; };
  rateMenu.querySelectorAll('button').forEach(b => b.onclick = e => {
    e.stopPropagation();
    aud.playbackRate = +b.dataset.r;
    rateBtn.textContent = b.textContent;
    rateMenu.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
    rateMenu.hidden = true;
  });
  document.addEventListener('click', () => { rateMenu.hidden = true; });
  document.getElementById('cc').onclick = () => cap.classList.toggle('off');
  prog.onclick = e => { const r = prog.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * total); };
  document.getElementById('start').onclick = function () { this.remove(); aud.play(); };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'SELECT') return;
    const st = document.getElementById('start');
    if (e.key === 'Escape') { rateMenu.hidden = true; return; }
    if (e.code === 'Space') { e.preventDefault(); if (st) st.click(); else toggle(); }
    else if (e.code === 'ArrowRight') go(curScene + 1);
    else if (e.code === 'ArrowLeft') go(curScene - 1);
    else if (e.key === 'c') cap.classList.toggle('off');
    else if (e.key === 's') toggleSide();
    else if (e.key === 'f') toggleFs();
    else if (e.key === 'j') seek(aud.currentTime - 5);
    else if (e.key === 'l') seek(aud.currentTime + 10);
  });
  // deep link: #scene-3
  const h = location.hash.match(/scene-(\d+)/), hp = location.hash.match(/part-(\d+)/);
  apply(0, -1); if (h) go(+h[1] - 1); else if (hp && PARTS) go(T.findIndex(s => s.part === +hp[1] - 1));
  tick();
})();
