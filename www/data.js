/* Eng. Rani FX - data.js : جلب الأسعار + أدوات حسابية مشتركة */

const Util = {
  fmt(x, d) {
    if (x === null || x === undefined || !isFinite(x)) return '--';
    return Number(x).toFixed(d === undefined ? 2 : d);
  },
  r2(x) { return Math.round(x * 100) / 100; },
  pad(n) { return n < 10 ? '0' + n : '' + n; },
  hhmm(ms) {
    const d = new Date(ms);
    return Util.pad(d.getHours()) + ':' + Util.pad(d.getMinutes());
  },
  ddmm(ms) {
    const d = new Date(ms);
    return Util.pad(d.getDate()) + '/' + Util.pad(d.getMonth() + 1);
  },
  stamp(ms) { return Util.ddmm(ms) + ' ' + Util.hhmm(ms); },

  /* المتوسط المتحرك الأسي EMA */
  ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let prev = sum / period;
    out[period - 1] = prev;
    const k = 2 / (period + 1);
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  },

  /* متوسط المدى الحقيقي ATR */
  atr(c, period) {
    period = period || 14;
    const out = new Array(c.length).fill(null);
    if (c.length <= period) return out;
    const tr = [c[0].h - c[0].l];
    for (let i = 1; i < c.length; i++) {
      tr.push(Math.max(
        c[i].h - c[i].l,
        Math.abs(c[i].h - c[i - 1].c),
        Math.abs(c[i].l - c[i - 1].c)
      ));
    }
    let sum = 0;
    for (let i = 1; i <= period; i++) sum += tr[i];
    let prev = sum / period;
    out[period] = prev;
    for (let i = period + 1; i < c.length; i++) {
      prev = (prev * (period - 1) + tr[i]) / period;
      out[i] = prev;
    }
    return out;
  },

  lastAtr(c, period) {
    const a = Util.atr(c, period);
    for (let i = a.length - 1; i >= 0; i--) {
      if (a[i] !== null) return a[i];
    }
    return null;
  }
};

const Data = (function () {

  const SYMBOLS = {
    XAUUSD: { yahoo: 'GC=F',   binance: 'XAUUSDT', label: 'XAUUSD',    name: 'الذهب / دولار أمريكي',      icon: '🪙' },
    BTCUSD: { yahoo: 'BTC-USD', binance: 'BTCUSDT', label: 'BTCUSD',    name: 'بيتكوين / دولار أمريكي',    icon: '₿' },
    NDX:    { yahoo: '^IXIC',  binance: null,       label: 'NASDAQ',    name: 'مؤشر ناسداك المركب',        icon: '📊' },
    DJI:    { yahoo: '^DJI',   binance: null,       label: 'DOW JONES', name: 'مؤشر داو جونز الصناعي',     icon: '🏦' }
  };

  const TF = {
    M1:  { yi: '1m',  yr: '2d',  bi: '1m',  sec: 60,   keep: 500 },
    M5:  { yi: '5m',  yr: '5d',  bi: '5m',  sec: 300,  keep: 500 },
    M15: { yi: '15m', yr: '5d',  bi: '15m', sec: 900,  keep: 450 },
    M30: { yi: '30m', yr: '1mo', bi: '30m', sec: 1800, keep: 450 },
    H1:  { yi: '60m', yr: '1mo', bi: '1h',  sec: 3600, keep: 450 },
    H4:  { yi: '60m', yr: '3mo', bi: '4h',  sec: 14400, keep: 450, agg: 4 }
  };

  const HDR = {
    'Accept': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'
  };

  function srcName(symKey, src) {
    const cfg = SYMBOLS[symKey] || SYMBOLS.XAUUSD;
    if (src === 'binance') return 'Binance · ' + cfg.binance + (symKey === 'XAUUSD' ? ' (رمز ذهب مرتبط بالدولار)' : ' (سعر مباشر)');
    const tag = symKey === 'XAUUSD' ? ' (عقود الذهب الآجلة)' : (symKey === 'BTCUSD' ? '' : ' (مؤشر)');
    return 'Yahoo Finance · ' + cfg.yahoo + tag;
  }

  const r2 = x => Math.round(x * 100) / 100;

  let pref = 'yahoo';          // المصدر المفضل: yahoo أو binance
  let curSym = 'XAUUSD';
  const state = {};            // حالة منفصلة لكل أصل (ذهب، بيتكوين، مؤشرات)
  let offsets = {};            // فرق المنصة لكل أصل، مخزّن منفصل

  function ensureState(sym) {
    if (!state[sym]) state[sym] = { raw: {}, rawSrc: {}, rawDaily: [], dailySrc: '', candleSrc: '' };
    return state[sym];
  }

  try {
    const s = localStorage.getItem('roky_offset_v2');
    if (s) offsets = JSON.parse(s) || {};
  } catch (e) { offsets = {}; }

  function saveOffset() {
    try { localStorage.setItem('roky_offset_v2', JSON.stringify(offsets)); } catch (e) {}
  }

  function order(sym) {
    const cfg = SYMBOLS[sym] || SYMBOLS.XAUUSD;
    const seq = pref === 'binance' ? ['binance', 'yahoo'] : ['yahoo', 'binance'];
    return seq.filter(s => s === 'yahoo' || (s === 'binance' && cfg.binance));
  }

  function setPref(p) { pref = (p === 'binance') ? 'binance' : 'yahoo'; }

  function setSymbol(sym) { if (SYMBOLS[sym]) curSym = sym; }
  function getSymbol() { return curSym; }
  function symbolInfo(sym) { return SYMBOLS[sym || curSym] || SYMBOLS.XAUUSD; }
  function listSymbols() { return Object.keys(SYMBOLS).map(k => Object.assign({ key: k }, SYMBOLS[k])); }

  function offsetFor(sym, src) {
    const o = offsets[sym];
    return (o && o.v && o.src === src) ? o.v : 0;
  }

  function adjWith(sym, arr, src) {
    const off = offsetFor(sym, src);
    if (!off) return arr;
    return arr.map(c => ({
      t: c.t,
      o: r2(c.o + off),
      h: r2(c.h + off),
      l: r2(c.l + off),
      c: r2(c.c + off)
    }));
  }

  function withTimeout(p, ms) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), ms);
      p.then(
        v => { clearTimeout(t); resolve(v); },
        e => { clearTimeout(t); reject(e); }
      );
    });
  }

  async function getJSON(url) {
    const r = await withTimeout(fetch(url, { headers: HDR }), 15000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  }

  async function yahooCandles(ticker, interval, range, minCount) {
    const hosts = ['query1', 'query2'];
    let lastErr = new Error('yahoo failed');
    for (const host of hosts) {
      try {
        const url = 'https://' + host + '.finance.yahoo.com/v8/finance/chart/' +
          encodeURIComponent(ticker) + '?interval=' + interval + '&range=' + range +
          '&includePrePost=true';
        const j = await getJSON(url);
        const res = j.chart && j.chart.result && j.chart.result[0];
        if (!res || !res.timestamp) throw new Error('no data');
        const q = res.indicators.quote[0];
        const out = [];
        for (let i = 0; i < res.timestamp.length; i++) {
          const o = q.open[i], hi = q.high[i], lo = q.low[i], cl = q.close[i];
          if (o === null || hi === null || lo === null || cl === null ||
              o === undefined || hi === undefined || lo === undefined || cl === undefined) continue;
          out.push({ t: res.timestamp[i] * 1000, o: r2(o), h: r2(hi), l: r2(lo), c: r2(cl) });
        }
        if (out.length < minCount) throw new Error('few candles');
        return out;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }

  async function binanceCandles(ticker, interval, limit) {
    const hosts = ['https://data-api.binance.vision', 'https://api.binance.com'];
    let lastErr = new Error('binance failed');
    for (const host of hosts) {
      try {
        const url = host + '/api/v3/klines?symbol=' + ticker + '&interval=' + interval + '&limit=' + limit;
        const j = await getJSON(url);
        if (!Array.isArray(j) || j.length < 5) throw new Error('no data');
        return j.map(k => ({
          t: k[0], o: r2(+k[1]), h: r2(+k[2]), l: r2(+k[3]), c: r2(+k[4])
        }));
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }

  /* تجميع شموع الساعة إلى شموع 4 ساعات (Yahoo ما عنده H4 جاهز) */
  function resample(arr, hours) {
    const ms = hours * 3600000;
    const out = [];
    let cur = null;
    for (const c of arr) {
      const k = Math.floor(c.t / ms) * ms;
      if (!cur || cur.t !== k) {
        if (cur) out.push(cur);
        cur = { t: k, o: c.o, h: c.h, l: c.l, c: c.c };
      } else {
        if (c.h > cur.h) cur.h = c.h;
        if (c.l < cur.l) cur.l = c.l;
        cur.c = c.c;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  /* جلب شموع فريم معين، بيرجع الشموع بعد تطبيق فرق المنصة */
  async function fetchCandles(tf) {
    const cfg = TF[tf];
    const sym = curSym;
    const cfgSym = SYMBOLS[sym];
    const st = ensureState(sym);
    let arr = null, used = '', err = null;
    for (const s of order(sym)) {
      try {
        arr = (s === 'yahoo')
          ? await yahooCandles(cfgSym.yahoo, cfg.yi, cfg.yr, 20)
          : await binanceCandles(cfgSym.binance, cfg.bi, 500);
        if (s === 'yahoo' && cfg.agg) arr = resample(arr, cfg.agg);
        used = s;
        break;
      } catch (e) {
        err = e;
      }
    }
    if (!arr) throw (err || new Error('no data'));
    arr = arr.slice(-cfg.keep);
    st.raw[tf] = arr;
    st.rawSrc[tf] = used;
    st.candleSrc = used;
    return adjWith(sym, arr, used);
  }

  /* جلب الشموع اليومية (لقمة وقاع اليوم وأمس) */
  async function fetchDaily() {
    const sym = curSym;
    const cfgSym = SYMBOLS[sym];
    const st = ensureState(sym);
    let arr = null, used = '', err = null;
    for (const s of order(sym)) {
      try {
        arr = (s === 'yahoo')
          ? await yahooCandles(cfgSym.yahoo, '1d', '1mo', 5)
          : await binanceCandles(cfgSym.binance, '1d', 30);
        used = s;
        break;
      } catch (e) {
        err = e;
      }
    }
    if (!arr) throw (err || new Error('no daily'));
    st.rawDaily = arr.slice(-25);
    st.dailySrc = used;
    return true;
  }

  function dayStats() {
    const sym = curSym;
    const st = ensureState(sym);
    const d = adjWith(sym, st.rawDaily, st.dailySrc);
    const n = d.length;
    if (n < 2) return null;
    const today = d[n - 1], y = d[n - 2];
    return {
      todayHigh: today.h,
      todayLow: today.l,
      yHigh: y.h,
      yLow: y.l,
      prevClose: y.c,
      dailyAtr: Util.lastAtr(d, 14)
    };
  }

  function cached(tf) {
    const sym = curSym;
    const st = ensureState(sym);
    return st.raw[tf] ? adjWith(sym, st.raw[tf], st.rawSrc[tf]) : [];
  }

  function sourceName(tf) {
    const sym = curSym;
    const st = ensureState(sym);
    return srcName(sym, st.rawSrc[tf] || st.candleSrc);
  }

  /* ضبط فرق المنصة: سعر منصتك - سعر الشارت (منفصل لكل أصل) */
  function setOffset(price, tf) {
    const sym = curSym;
    const st = ensureState(sym);
    const a = st.raw[tf];
    if (!a || !a.length) return null;
    const last = a[a.length - 1].c;
    const off = r2(price - last);
    const cap = Math.max(300, Math.abs(last) * 0.08);
    if (!isFinite(off) || Math.abs(off) > cap) return null;
    offsets[sym] = { v: off, src: st.rawSrc[tf] };
    saveOffset();
    return off;
  }

  function clearOffset() {
    delete offsets[curSym];
    saveOffset();
  }

  function offsetInfo() {
    const sym = curSym;
    const st = ensureState(sym);
    const o = offsets[sym];
    return { value: o ? o.v : 0, active: !!o && o.v !== 0 && o.src === st.candleSrc };
  }

  return {
    TF, fetchCandles, fetchDaily, dayStats, cached, sourceName, setOffset, clearOffset, offsetInfo, setPref,
    setSymbol, getSymbol, symbolInfo, listSymbols
  };
})();
