/* Eng. Rani FX - app.js : ربط الواجهة بالشارت والمحرك */

(function () {
  const $ = id => document.getElementById(id);
  const f = x => Util.fmt(x, 2);

  /* ===== شريط الأخطاء: لو صار خلل بيظهر سببه بأعلى الشاشة ===== */
  function showErr(msg) {
    const b = $('errBar');
    if (!b) return;
    b.textContent = 'خطأ: ' + msg + '  (اضغط للإخفاء)';
    b.classList.remove('hidden');
  }
  window.addEventListener('error', e => {
    showErr((e.message || '') + ' [' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || '') + ']');
  });
  window.addEventListener('unhandledrejection', e => {
    showErr(String(e.reason && e.reason.message ? e.reason.message : e.reason));
  });
  $('errBar').addEventListener('click', () => $('errBar').classList.add('hidden'));

  const MODE_HINT = {
    full: 'تحليل متوازن: الاتجاه من EMA والقمم والقيعان، والدخول عند تصحيح السعر لمنطقة EMA20 و EMA50. إذا السوق عرضي بيعطي أمر معلق عند أقرب سيولة.',
    scalp: 'مضاربة سريعة: وقف وأهداف قريبة. الأنسب على M1 و M5.',
    daily: 'تداول يومي: وقف وأهداف بحجم حركة اليوم (من ATR اليومي). الأنسب على M15 و M30.',
    swing: 'سوينغ: وقف أوسع وأهداف أبعد. الأنسب على H1 و H4.',
    reversal: 'يدوّر على سعر ممتد بعيد عن المتوسط عند قمة أو قاع سابق، ويعطي توصية عكس الاتجاه، ويرسم مناطق الانعكاس.',
    liquidity: 'يدوّر على سحب سيولة (كسر وهمي لقمة أو قاع) أو اختراق بشمعة قوية، ويدخل عند إعادة الاختبار.',
    roky: 'نسخة مبدئية من مدرسة ROKY: اتجاه واضح + تصحيح لمنطقة EMA + تأكيد (شمعة رفض أو سحب سيولة) + نسبة ربح/خسارة معقولة. هي نفسها زر الدخول الذهبي.'
  };

  const TOOL_HINT = {
    h: 'اضغط على السعر المطلوب على الشارت لرسم خط أفقي.',
    t: 'اضغط نقطتين على الشارت لرسم خط الترند.',
    r: 'اضغط نقطتين (زاويتين) لرسم المستطيل.',
    f: 'اضغط نقطتين (القاع والقمة أو العكس) لرسم فيبوناتشي.'
  };

  /* ===== الإعدادات ===== */
  const S = { src: 'yahoo', every: 15, ema: true, drawRec: true, alerts: true, sym: 'XAUUSD' };
  try {
    const s = JSON.parse(localStorage.getItem('rani_settings') || '{}');
    Object.keys(S).forEach(k => { if (s[k] !== undefined) S[k] = s[k]; });
  } catch (e) {}
  function saveS() {
    try { localStorage.setItem('rani_settings', JSON.stringify(S)); } catch (e) {}
  }

  let tf = 'M5';
  let symbol = 'XAUUSD';
  let candles = [];
  let liqOn = false;
  let lastRes = null;
  let sigRes = null;
  let sheetRes = null;
  let pillRec = null;
  let log = [];
  let tickTimer = 0;

  try {
    log = JSON.parse(localStorage.getItem('rani_log') || '[]');
    if (!Array.isArray(log)) log = [];
  } catch (e) { log = []; }

  function saveLog() {
    try { localStorage.setItem('rani_log', JSON.stringify(log.slice(0, 50))); } catch (e) {}
  }

  /* ===== رسالة صغيرة + تنبيه صوتي ===== */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function beep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const a = new AC();
      const o = a.createOscillator();
      const g = a.createGain();
      o.frequency.value = 880;
      g.gain.value = 0.15;
      o.connect(g);
      g.connect(a.destination);
      o.start();
      setTimeout(() => { try { o.stop(); a.close(); } catch (e) {} }, 400);
    } catch (e) {}
  }

  function alertNow(msg, force) {
    toast('🔔 ' + msg);
    if (S.alerts || force) {
      beep();
      try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
    }
  }

  function updateBell() {
    $('bellDot').classList.toggle('on', !!S.alerts);
  }

  /* ===== التنقل بين الشاشات ===== */
  function showView(id) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    $(id).classList.add('active');
    $('navHome').classList.toggle('on', id === 'viewChart');
    $('navSignals').classList.toggle('on', id === 'viewMonitor');
    if (id === 'viewChart') RChart.resize();
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  $('navHome').addEventListener('click', () => showView('viewChart'));
  $('navSignals').addEventListener('click', () => showView('viewMonitor'));

  /* ===== تحديث الواجهة بعد وصول بيانات ===== */
  function updateHeader() {
    if (!candles.length) return;
    const last = candles[candles.length - 1];
    $('livePrice').textContent = f(last.c);
    const ds = Data.dayStats();
    const ch = $('liveChange');
    if (ds && ds.prevClose) {
      const d = last.c - ds.prevClose;
      const p = d / ds.prevClose * 100;
      ch.textContent = (d >= 0 ? '+' : '') + f(d) + ' (' + (d >= 0 ? '+' : '') + p.toFixed(2) + '%) ' + (d >= 0 ? '▲' : '▼');
      ch.className = d >= 0 ? 'up' : 'down';
      $('dayHigh').textContent = f(Math.max(ds.todayHigh, last.c));
      $('dayLow').textContent = f(Math.min(ds.todayLow, last.c));
    } else {
      ch.textContent = '--';
      ch.className = '';
    }
    $('srcName').textContent = Data.sourceName(tf);
    $('updTime').textContent = Util.hhmm(Date.now());
  }

  function updateStats() {
    const ds = Data.dayStats();
    if (ds) {
      $('statTodayHigh').textContent = f(ds.todayHigh);
      $('statTodayLow').textContent = f(ds.todayLow);
      $('statYHigh').textContent = f(ds.yHigh);
      $('statYLow').textContent = f(ds.yLow);
      $('statDailyAtr').textContent = f(ds.dailyAtr);
    }
    if (candles.length > 20) $('statAtr').textContent = f(Util.lastAtr(candles, 14));
  }

  function updateSummary() {
    const s = Engine.summary(log);
    $('sumTotal').textContent = s.total;
    $('sumOpen').textContent = s.open;
    $('sumWin').textContent = s.wins;
    $('sumLoss').textContent = s.losses;
    $('sumRate').textContent = s.rate === null ? '--' : s.rate + '%';
  }

  function updateOffsetInfo() {
    const o = Data.offsetInfo();
    $('offsetInfo').textContent = 'الفرق الحالي: ' + (o.value >= 0 ? '+' : '') + f(o.value) + (o.active ? ' (مفعّل)' : '');
  }

  function applyLiq() {
    RChart.setLayer('liq', liqOn ? Engine.liquidity(candles, Data.dayStats()) : []);
  }

  /* ===== شريط حالة التوصية فوق الشارت ===== */
  function updatePill() {
    const el = $('pill');
    if (!candles.length) { el.classList.add('hidden'); return; }
    const rec = Engine.pickPillRec(log.filter(r => (r.symbolKey || 'XAUUSD') === symbol));
    if (!rec) { pillRec = null; el.classList.add('hidden'); return; }
    pillRec = rec;
    const price = candles[candles.length - 1].c;
    const p = Engine.pillInfo(rec, price);
    let h = '<div class="pl1"><span class="badge ' + (rec.side === 'buy' ? 'buy' : 'sell') + '">' +
      (rec.side === 'buy' ? 'شراء' : 'بيع') + '</span><b>' + p.text + '</b><span class="pc">' + p.sub + '</span></div>';
    h += '<div class="track">';
    p.dots.forEach(d => { h += '<i class="dot ' + d.kind + '" style="left:' + d.x.toFixed(1) + '%"></i>'; });
    h += '<i class="dot now" style="left:' + p.now.toFixed(1) + '%"></i></div>';
    el.innerHTML = h;
    el.className = p.cls;
  }

  /* ===== بطاقة الإشارة ===== */
  function showSig(res) {
    sigRes = res;
    if (!res || res.side === 'wait') {
      $('sigFull').classList.add('hidden');
      $('sigEmpty').classList.remove('hidden');
      $('sigEmpty').textContent = res
        ? 'لا توصية حالياً (' + res.modeLabel + ' · ' + res.tf + '): ' + res.reasons[res.reasons.length - 1]
        : 'اضغط على أحد أزرار التحليل أو الزر الذهبي بالأسفل لتظهر التوصية هنا.';
      return;
    }
    const buy = res.side === 'buy';
    $('sigEmpty').classList.add('hidden');
    $('sigFull').classList.remove('hidden');
    const col = res.grade === 'A' ? '#00e676' : (res.grade === 'B' ? '#f5c542' : '#ff7043');
    $('sigGauge').style.background = 'conic-gradient(' + col + ' ' + Math.round(res.gradeScore * 3.6) + 'deg, #222 0deg)';
    $('sigScore').textContent = res.gradeScore + '%';
    $('sigBadge').textContent = buy ? 'إشارة شراء' : 'إشارة بيع';
    $('sigBadge').className = 'sigBadge ' + (buy ? 'buy' : 'sell');
    $('sigConf').textContent = 'ثقة ' + (res.grade === 'A' ? 'عالية' : (res.grade === 'B' ? 'متوسطة' : 'منخفضة')) + ' · ' + res.grade;
    $('sigType').textContent = res.orderName + ' · ' + res.tf + ' · ' + res.modeLabel;
    $('sigTrend').textContent = res.trendText + (res.score >= 2 ? ' ▲' : (res.score <= -2 ? ' ▼' : ''));
    $('sigRR').textContent = '1 : ' + res.rr2;
    $('sigSL').textContent = f(res.sl);
    $('sigEntry').textContent = f(res.entry);
    for (let i = 0; i < 4; i++) $('tp' + (i + 1)).textContent = f(res.tps[i]);
    $('sigNote').textContent = 'التحليل: ' + res.trendText + '، ' +
      (res.isMarket ? 'دخول فوري على السعر الحالي' : 'أمر معلّق بانتظار وصول السعر للمنطقة ' + f(res.entryLow) + ' - ' + f(res.entryHigh)) +
      '. قوة الإعداد تقدير من قواعد التطبيق، وليست احتمال ربح.';
    updateSigProgress();
  }

  function updateSigProgress() {
    if (!sigRes || sigRes.side === 'wait' || !candles.length) return;
    const price = candles[candles.length - 1].c;
    const dir = sigRes.side === 'buy' ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const span = Math.abs(sigRes.tps[i] - sigRes.entry) || 1;
      const frac = Math.max(0, Math.min(1, (price - sigRes.entry) * dir / span));
      $('tpb' + (i + 1)).style.width = Math.round(frac * 100) + '%';
    }
  }

  /* ===== تتبع حالة التوصيات + التنبيهات ===== */
  function notifyChange(r, prev) {
    let msg = null;
    if (prev.s === 'pending' && r.state === 'active') msg = 'السعر وصل لمنطقة الدخول (' + (r.side === 'buy' ? 'شراء' : 'بيع') + ')';
    else if (r.state === 'stopped') msg = 'توصية ' + (r.side === 'buy' ? 'الشراء' : 'البيع') + ' ضربت وقف الخسارة';
    else if (r.best > prev.b) msg = 'توصية ' + (r.side === 'buy' ? 'الشراء' : 'البيع') + ' حققت الهدف ' + r.best;
    else if (r.state === 'missed') msg = 'فاتت الفرصة: السعر ابتعد عن منطقة الدخول بدون تصحيح';
    if (!msg) return;
    const entryAlert = prev.s === 'pending' && r.state === 'active' && r.alertEntry;
    if (S.alerts || entryAlert) alertNow(msg, entryAlert);
  }

  function evalLog() {
    let changed = false;
    log.forEach(r => {
      if (r.closed) return;
      if ((r.symbolKey || 'XAUUSD') !== symbol) return;
      const prev = { s: r.state, b: r.best };
      const arr = Data.cached(r.tf);
      if (Engine.evaluate(r, arr)) {
        changed = true;
        notifyChange(r, prev);
      }
    });
    if (changed) saveLog();
    renderLog();
  }

  function onData() {
    updateHeader();
    updateStats();
    updateOffsetInfo();
    applyLiq();
    evalLog();
    updatePill();
    updateSigProgress();
  }

  /* ===== جلب البيانات ===== */
  async function load(silent) {
    const myTf = tf;
    try {
      const arr = await Data.fetchCandles(myTf);
      if (myTf !== tf) return;
      candles = arr;
      RChart.setData(arr);
      onData();
    } catch (e) {
      if (myTf !== tf) return;
      if (!silent) {
        $('srcName').textContent = 'تعذّر جلب البيانات، تأكد من الإنترنت';
        toast('تعذّر جلب الأسعار');
      }
    }
  }

  async function loadDaily() {
    try {
      await Data.fetchDaily();
      onData();
    } catch (e) {}
  }

  function startTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(() => load(true), Math.max(3, S.every) * 1000);
  }

  /* ===== الفريمات ===== */
  function setActiveTf() {
    document.querySelectorAll('.tf').forEach(b => {
      b.classList.toggle('active', b.dataset.tf === tf);
    });
  }

  document.querySelectorAll('.tf').forEach(btn => {
    btn.addEventListener('click', () => {
      tf = btn.dataset.tf;
      setActiveTf();
      candles = [];
      RChart.setTF(tf, Data.TF[tf].sec);
      RChart.setLayer('trade', []);
      load(false);
    });
  });

  /* ===== اختيار الأصل (ذهب / بيتكوين / ناسداك / داو جونز) ===== */
  function setActiveSym() {
    document.querySelectorAll('.symbtn').forEach(b => {
      b.classList.toggle('active', b.dataset.sym === symbol);
    });
  }
  function applySymbolUI() {
    const info = Data.symbolInfo(symbol);
    $('pcSym').textContent = info.label;
    $('pcName').textContent = info.name;
    $('pcIcon').textContent = info.icon;
    RChart.setSymbolLabel(info.label);
  }
  document.querySelectorAll('.symbtn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.sym === symbol) return;
      symbol = btn.dataset.sym;
      S.sym = symbol;
      saveS();
      setActiveSym();
      Data.setSymbol(symbol);
      applySymbolUI();
      candles = Data.cached(tf);
      RChart.setTF(tf, Data.TF[tf].sec);
      RChart.setData(candles);
      RChart.setLayer('trade', []);
      showSig(null);
      $('liveChange').textContent = '--';
      $('liveChange').className = '';
      if (candles.length) onData(); else { $('livePrice').textContent = '--'; $('srcName').textContent = 'جاري التحميل...'; }
      load(false);
      loadDaily();
      toast('تم التبديل إلى ' + Data.symbolInfo(symbol).label);
    });
  });

  /* ===== أدوات الشارت ===== */
  $('btnZoomIn').addEventListener('click', () => RChart.zoom(1.25));
  $('btnZoomOut').addEventListener('click', () => RChart.zoom(0.8));
  $('btnLatest').addEventListener('click', () => RChart.latest());

  $('btnFull').addEventListener('click', () => {
    const w = $('chartWrap');
    w.classList.toggle('full');
    $('btnFull').textContent = w.classList.contains('full') ? '⛶ تصغير' : '⛶ تكبير';
    RChart.resize();
  });

  function setLiq(on) {
    liqOn = on;
    $('btnLiq').classList.toggle('on', on);
    $('liqNote').classList.toggle('hidden', !on);
    applyLiq();
  }
  $('btnLiq').addEventListener('click', () => setLiq(!liqOn));

  /* ===== أدوات الرسم اليدوي ===== */
  function setToolUI(t) {
    RChart.setTool(t);
    document.querySelectorAll('.dt[data-tool]').forEach(b => {
      b.classList.toggle('on', b.dataset.tool === t);
    });
    const h = $('drawHint');
    if (t) { h.textContent = TOOL_HINT[t]; h.classList.remove('hidden'); }
    else h.classList.add('hidden');
  }

  $('btnDraw').addEventListener('click', () => {
    const open = $('drawBar').classList.contains('hidden');
    $('drawBar').classList.toggle('hidden', !open);
    $('btnDraw').classList.toggle('on', open);
    if (!open) setToolUI(null);
  });

  document.querySelectorAll('.dt[data-tool]').forEach(b => {
    b.addEventListener('click', () => {
      setToolUI(RChart.getTool() === b.dataset.tool ? null : b.dataset.tool);
    });
  });
  $('btnUndo').addEventListener('click', () => RChart.undoDraw());
  $('btnClearDraw').addEventListener('click', () => { RChart.clearDraw(); toast('تم مسح رسوماتك'); });

  RChart.onDraw(arr => {
    try { localStorage.setItem('rani_draw', JSON.stringify(arr)); } catch (e) {}
  });
  try {
    RChart.setDraw(JSON.parse(localStorage.getItem('rani_draw') || '[]'));
  } catch (e) {}

  /* ===== أنماط التحليل ===== */
  function showHint() {
    $('modeHint').textContent = MODE_HINT[$('modeSelect').value] || '';
  }
  $('modeSelect').addEventListener('change', showHint);

  /* ===== النوافذ السفلية ===== */
  function showSheet(sheetId, bgId) {
    $(sheetId).classList.remove('hidden');
    $(bgId).classList.remove('hidden');
  }
  function hideSheet(sheetId, bgId) {
    $(sheetId).classList.add('hidden');
    $(bgId).classList.add('hidden');
  }

  function sheetHtml(res) {
    let h = '';
    const meta = '<span class="hint num">' + res.tf + ' · ' + res.modeLabel + ' · ' + Util.hhmm(res.ts) + '</span>';

    if (res.side === 'wait') {
      h += '<div style="margin-bottom:8px"><span class="badge wait">لا توصية · انتظار</span>' + meta + '</div>';
      if (res.trendText) h += '<div class="kv"><span>الاتجاه</span><b>' + res.trendText + '</b></div>';
    } else {
      const buy = res.side === 'buy';
      h += '<div style="margin-bottom:8px"><span class="badge ' + (buy ? 'buy' : 'sell') + '">' +
        (buy ? 'شراء' : 'بيع') + ' · ' + res.typeText + ' (' + res.orderName + ')</span>' + meta + '</div>';
      h += '<div class="kv"><span>السعر الحالي</span><b>' + f(res.price) + '</b></div>';
      h += '<div class="kv en"><span>الدخول</span><b>' + f(res.entryLow) + ' - ' + f(res.entryHigh) + '</b></div>';
      h += '<div class="kv sl"><span>الوقف</span><b>' + f(res.sl) + ' <small>(-' + res.slPts + ' نقطة)</small></b></div>';
      for (let i = 0; i < 4; i++) {
        h += '<div class="kv tp"><span>الهدف ' + (i + 1) + '</span><b>' + f(res.tps[i]) +
          ' <small>(+' + res.tpPts[i] + ' نقطة · ' + res.tpR[i] + 'R)</small></b></div>';
      }
      h += '<div class="kv"><span>الاتجاه</span><b>' + res.trendText + '</b></div>';
      h += '<div class="orderNote">' + (res.isMarket
        ? 'دخول فوري على السعر الحالي.'
        : 'أمر معلّق: الدخول عند وصول السعر للمستوى.') + '</div>';
      h += '<div class="grade"><div class="gl"><span>قوة الإعداد: <b>' + res.grade + '</b> · ' + res.gradeText +
        '</span><span class="hint">تقدير لقوة الإعداد وليس احتمال نجاح مثبت</span></div>' +
        '<div class="gb"><i class="' + res.grade + '" style="width:' + res.gradeScore + '%"></i></div></div>';
      h += '<div class="hint">إلغاء الفكرة: إغلاق شمعة ' + res.tf + ' خلف الوقف (' + f(res.sl) + ').</div>';
    }
    h += '<ul class="reasons">' + res.reasons.map(x => '<li>' + x + '</li>').join('') + '</ul>';
    h += '<div class="hint">تحليل آلي بقواعد حسابية، وليس نصيحة مالية.</div>';
    return h;
  }

  function openSheet(res) {
    sheetRes = res;
    $('sheetBody').innerHTML = sheetHtml(res);
    showSheet('sheet', 'sheetBg');
  }
  function closeSheet() { hideSheet('sheet', 'sheetBg'); }

  $('sheetClose').addEventListener('click', closeSheet);
  $('sheetBg').addEventListener('click', closeSheet);
  $('sheetShow').addEventListener('click', () => { closeSheet(); showView('viewChart'); });

  /* ===== المشاركة ===== */
  async function copyText(t) {
    try {
      await navigator.clipboard.writeText(t);
      return true;
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {}
    return false;
  }

  async function shareNow(res) {
    if (!res) { toast('ما في توصية للمشاركة'); return; }
    const text = Engine.shareText(res);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Eng. Rani FX', text: text });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    const ok = await copyText(text);
    toast(ok ? 'تم نسخ نص التوصية ✅' : 'تعذّر النسخ');
  }
  $('sheetShare').addEventListener('click', () => shareNow(sheetRes));
  $('btnCopyTrade').addEventListener('click', () => shareNow(sigRes));
  $('btnDetails').addEventListener('click', () => { if (sigRes) openSheet(sigRes); });

  $('btnAlertEntry').addEventListener('click', () => {
    if (!sigRes || sigRes.side === 'wait') return;
    const rec = log.find(r => r.id === (sigRes.recId || 'r' + sigRes.ts));
    if (!rec) { toast('التوصية مش موجودة بالسجل'); return; }
    if (rec.closed || rec.state !== 'pending') { toast(rec.state === 'active' ? 'الصفقة مفعّلة أصلاً' : 'التوصية منتهية'); return; }
    rec.alertEntry = true;
    saveLog();
    toast('تم تفعيل تنبيه الدخول. يعمل والتطبيق مفتوح');
  });

  /* ===== تشغيل التحليل ===== */
  function runAnalysis(mode) {
    if (candles.length < 80) { toast('انتظر لحد ما تتحمل الشموع'); return; }
    const res = Engine.analyze(candles, mode, Data.dayStats(), tf, Data.symbolInfo(symbol).label);
    res.symbolKey = symbol;
    lastRes = res;

    if (mode === 'liquidity' && !liqOn) setLiq(true);

    RChart.setLayer('trade', S.drawRec ? Engine.tradeLayers(res, candles) : []);
    RChart.latest();

    if (res.side !== 'wait') {
      const dup = log.find(r => !r.closed && (r.symbolKey || 'XAUUSD') === symbol && r.side === res.side && r.tf === res.tf &&
        r.mode === res.mode && Math.abs(r.entry - res.entry) < 0.25 * res.atr);
      if (dup) {
        res.recId = dup.id;
      } else {
        const rec = Engine.makeRec(res);
        res.recId = rec.id;
        log.unshift(rec);
        saveLog();
        renderLog();
        updatePill();
      }
    }
    showSig(res);
    showView('viewChart');
    openSheet(res);
  }

  $('btnGolden').addEventListener('click', () => runAnalysis('roky'));
  $('btnSmart').addEventListener('click', () => runAnalysis($('modeSelect').value));
  $('navGo').addEventListener('click', () => runAnalysis($('modeSelect').value));
  $('navAnalysis').addEventListener('click', () => {
    if (lastRes) { showView('viewChart'); openSheet(lastRes); }
    else toast('اضغط على زر التحليل أول');
  });

  $('btnClear').addEventListener('click', () => {
    RChart.setLayer('trade', []);
  });

  $('pill').addEventListener('click', () => { if (pillRec) openSheet(pillRec); });

  /* ===== سجل التوصيات ===== */
  function renderLog() {
    updateSummary();
    const box = $('logList');
    if (!log.length) {
      box.innerHTML = '<div class="hint">ما في توصيات بعد. اضغط زر التحليل بالشاشة الرئيسية.</div>';
      return;
    }
    box.innerHTML = log.map(r => {
      const st = Engine.statusLabel(r);
      const buy = r.side === 'buy';
      return '<div class="logItem">' +
        '<div class="logHead"><span><span class="badge ' + (buy ? 'buy' : 'sell') +
        '" style="font-size:12px;padding:3px 9px">' + (buy ? 'شراء' : 'بيع') + ' · ' + r.orderName +
        '</span> <span class="hint">' + r.tf + ' · ' + r.modeLabel + ' · ' + r.grade + '</span></span>' +
        '<button class="del" data-id="' + r.id + '">🗑</button></div>' +
        '<div class="hint num">' + Util.stamp(r.ts) + '</div>' +
        '<div>الدخول: <span class="num">' + f(r.entryLow) + ' - ' + f(r.entryHigh) + '</span></div>' +
        '<div>الوقف: <span class="num">' + f(r.sl) + '</span></div>' +
        '<div>الأهداف: <span class="num">' + r.tps.map(f).join(' / ') + '</span></div>' +
        '<div class="st ' + st.cls + '">' + st.text + '</div></div>';
    }).join('');
  }

  $('logList').addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('.del') : null;
    if (!b) return;
    const id = b.getAttribute('data-id');
    log = log.filter(r => r.id !== id);
    saveLog();
    renderLog();
    updatePill();
  });

  $('btnClearLog').addEventListener('click', () => {
    log = [];
    saveLog();
    renderLog();
    updatePill();
    toast('تم مسح السجل');
  });

  /* ===== ضبط فرق المنصة ===== */
  function afterOffsetChange() {
    candles = Data.cached(tf);
    RChart.setData(candles);
    RChart.setLayer('trade', []);
    lastRes = null;
    showSig(null);
    onData();
  }

  $('btnOffset').addEventListener('click', () => {
    const v = parseFloat($('platformPrice').value);
    if (!isFinite(v) || v <= 0) { toast('اكتب سعر منصتك الحالي'); return; }
    const off = Data.setOffset(v, tf);
    if (off === null) { toast('تعذّر الضبط، تأكد من السعر'); return; }
    afterOffsetChange();
    toast('تم ضبط الفرق: ' + (off >= 0 ? '+' : '') + f(off));
  });

  $('btnOffsetReset').addEventListener('click', () => {
    Data.clearOffset();
    afterOffsetChange();
    toast('تم إلغاء الضبط');
  });

  /* ===== الإعدادات ===== */
  function openSettings() {
    $('setSrc').value = S.src;
    $('setEvery').value = String(S.every);
    $('setEma').checked = !!S.ema;
    $('setDraw').checked = !!S.drawRec;
    $('setAlert').checked = !!S.alerts;
    try {
      $('setAiKey').value = localStorage.getItem(AI_KEY) || '';
      $('setAiModel').value = localStorage.getItem(AI_MODEL) || 'claude-sonnet-5-5';
      $('setFb').value = localStorage.getItem(FB_KEY) || '';
    } catch (e) {}
    updatePinStatus();
    showSheet('setSheet', 'setBg');
  }
  $('btnSettings').addEventListener('click', openSettings);
  $('navSettings').addEventListener('click', openSettings);
  $('setClose').addEventListener('click', () => hideSheet('setSheet', 'setBg'));
  $('setBg').addEventListener('click', () => hideSheet('setSheet', 'setBg'));

  $('btnBell').addEventListener('click', () => {
    S.alerts = !S.alerts;
    saveS();
    updateBell();
    toast(S.alerts ? 'تم تشغيل التنبيهات (صوت واهتزاز)' : 'تم إيقاف التنبيهات');
  });

  $('setSrc').addEventListener('change', () => {
    S.src = $('setSrc').value;
    saveS();
    Data.setPref(S.src);
    candles = [];
    RChart.setTF(tf, Data.TF[tf].sec);
    RChart.setLayer('trade', []);
    load(false);
    loadDaily();
    toast('تم تغيير المصدر');
  });
  $('setEvery').addEventListener('change', () => {
    S.every = parseInt($('setEvery').value, 10) || 15;
    saveS();
    startTick();
  });
  $('setEma').addEventListener('change', () => {
    S.ema = $('setEma').checked;
    saveS();
    RChart.setOpt('ema', S.ema);
  });
  $('setDraw').addEventListener('change', () => {
    S.drawRec = $('setDraw').checked;
    saveS();
    if (!S.drawRec) RChart.setLayer('trade', []);
  });
  $('setAiKey').addEventListener('change', () => {
    try { localStorage.setItem(AI_KEY, $('setAiKey').value.trim()); } catch (e) {}
    toast('تم حفظ المفتاح');
  });
  $('setAiModel').addEventListener('change', () => {
    try { localStorage.setItem(AI_MODEL, $('setAiModel').value); } catch (e) {}
  });
  $('setAlert').addEventListener('change', () => {
    S.alerts = $('setAlert').checked;
    saveS();
    updateBell();
  });


  /* ===== قفل التطبيق بالرمز السري ===== */
  const PIN_KEY = 'rani_pin';
  const PINLEN_KEY = 'rani_pinlen';
  let entered = '';
  let wrongCount = 0;
  let lockUntil = 0;
  let hiddenAt = 0;

  async function sha(s) {
    try {
      if (window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined') {
        const b = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('rani:' + s));
        return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    let h = 5381;
    const t = 'rani:' + s;
    for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    return 'x' + h;
  }

  function pinIsSet() {
    try { return !!localStorage.getItem(PIN_KEY); } catch (e) { return false; }
  }
  function pinLen() {
    try { return parseInt(localStorage.getItem(PINLEN_KEY) || '4', 10) || 4; } catch (e) { return 4; }
  }
  function renderDots() {
    let h = '';
    for (let i = 0; i < pinLen(); i++) h += '<i class="' + (i < entered.length ? 'on' : '') + '"></i>';
    $('lockDots').innerHTML = h;
  }
  function showLock() {
    if (!pinIsSet()) return;
    entered = '';
    renderDots();
    $('lockMsg').textContent = 'أدخل الرمز السري';
    $('lockScreen').classList.remove('hidden');
  }
  function hideLock() { $('lockScreen').classList.add('hidden'); }

  async function submitPin() {
    const left = Math.ceil((lockUntil - Date.now()) / 1000);
    if (left > 0) { $('lockMsg').textContent = 'محاولات كتير غلط. جرّب بعد ' + left + ' ثانية'; entered = ''; renderDots(); return; }
    const ok = (await sha(entered)) === localStorage.getItem(PIN_KEY);
    if (ok) {
      wrongCount = 0;
      hideLock();
      entered = '';
      return;
    }
    wrongCount++;
    entered = '';
    renderDots();
    if (wrongCount >= 5) {
      wrongCount = 0;
      lockUntil = Date.now() + 30000;
      $('lockMsg').textContent = 'محاولات كتير غلط. جرّب بعد 30 ثانية';
    } else {
      $('lockMsg').textContent = 'الرمز غلط. باقي ' + (5 - wrongCount) + ' محاولات';
    }
    try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {}
  }

  document.querySelectorAll('.key').forEach(b => {
    b.addEventListener('click', () => {
      const k = b.dataset.k;
      if (k === 'del') entered = entered.slice(0, -1);
      else if (entered.length < pinLen()) entered += k;
      renderDots();
      if (entered.length >= pinLen()) submitPin();
    });
  });

  function updatePinStatus() {
    $('pinStatus').textContent = pinIsSet()
      ? 'القفل مفعّل (' + pinLen() + ' أرقام). بيقفل التطبيق تلقائياً بعد دقيقة من الخروج منه. إذا نسيت الرمز لازم تحذف التطبيق وتثبّته من جديد.'
      : 'القفل غير مفعّل. هالرمز بيمنع الفضول عن تطبيقك، وما هو نظام ترخيص للمشتركين.';
  }

  $('btnSavePin').addEventListener('click', async () => {
    const v = $('setPin').value.trim();
    if (!/^\d{4,6}$/.test(v)) { toast('الرمز لازم يكون من 4 إلى 6 أرقام'); return; }
    try {
      localStorage.setItem(PIN_KEY, await sha(v));
      localStorage.setItem(PINLEN_KEY, String(v.length));
    } catch (e) { toast('تعذّر الحفظ'); return; }
    $('setPin').value = '';
    updatePinStatus();
    toast('تم حفظ رمز القفل 🔒');
  });
  $('btnRemovePin').addEventListener('click', () => {
    try { localStorage.removeItem(PIN_KEY); localStorage.removeItem(PINLEN_KEY); } catch (e) {}
    updatePinStatus();
    toast('تم إلغاء القفل');
  });

  /* ===== توصية الذكاء الاصطناعي (Claude) ===== */
  const AI_KEY = 'rani_ai_key';
  const AI_MODEL = 'rani_ai_model';
  let aiText = '';

  const AI_SYSTEM =
    'أنت محلل فني محترف للذهب (XAUUSD). ستستلم بيانات سعر وشموع ونتيجة محرك قواعد حسابية. ' +
    'اكتب بالعربية الواضحة وباختصار (أقل من 170 كلمة) بهذا الترتيب: ' +
    '1) الاتجاه المرجّح (صاعد/هابط/محايد) ودرجة الثقة (منخفضة/متوسطة/عالية) مع السبب بجملة. ' +
    '2) هل توافق على إعداد المحرك؟ إذا نعم أكّد الدخول والوقف والأهداف، وإذا لا اقترح بدائل بنفس مقياس الأسعار المعطى. إذا ما في إعداد من المحرك اقترح مناطق مراقبة فقط. ' +
    '3) أهم المخاطر وشرط إلغاء الفكرة. ' +
    '4) سطر أخير يبدأ بكلمة "الخلاصة:". ' +
    'ممنوع وعود بالربح أو نسب نجاح مؤكدة. استعمل فقط الأرقام الموجودة بالبيانات. إذا البيانات غير كافية قل ذلك صراحة.';

  function fetchT(url, opt, ms) {
    return Promise.race([
      fetch(url, opt),
      new Promise((_, rej) => setTimeout(() => rej(new Error('انتهت المهلة، تأكد من الإنترنت')), ms || 45000))
    ]);
  }

  function aiPayload(res) {
    const last = candles[candles.length - 1];
    const closes = candles.map(c => c.c);
    const E20 = Util.ema(closes, 20), E50 = Util.ema(closes, 50);
    const ds = Data.dayStats();
    const off = Data.offsetInfo();
    const eng = res.side === 'wait'
      ? { side: 'none', notes: res.reasons.slice(-3) }
      : {
          side: res.side, order: res.orderName, entry_zone: [res.entryLow, res.entryHigh], stop_loss: res.sl,
          targets: res.tps, rr_to_tp2: res.rr2, grade: res.grade, trend: res.trendText
        };
    return {
      symbol: 'XAUUSD', price_source: 'GC=F futures' + (off.active ? ' adjusted to the user broker price' : ''),
      timeframe: tf, price: last.c, atr14: Util.r2(Util.lastAtr(candles, 14)),
      ema20: Util.r2(E20[E20.length - 1]), ema50: Util.r2(E50[E50.length - 1]),
      day: ds ? { high: ds.todayHigh, low: ds.todayLow, prev_high: ds.yHigh, prev_low: ds.yLow, daily_atr: Util.r2(ds.dailyAtr) } : null,
      engine: eng,
      last_40_candles_hhmm_o_h_l_c: candles.slice(-40).map(k => [Util.hhmm(k.t), k.o, k.h, k.l, k.c])
    };
  }

  async function runAI() {
    const key = (localStorage.getItem(AI_KEY) || '').trim();
    if (!key) { toast('أدخل مفتاح Anthropic من الإعدادات أول'); openSettings(); return; }
    if (candles.length < 80) { toast('انتظر لحد ما تتحمل الشموع'); return; }
    const model = localStorage.getItem(AI_MODEL) || 'claude-sonnet-5-5';
    const res = Engine.analyze(candles, $('modeSelect').value, Data.dayStats(), tf);
    aiText = '';
    $('aiBody').textContent = '⏳ جاري التحليل بالذكاء الاصطناعي...';
    showSheet('aiSheet', 'aiBg');
    try {
      const r = await fetchT('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: model, max_tokens: 800, system: AI_SYSTEM,
          messages: [{ role: 'user', content: 'البيانات (JSON):\n' + JSON.stringify(aiPayload(res)) }]
        })
      }, 60000);
      let j = null;
      try { j = await r.json(); } catch (e) {}
      if (!r.ok) {
        let m = (j && j.error && j.error.message) ? j.error.message : ('HTTP ' + r.status);
        if (r.status === 401) m = 'المفتاح غير صحيح. تأكد منه بالإعدادات.';
        else if (r.status === 429) m = 'تجاوزت الحد المسموح مؤقتاً. جرّب بعد شوي.';
        throw new Error(m);
      }
      const text = ((j && j.content) || []).map(b => (b.type === 'text' ? b.text : '')).join('\n').trim();
      if (!text) throw new Error('ما وصل رد من الذكاء الاصطناعي');
      aiText = text;
      $('aiBody').textContent = text;
    } catch (e) {
      aiText = '';
      $('aiBody').textContent = '⚠️ ' + (e && e.message ? e.message : e);
    }
  }

  $('btnAI').addEventListener('click', runAI);
  $('aiRetry').addEventListener('click', runAI);
  $('aiClose').addEventListener('click', () => hideSheet('aiSheet', 'aiBg'));
  $('aiBg').addEventListener('click', () => hideSheet('aiSheet', 'aiBg'));
  $('aiCopy').addEventListener('click', async () => {
    if (!aiText) { toast('ما في نص لنسخه'); return; }
    const ok = await copyText('Eng. Rani FX · رأي AI (' + tf + ')\n' + aiText);
    toast(ok ? 'تم النسخ ✅' : 'تعذّر النسخ');
  });

  /* ===== عدّ الأجهزة المتصلة (Firebase Realtime Database) ===== */
  const FB_KEY = 'rani_fb';
  let devId = '';
  try {
    devId = localStorage.getItem('rani_dev') || '';
    if (!devId) {
      devId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem('rani_dev', devId);
    }
  } catch (e) { devId = 'd' + Math.random().toString(36).slice(2, 10); }

  function fbBase() {
    let u = '';
    try { u = (localStorage.getItem(FB_KEY) || '').trim(); } catch (e) {}
    u = u.replace(/\.json$/, '').replace(/\/+$/, '');
    return /^https:\/\/[^\s]+$/.test(u) ? u : '';
  }

  function devShow(n, label, hint) {
    $('devCount').textContent = n;
    $('devLbl').textContent = label;
    if (hint) $('devHint').textContent = hint;
    $('devStatus').textContent = hint || label;
    const chip = $('devChip');
    if (n === '--') chip.classList.add('hidden');
    else { chip.classList.remove('hidden'); chip.textContent = '👥 ' + n; }
  }

  async function pingDevices() {
    const base = fbBase();
    if (!base) { devShow('--', 'غير مفعّل', 'العدّ بيحتاج قاعدة بيانات مجانية (Firebase). فعّلها من الإعدادات.'); return; }
    try {
      const put = await fetchT(base + '/devices/' + devId + '.json', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ t: Date.now(), v: '3.1' })
      }, 15000);
      if (!put.ok) throw new Error(put.status === 401 || put.status === 403 ? 'قواعد قاعدة البيانات ما بتسمح بالكتابة' : 'HTTP ' + put.status);
      const get = await fetchT(base + '/devices.json', {}, 15000);
      if (!get.ok) throw new Error(get.status === 401 || get.status === 403 ? 'قواعد قاعدة البيانات ما بتسمح بالقراءة' : 'HTTP ' + get.status);
      const j = await get.json();
      let n = 0;
      const now = Date.now();
      if (j) Object.keys(j).forEach(k => { if (j[k] && now - j[k].t < 150000) n++; });
      devShow(String(n), 'جهاز متصل الآن (يشمل جهازك)', 'آخر تحديث للعدّ: ' + Util.hhmm(Date.now()));
    } catch (e) {
      devShow('--', 'تعذّر الاتصال', 'تعذّر الاتصال بقاعدة البيانات: ' + (e && e.message ? e.message : e));
    }
  }

  $('btnSaveFb').addEventListener('click', async () => {
    const v = $('setFb').value.trim();
    try { localStorage.setItem(FB_KEY, v); } catch (e) {}
    if (!fbBase()) { devShow('--', 'غير مفعّل', v ? 'الرابط لازم يبدأ بـ https://' : 'تم إلغاء العدّ.'); return; }
    $('devStatus').textContent = 'جاري الاختبار...';
    await pingDevices();
    toast($('devCount').textContent === '--' ? 'فشل الاختبار' : 'تم تفعيل عدّ الأجهزة ✅');
  });

  /* ===== التشغيل ===== */
  showLock();
  symbol = S.sym || 'XAUUSD';
  Data.setPref(S.src);
  Data.setSymbol(symbol);
  setActiveSym();
  RChart.init($('chartCanvas'));
  applySymbolUI();
  RChart.setOpt('ema', S.ema);
  RChart.setTF(tf, Data.TF[tf].sec);
  setActiveTf();
  showHint();
  updateBell();
  renderLog();
  showSig(null);
  updateOffsetInfo();
  load(false);
  loadDaily();
  startTick();
  pingDevices();

  setInterval(loadDaily, 120000);
  setInterval(pingDevices, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (pinIsSet() && hiddenAt && Date.now() - hiddenAt > 60000) showLock();
    load(true); loadDaily(); pingDevices();
  });
})();
