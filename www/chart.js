/* Eng. Rani FX - chart.js : رسم شارت الشموع على Canvas + أدوات الرسم */

const RChart = (function () {

  const COL = {
    bg: '#000000', grid: '#151515', axis: '#2a2a2a', text: '#8c8c8c',
    up: '#00e676', down: '#ff1744', ema20: '#4dd0e1', ema50: '#ffb74d', last: '#f5c542'
  };
  const UCOL = { h: '#40c4ff', t: '#ffd740', r: '#b388ff', f: '#ff9100' };
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const PAD = 14;   // مساحة فاضية يمين آخر شمعة (بعدد الشموع)
  const AX = 66;    // عرض محور السعر
  const AY = 22;    // ارتفاع محور الوقت

  let cv = null, ctx = null;
  let W = 300, H = 300, dpr = 1;
  let candles = [], barMs = 60000, tfName = 'M5', symName = 'XAUUSD';
  let ema20 = [], ema50 = [];
  let step = 9;      // عرض الشمعة بالبكسل
  let back = 0;      // كم شمعة رجعنا للخلف (0 = آخر شمعة)
  const layers = { trade: [], liq: [] };
  const opts = { ema: true };
  let raf = 0;
  const ptrs = new Map();
  let pinchD0 = 1, pinchStep0 = 9;

  /* أدوات الرسم اليدوي */
  let tool = null;      // h | t | r | f | null
  let tmp = null;       // أول نقطة قيد الرسم
  let hov = null;       // موضع الإصبع الحالي (للمعاينة)
  let udraw = [];       // الرسومات المحفوظة
  let onDrawChange = null;
  let geo = null;       // مقاييس آخر رسم (لتحويل اللمس إلى سعر ووقت)

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function req() { if (!raf) raf = requestAnimationFrame(draw); }
  function clampBack() {
    const n = candles.length;
    back = clamp(back, 0, Math.max(0, n + PAD - 8));
  }

  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.substr(0, 2), 16);
    const g = parseInt(h.substr(2, 2), 16);
    const b = parseInt(h.substr(4, 2), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function niceStep(range, target) {
    const raw = range / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    let s;
    if (f < 1.5) s = 1;
    else if (f < 3.5) s = 2;
    else if (f < 7.5) s = 5;
    else s = 10;
    return s * mag;
  }

  /* تحويل وقت (ms) إلى موضع (رقم شمعة عشري) */
  function idxOfTime(t) {
    const n = candles.length;
    if (!n) return 0;
    if (t <= candles[0].t) return -(candles[0].t - t) / barMs;
    const last = candles[n - 1];
    if (t >= last.t) return n - 1 + (t - last.t) / barMs;
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (candles[mid].t <= t) lo = mid; else hi = mid - 1;
    }
    const nxt = candles[lo + 1];
    const frac = nxt ? Math.min(1, (t - candles[lo].t) / (nxt.t - candles[lo].t)) : 0;
    return lo + frac;
  }

  /* العكس: من موضع الشمعة إلى وقت */
  function timeOfIdx(i) {
    const n = candles.length;
    if (!n) return Date.now();
    if (i <= 0) return candles[0].t + i * barMs;
    if (i >= n - 1) return candles[n - 1].t + (i - (n - 1)) * barMs;
    const lo = Math.floor(i);
    const frac = i - lo;
    return candles[lo].t + frac * (candles[lo + 1].t - candles[lo].t);
  }

  /* رسم عنصر يدوي واحد */
  function drawUser(o, X, Y, pl, pr, pt, pb, ghost) {
    const col = UCOL[o.k] || '#ffffff';
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.globalAlpha = ghost ? 0.55 : 1;

    if (o.k === 'h') {
      const y = Math.round(Y(o.p)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pl, y); ctx.lineTo(pr, y); ctx.stroke();
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(o.p.toFixed(2), pl + 5, y - 2);
    } else {
      const x1 = X(idxOfTime(o.a.t)), y1 = Y(o.a.p);
      const x2 = X(idxOfTime(o.b.t)), y2 = Y(o.b.p);
      if (o.k === 't') {
        let ax = x1, ay = y1, bx = x2, by = y2;
        if (bx < ax) { ax = x2; ay = y2; bx = x1; by = y1; }
        let xe = bx, ye = by;
        if (bx - ax > 1) {
          const m = (by - ay) / (bx - ax);
          xe = pr;
          ye = ay + m * (xe - ax);
        }
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(xe, ye); ctx.stroke();
      } else if (o.k === 'r') {
        const rx = Math.min(x1, x2), ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1), rh = Math.abs(y2 - y1);
        ctx.globalAlpha = ghost ? 0.1 : 0.18;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.globalAlpha = ghost ? 0.55 : 1;
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
      } else if (o.k === 'f') {
        const xl = Math.min(x1, x2);
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        FIB.forEach(lv => {
          const p = o.a.p + (o.b.p - o.a.p) * lv;
          const y = Math.round(Y(p)) + 0.5;
          ctx.globalAlpha = ghost ? 0.4 : 0.85;
          ctx.setLineDash(lv === 0 || lv === 1 ? [] : [5, 4]);
          ctx.beginPath(); ctx.moveTo(xl, y); ctx.lineTo(pr, y); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillText((lv * 100).toFixed(1) + '%  ' + p.toFixed(2), xl + 4, y - 2);
        });
        ctx.globalAlpha = ghost ? 0.55 : 1;
      }
      [[x1, y1], [x2, y2]].forEach(pt2 => {
        ctx.beginPath();
        ctx.arc(pt2[0], pt2[1], 3.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    raf = 0;
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = COL.bg;
    ctx.fillRect(0, 0, W, H);

    const n = candles.length;
    if (n < 2) {
      ctx.fillStyle = COL.text;
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Loading...', W / 2, H / 2);
      geo = null;
      return;
    }

    const pl = 0, pr = W - AX, pt = 36, pb = H - AY;
    const pw = pr - pl, ph = pb - pt;
    const vis = pw / step;
    const viewEnd = n + PAD - back;
    const start = viewEnd - vis;
    const i0 = Math.max(0, Math.floor(start));
    const i1 = Math.min(n - 1, Math.ceil(viewEnd));

    /* مدى السعر */
    let mn = Infinity, mx = -Infinity;
    for (let i = i0; i <= i1; i++) {
      const c = candles[i];
      if (c.l < mn) mn = c.l;
      if (c.h > mx) mx = c.h;
    }
    if (!isFinite(mn)) return;
    layers.trade.forEach(o => {
      if (!o.fit) return;
      let ps = [];
      if (o.k === 'box') ps = [o.p1, o.p2];
      else if (o.k === 'line') ps = [o.p];
      else if (o.k === 'arrow') ps = o.pts.map(q => q.p);
      ps.forEach(p => { if (p < mn) mn = p; if (p > mx) mx = p; });
    });
    let rg = mx - mn;
    if (rg <= 0) rg = 1;
    mn -= rg * 0.07;
    mx += rg * 0.07;

    geo = { start: start, pl: pl, pt: pt, pr: pr, pb: pb, ph: ph, mx: mx, mn: mn };

    const X = i => pl + (i + 0.5 - start) * step;
    const Y = p => pt + (mx - p) / (mx - mn) * ph;
    const xr = a => X(idxOfTime(a.t) + (a.dx || 0));

    /* الشبكة */
    const gs = niceStep(mx - mn, ph / 55);
    const dec = gs >= 1 ? 0 : (gs >= 0.1 ? 1 : 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COL.grid;
    const gridLabels = [];
    const chips = [];
    for (let p = Math.ceil(mn / gs) * gs; p <= mx; p += gs) {
      const y = Math.round(Y(p)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pl, y); ctx.lineTo(pr, y); ctx.stroke();
      gridLabels.push([p, y]);
    }
    const every = Math.max(1, Math.ceil(90 / step));
    const timeLabels = [];
    for (let i = Math.ceil(i0 / every) * every; i <= i1; i += every) {
      const x = Math.round(X(i)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, pt); ctx.lineTo(x, pb); ctx.stroke();
      timeLabels.push([i, x]);
    }

    /* ===== داخل منطقة الرسم ===== */
    ctx.save();
    ctx.beginPath();
    ctx.rect(pl, pt, pw, ph);
    ctx.clip();

    /* الصناديق (خلف الشموع) */
    const drawBox = o => {
      const x0 = o.from ? xr(o.from) : pl;
      const x1 = o.to ? xr(o.to) : pr;
      const yA = Y(Math.max(o.p1, o.p2));
      const yB = Y(Math.min(o.p1, o.p2));
      const hh = Math.max(1, yB - yA);
      ctx.fillStyle = hexA(o.c, o.a === undefined ? 0.2 : o.a);
      ctx.fillRect(x0, yA, x1 - x0, hh);
      ctx.strokeStyle = hexA(o.c, 0.9);
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, yA + 0.5, x1 - x0, hh);
      if (o.label) {
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = o.c;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        String(o.label).split('\n').forEach((ln, li) => {
          ctx.fillText(ln, Math.max(x0, pl) + 5, yA + 3 + li * 13);
        });
      }
    };
    layers.liq.concat(layers.trade).forEach(o => { if (o.k === 'box') drawBox(o); });

    /* الشموع */
    const bw = Math.max(1, Math.floor(step * 0.68));
    for (let i = i0; i <= i1; i++) {
      const c = candles[i];
      const up = c.c >= c.o;
      const col = up ? COL.up : COL.down;
      const x = Math.round(X(i));
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, Y(c.h));
      ctx.lineTo(x + 0.5, Y(c.l));
      ctx.stroke();
      const yo = Y(c.o), yc = Y(c.c);
      ctx.fillRect(Math.round(x - bw / 2), Math.min(yo, yc), bw, Math.max(1, Math.abs(yo - yc)));
    }

    /* خطوط EMA */
    if (opts.ema) {
      const drawSeries = (arr, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        let on = false;
        for (let i = i0; i <= i1; i++) {
          if (arr[i] === null || arr[i] === undefined) continue;
          const x = X(i), y = Y(arr[i]);
          if (!on) { ctx.moveTo(x, y); on = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      drawSeries(ema50, COL.ema50);
      drawSeries(ema20, COL.ema20);
    }

    /* الخطوط الأفقية */
    const drawLine = o => {
      const y = Math.round(Y(o.p)) + 0.5;
      const x0 = o.from ? xr(o.from) : pl;
      ctx.strokeStyle = o.c;
      ctx.lineWidth = o.w || 1.2;
      ctx.setLineDash(o.solid ? [] : [7, 4]);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(pr, y); ctx.stroke();
      ctx.setLineDash([]);
      if (o.tag) chips.push({ y: Y(o.p), c: o.c, p: o.p });
      if (o.label) {
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        const tw = ctx.measureText(o.label).width;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(pr - tw - 9, y - 15, tw + 7, 14);
        ctx.fillStyle = o.c;
        ctx.fillText(o.label, pr - 5, y - 2);
      }
    };
    layers.liq.forEach(o => { if (o.k === 'line') drawLine(o); });
    layers.trade.forEach(o => { if (o.k === 'line') drawLine(o); });

    /* الأسهم */
    const drawArrow = o => {
      const pts = o.pts.map(q => [xr(q), Y(q.p)]);
      if (pts.length < 2) return;
      ctx.strokeStyle = o.c;
      ctx.fillStyle = o.c;
      ctx.lineWidth = o.w || 2.5;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const L = 13;
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - L * Math.cos(ang - 0.4), b[1] - L * Math.sin(ang - 0.4));
      ctx.lineTo(b[0] - L * Math.cos(ang + 0.4), b[1] - L * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
    };
    layers.trade.forEach(o => { if (o.k === 'arrow') drawArrow(o); });

    /* التسميات الصغيرة */
    const drawTag = o => {
      const x = xr(o), y = Y(o.p);
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(o.text).width;
      ctx.fillStyle = o.c;
      ctx.fillRect(x + 6, y - 8, tw + 8, 16);
      ctx.fillStyle = '#000';
      ctx.fillText(o.text, x + 10, y);
    };
    layers.trade.forEach(o => { if (o.k === 'tag') drawTag(o); });

    /* رسوماتك اليدوية */
    udraw.forEach(o => drawUser(o, X, Y, pl, pr, pt, pb, false));
    if (tool && tmp) {
      if (hov) {
        drawUser({ k: tool, a: tmp, b: hov }, X, Y, pl, pr, pt, pb, true);
      } else {
        ctx.fillStyle = UCOL[tool];
        ctx.beginPath();
        ctx.arc(X(idxOfTime(tmp.t)), Y(tmp.p), 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    /* ===== المحاور ===== */
    ctx.setLineDash([]);
    ctx.fillStyle = COL.bg;
    ctx.fillRect(pr, 0, AX, H);
    ctx.strokeStyle = COL.axis;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pr + 0.5, 0); ctx.lineTo(pr + 0.5, pb); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, pb + 0.5); ctx.lineTo(W, pb + 0.5); ctx.stroke();

    ctx.fillStyle = COL.text;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    gridLabels.forEach(g => {
      if (g[1] > pt && g[1] < pb) ctx.fillText(g[0].toFixed(dec), pr + 5, g[1]);
    });

    chips.forEach(ch => {
      if (ch.y < pt - 6 || ch.y > pb + 6) return;
      ctx.fillStyle = ch.c;
      ctx.fillRect(pr + 1, ch.y - 8, AX - 1, 16);
      ctx.fillStyle = '#000';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch.p.toFixed(2), pr + 4, ch.y);
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let prevDay = -1;
    timeLabels.forEach(tl => {
      const c = candles[tl[0]];
      if (!c) return;
      const day = new Date(c.t).getDate();
      const txt = (prevDay !== -1 && day !== prevDay) ? Util.ddmm(c.t) : Util.hhmm(c.t);
      prevDay = day;
      ctx.fillText(txt, tl[1], pb + 5);
    });

    /* خط آخر سعر */
    const last = candles[n - 1];
    const yl = Y(last.c);
    if (yl > pt && yl < pb) {
      ctx.strokeStyle = COL.last;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(pl, Math.round(yl) + 0.5);
      ctx.lineTo(pr, Math.round(yl) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = COL.last;
      ctx.fillRect(pr, yl - 8, AX, 16);
      ctx.fillStyle = '#000';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(last.c.toFixed(2), pr + 4, yl);
    }

    /* العنوان فوق الشارت */
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = COL.last;
    let hx = 6;
    const t1 = symName + ' · ' + tfName + '  ';
    ctx.fillText(t1, hx, 16);
    hx += ctx.measureText(t1).width;
    ctx.font = '11px sans-serif';
    [['O', last.o], ['H', last.h], ['L', last.l], ['C', last.c]].forEach(it => {
      const s = it[0] + it[1].toFixed(2) + ' ';
      ctx.fillStyle = it[0] === 'C' ? (last.c >= last.o ? COL.up : COL.down) : '#aaaaaa';
      ctx.fillText(s, hx, 16);
      hx += ctx.measureText(s).width;
    });
    if (opts.ema) {
      ctx.fillStyle = COL.ema20; ctx.fillText('EMA20', 6, 31);
      ctx.fillStyle = COL.ema50; ctx.fillText('EMA50', 52, 31);
    }
  }

  /* ===== اللمس: سحب + تكبير بإصبعين + رسم ===== */
  function pinchDist() {
    const a = Array.from(ptrs.values());
    if (a.length < 2) return 1;
    return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1;
  }
  function local(e) {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function toPoint(x, y) {
    if (!geo) return null;
    if (x > geo.pr || y < geo.pt || y > geo.pb) return null;
    const idx = (x - geo.pl) / step - 0.5 + geo.start;
    const price = geo.mx - (y - geo.pt) / geo.ph * (geo.mx - geo.mn);
    return { t: Math.round(timeOfIdx(idx)), p: Math.round(price * 100) / 100 };
  }
  function notifyDraw() { if (onDrawChange) onDrawChange(udraw.slice()); }

  function tap(e) {
    const q = local(e);
    const pt = toPoint(q.x, q.y);
    if (!pt) return;
    if (tool === 'h') {
      udraw.push({ k: 'h', p: pt.p });
      notifyDraw();
    } else if (!tmp) {
      tmp = pt;
      hov = null;
    } else {
      udraw.push({ k: tool, a: tmp, b: pt });
      tmp = null;
      hov = null;
      notifyDraw();
    }
    req();
  }

  function onDown(e) {
    try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false });
    if (ptrs.size === 2) {
      ptrs.forEach(p => { p.moved = true; });
      pinchD0 = pinchDist();
      pinchStep0 = step;
    }
  }
  function onMove(e) {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    if (ptrs.size === 1) {
      if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) p.moved = true;
      if (p.moved) back += (e.clientX - p.x) / step;
      p.x = e.clientX; p.y = e.clientY;
      if (tool && tmp) {
        const q = local(e);
        hov = toPoint(q.x, q.y);
      }
    } else if (ptrs.size === 2) {
      p.x = e.clientX; p.y = e.clientY;
      step = clamp(pinchStep0 * pinchDist() / pinchD0, 3, 30);
    }
    clampBack();
    req();
  }
  function onUp(e) {
    const p = ptrs.get(e.pointerId);
    const wasSingle = ptrs.size === 1;
    ptrs.delete(e.pointerId);
    if (p && wasSingle && !p.moved && tool) tap(e);
  }
  function onWheel(e) {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }

  function resize() {
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = Math.max(100, Math.floor(r.width));
    H = Math.max(100, Math.floor(r.height));
    cv.width = Math.floor(W * dpr);
    cv.height = Math.floor(H * dpr);
    req();
  }

  /* ===== الواجهة العامة ===== */
  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); });
    cv.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(cv.parentElement);
    resize();
  }

  function setSymbolLabel(s) { symName = s || 'XAUUSD'; req(); }

  function setTF(name, sec) {
    tfName = name;
    barMs = sec * 1000;
    candles = [];
    ema20 = [];
    ema50 = [];
    back = 0;
    tmp = null;
    hov = null;
    req();
  }

  function setData(arr) {
    const prevLast = candles.length ? candles[candles.length - 1].t : null;
    candles = arr || [];
    const n = candles.length;
    if (prevLast !== null && back > 0.5) {
      let added = 0;
      for (let i = n - 1; i >= 0 && candles[i].t > prevLast; i--) added++;
      back += added;
    }
    const closes = candles.map(c => c.c);
    ema20 = Util.ema(closes, 20);
    ema50 = Util.ema(closes, 50);
    clampBack();
    req();
  }

  function setLayer(name, arr) {
    layers[name] = arr || [];
    req();
  }

  function zoom(f) {
    step = clamp(step * f, 3, 30);
    clampBack();
    req();
  }

  function latest() {
    back = 0;
    req();
  }

  function setTool(t) { tool = t || null; tmp = null; hov = null; req(); }
  function getTool() { return tool; }
  function undoDraw() { udraw.pop(); tmp = null; hov = null; notifyDraw(); req(); }
  function clearDraw() { udraw = []; tmp = null; hov = null; notifyDraw(); req(); }
  function setDraw(arr) { udraw = Array.isArray(arr) ? arr : []; req(); }
  function onDraw(fn) { onDrawChange = fn; }
  function setOpt(k, v) { opts[k] = v; req(); }

  return { init, setTF, setData, setLayer, zoom, latest, resize, setTool, getTool, undoDraw, clearDraw, setDraw, onDraw, setOpt, setSymbolLabel };
})();
