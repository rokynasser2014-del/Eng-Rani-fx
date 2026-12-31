/* Eng. Rani FX - engine.js : محرك التحليل (قواعد حسابية بدون ذكاء اصطناعي) */

const Engine = (function () {

  const r2 = x => Math.round(x * 100) / 100;
  const f2 = x => Util.fmt(x, 2);
  const BRAND = 'Eng. Rani FX';

  /* إعدادات كل نمط تحليل
     k: حساسية القمم والقيعان | slMin/slMax: حدود الوقف (بوحدة u)
     tp: مسافة الأهداف الأربعة (بوحدة u) | unitDaily: جزء من ATR اليومي يدخل بوحدة القياس */
  const MODES = {
    full:      { label: 'شامل',            k: 3, slMin: 1.0, slMax: 2.5, tp: [1.0, 1.8, 2.6, 3.6], unitDaily: 0,    zone: 'band' },
    scalp:     { label: 'سكالب',           k: 2, slMin: 0.8, slMax: 1.6, tp: [0.7, 1.2, 1.8, 2.5], unitDaily: 0,    zone: 'e20' },
    daily:     { label: 'يومي',            k: 4, slMin: 1.0, slMax: 2.2, tp: [0.8, 1.4, 2.0, 2.8], unitDaily: 0.25, zone: 'band' },
    swing:     { label: 'سوينغ',           k: 5, slMin: 1.0, slMax: 2.0, tp: [1.0, 2.0, 3.0, 4.5], unitDaily: 0.4,  zone: 'band' },
    reversal:  { label: 'مناطق انعكاس',    k: 3, slMin: 0.8, slMax: 2.0, tp: [1.0, 1.8, 2.6, 3.6], unitDaily: 0,    zone: 'band' },
    liquidity: { label: 'سيولة واختراقات', k: 3, slMin: 0.8, slMax: 2.0, tp: [1.0, 1.8, 2.6, 3.6], unitDaily: 0,    zone: 'band' },
    roky:      { label: 'مدرسة ROKY',      k: 3, slMin: 0.8, slMax: 1.3, tp: [1.2, 2.2, 3.2, 4.5], unitDaily: 0,    zone: 'band' }
  };

  /* ===== القمم والقيعان (Pivots) ===== */
  function swings(c, k) {
    const highs = [], lows = [];
    for (let i = k; i < c.length - k; i++) {
      let isH = true, isL = true;
      for (let j = 1; j <= k; j++) {
        if (c[i].h <= c[i - j].h || c[i].h <= c[i + j].h) isH = false;
        if (c[i].l >= c[i - j].l || c[i].l >= c[i + j].l) isL = false;
      }
      if (isH) highs.push({ i: i, p: c[i].h, t: c[i].t });
      if (isL) lows.push({ i: i, p: c[i].l, t: c[i].t });
    }
    return { highs: highs, lows: lows };
  }

  function lastBelow(arr, level) {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].p < level) return arr[i].p;
    return null;
  }
  function lastAbove(arr, level) {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].p > level) return arr[i].p;
    return null;
  }

  /* قمم لم يكسرها السعر بعد / قيعان لم يكسرها السعر بعد */
  function unsweptHighs(c, list) {
    return list.filter(h => {
      for (let j = h.i + 1; j < c.length; j++) if (c[j].h > h.p) return false;
      return true;
    });
  }
  function unsweptLows(c, list) {
    return list.filter(l => {
      for (let j = l.i + 1; j < c.length; j++) if (c[j].l < l.p) return false;
      return true;
    });
  }

  /* ===== حساب الاتجاه ===== */
  function trendInfo(X) {
    const price = X.price, atr = X.atr, e20 = X.e20, e50 = X.e50, e200 = X.e200;
    const n = X.n, sw = X.sw;
    let sc = 0;
    const why = [];

    if (price > e50) sc += 1; else sc -= 1;
    why.push('السعر ' + (price > e50 ? 'فوق' : 'تحت') + ' EMA50 (' + f2(e50) + ')');

    if (e20 > e50) sc += 1; else sc -= 1;
    why.push('EMA20 ' + (e20 > e50 ? 'فوق' : 'تحت') + ' EMA50');

    const slope = e50 - X.E50[n - 11];
    if (slope > 0.15 * atr) { sc += 1; why.push('EMA50 مائل للأعلى'); }
    else if (slope < -0.15 * atr) { sc -= 1; why.push('EMA50 مائل للأسفل'); }
    else why.push('EMA50 شبه مسطح');

    const H = sw.highs, L = sw.lows;
    let struct = 0;
    if (H.length >= 2 && L.length >= 2) {
      const h1 = H[H.length - 2].p, h2 = H[H.length - 1].p;
      const l1 = L[L.length - 2].p, l2 = L[L.length - 1].p;
      if (h2 > h1 && l2 > l1) struct = 1;
      else if (h2 < h1 && l2 < l1) struct = -1;
    }
    sc += struct;
    why.push(struct === 1 ? 'بنية السوق: قمم وقيعان أعلى (صاعدة)'
      : (struct === -1 ? 'بنية السوق: قمم وقيعان أدنى (هابطة)' : 'بنية السوق: مختلطة'));

    if (e200 !== null && e200 !== undefined) {
      sc += (price > e200 ? 0.5 : -0.5);
      why.push('السعر ' + (price > e200 ? 'فوق' : 'تحت') + ' EMA200');
    }

    let text = 'عرضي / غير واضح';
    if (sc >= 2) text = 'صاعد';
    else if (sc <= -2) text = 'هابط';

    return { score: sc, text: text, reasons: ['الاتجاه: ' + text + ' (النقاط ' + sc + ' من 4.5)'].concat(why) };
  }

  /* ===== تأكيد الدخول: شمعة رفض أو سحب سيولة (بآخر 5 شموع) ===== */
  function confirmFor(X, side, zl, zh) {
    const c = X.c, n = X.n, atr = X.atr, sw = X.sw;
    const from = Math.max(0, n - 5);
    for (let j = n - 1; j >= from; j--) {
      const k = c[j];
      const rg = k.h - k.l;
      if (side === 'buy') {
        const lw = Math.min(k.o, k.c) - k.l;
        if (rg >= 0.5 * atr && lw >= 0.5 * rg && k.l <= zh + 0.2 * atr) {
          return 'شمعة رفض (ذيل سفلي طويل) عند منطقة الشراء';
        }
        for (let q = sw.lows.length - 1; q >= Math.max(0, sw.lows.length - 3); q--) {
          const Lw = sw.lows[q];
          if (k.l < Lw.p && k.c > Lw.p) return 'سحب سيولة تحت قاع ' + f2(Lw.p) + ' ورجوع فوقه';
        }
      } else {
        const uw = k.h - Math.max(k.o, k.c);
        if (rg >= 0.5 * atr && uw >= 0.5 * rg && k.h >= zl - 0.2 * atr) {
          return 'شمعة رفض (ذيل علوي طويل) عند منطقة البيع';
        }
        for (let q = sw.highs.length - 1; q >= Math.max(0, sw.highs.length - 3); q--) {
          const Hw = sw.highs[q];
          if (k.h > Hw.p && k.c < Hw.p) return 'سحب سيولة فوق قمة ' + f2(Hw.p) + ' ورجوع تحتها';
        }
      }
    }
    return null;
  }

  /* ===== بناء الصفقة: دخول + وقف + 4 أهداف ===== */
  function build(X, side, zl, zh, anchor) {
    const price = X.price, atr = X.atr, u = X.u, M = X.M;
    let isMarket, entry, eL, eH;

    if (side === 'buy') {
      if (price > zh + 0.4 * atr) isMarket = false;
      else if (price >= zl - 0.3 * atr) isMarket = true;
      else return { invalid: 'السعر نزل تحت منطقة الدخول، الفكرة ضعفت حالياً' };
    } else {
      if (price < zl - 0.4 * atr) isMarket = false;
      else if (price <= zh + 0.3 * atr) isMarket = true;
      else return { invalid: 'السعر طلع فوق منطقة الدخول، الفكرة ضعفت حالياً' };
    }

    if (isMarket) {
      entry = price;
      eL = r2(price - 0.15 * atr);
      eH = r2(price + 0.15 * atr);
    } else {
      eL = r2(zl);
      eH = r2(zh);
      entry = r2((zl + zh) / 2);
      const far = Math.abs(entry - price);
      if (far > 5 * atr) return { invalid: 'منطقة الدخول بعيدة كثير عن السعر (' + f2(far) + ' دولار)، انتظر' };
    }

    if (anchor !== null && anchor !== undefined) {
      if (side === 'buy' ? anchor >= entry : anchor <= entry) anchor = null;
    }
    const buf = 0.2 * u;
    let slP;
    if (side === 'buy') slP = (anchor !== null && anchor !== undefined) ? anchor - buf : entry - 1.5 * u;
    else slP = (anchor !== null && anchor !== undefined) ? anchor + buf : entry + 1.5 * u;

    let d = Math.abs(entry - slP);
    d = Math.max(M.slMin * u, Math.min(M.slMax * u, d));

    const dir = side === 'buy' ? 1 : -1;
    const sl = r2(entry - dir * d);
    const tps = M.tp.map(m => r2(entry + dir * m * u));

    /* الأمر المعلّق: لا نخلي منطقة الدخول تتجاوز الهدف 1 */
    if (!isMarket) {
      const t1 = Math.abs(tps[0] - entry);
      if (side === 'buy') eH = Math.min(eH, r2(entry + 0.6 * t1));
      else eL = Math.max(eL, r2(entry - 0.6 * t1));
    }

    return {
      isMarket: isMarket,
      entry: r2(entry), entryLow: eL, entryHigh: eH,
      sl: sl, tps: tps, risk: r2(d),
      rr1: r2(Math.abs(tps[0] - entry) / d),
      rr2: r2(Math.abs(tps[1] - entry) / d)
    };
  }

  /* ===== منطقة التصحيح (بين EMA20 و EMA50) ===== */
  function bandZone(X) {
    const M = X.M, atr = X.atr, e20 = X.e20, e50 = X.e50;
    let zl, zh;
    if (M.zone === 'e20') { zl = e20 - 0.2 * atr; zh = e20 + 0.2 * atr; }
    else { zl = Math.min(e20, e50); zh = Math.max(e20, e50); }
    if (zh - zl < 0.3 * atr) {
      const m = (zh + zl) / 2;
      zl = m - 0.15 * atr; zh = m + 0.15 * atr;
    }
    return { zl: zl, zh: zh };
  }

  /* ===== سوق عرضي: أمر معلق عند أقرب سيولة غير مكسورة ===== */
  function modeRange(X) {
    const c = X.c, price = X.price, atr = X.atr, sw = X.sw, sc = X.score;
    const hs = unsweptHighs(c, sw.highs).filter(h => h.p > price + 0.3 * atr);
    const ls = unsweptLows(c, sw.lows).filter(l => l.p < price - 0.3 * atr);
    let H = null, L = null;
    hs.forEach(h => { if (H === null || h.p < H.p) H = h; });
    ls.forEach(l => { if (L === null || l.p > L.p) L = l; });
    if (!H && !L) {
      return { wait: true, why: ['الاتجاه غير واضح (السوق عرضي) وما في سيولة قريبة غير مكسورة، الأفضل الانتظار'] };
    }
    let side;
    if (H && L) {
      if (sc >= 0.5) side = 'buy';
      else if (sc <= -0.5) side = 'sell';
      else side = (H.p - price) <= (price - L.p) ? 'sell' : 'buy';
    } else side = H ? 'sell' : 'buy';

    const why = ['السوق عرضي، لذلك الفكرة مبنية على السيولة: أمر معلق عند أقرب ' +
      (side === 'sell' ? 'قمة' : 'قاع') + ' لم يُكسر بعد (احتمال سحب سيولة ثم رجوع)'];
    if (side === 'sell') {
      return { side: 'sell', zl: H.p - 0.3 * atr, zh: H.p + 0.05 * atr, anchor: H.p, why: why, conf: false, range: true };
    }
    return { side: 'buy', zl: L.p - 0.05 * atr, zh: L.p + 0.3 * atr, anchor: L.p, why: why, conf: false, range: true };
  }

  /* ===== النمط: اتجاه + تصحيح (شامل، سكالب، يومي، سوينغ) ===== */
  function modeTrend(X) {
    const side = X.score >= 2 ? 'buy' : (X.score <= -2 ? 'sell' : null);
    if (!side) return modeRange(X);
    const z = bandZone(X);
    const anchor = side === 'buy'
      ? lastBelow(X.sw.lows, Math.min(X.price, z.zh))
      : lastAbove(X.sw.highs, Math.max(X.price, z.zl));
    const conf = confirmFor(X, side, z.zl, z.zh);
    const why = [side === 'buy'
      ? 'خطة الشراء مع الاتجاه الصاعد عند تصحيح السعر لمنطقة المتوسطات'
      : 'خطة البيع مع الاتجاه الهابط عند ارتداد السعر لمنطقة المتوسطات'];
    if (conf) why.push('تأكيد: ' + conf);
    return { side: side, zl: z.zl, zh: z.zh, anchor: anchor, why: why, conf: !!conf, aligned: true };
  }

  /* ===== النمط: مناطق الانعكاس ===== */
  function modeReversal(X) {
    const price = X.price, atr = X.atr, e50 = X.e50, sw = X.sw, last = X.last;
    const dist = (price - e50) / atr;
    const H = sw.highs[sw.highs.length - 1];
    const L = sw.lows[sw.lows.length - 1];
    const zones = [];
    if (H) zones.push({ p1: H.p + 0.1 * atr, p2: H.p - 0.35 * atr, c: '#ff1744', label: 'SELL ZONE', t: H.t });
    if (L) zones.push({ p1: L.p + 0.35 * atr, p2: L.p - 0.1 * atr, c: '#00e676', label: 'BUY ZONE', t: L.t });

    const info = 'السعر يبعد ' + f2(Math.abs(dist)) + ' ATR ' + (dist >= 0 ? 'فوق' : 'تحت') + ' EMA50';
    const rg = last.h - last.l;

    if (dist >= 1.8 && H && (H.p - price) <= 1.2 * atr) {
      const rej = rg > 0 && (last.h - Math.max(last.o, last.c)) >= 0.5 * rg && last.c < last.o;
      return {
        side: 'sell', zl: H.p - 0.35 * atr, zh: H.p + 0.05 * atr, anchor: H.p, zones: zones, conf: rej, aligned: false,
        why: [info + '، وقريب من قمة سابقة ' + f2(H.p) + ' (ارتفاع ممتد)',
          rej ? 'آخر شمعة فيها ذيل علوي طويل (رفض سعري)' : 'لسا ما ظهرت شمعة رفض واضحة، الدخول مبكر ومخاطرته أعلى']
      };
    }
    if (dist <= -1.8 && L && (price - L.p) <= 1.2 * atr) {
      const rej = rg > 0 && (Math.min(last.o, last.c) - last.l) >= 0.5 * rg && last.c > last.o;
      return {
        side: 'buy', zl: L.p - 0.05 * atr, zh: L.p + 0.35 * atr, anchor: L.p, zones: zones, conf: rej, aligned: false,
        why: [info + '، وقريب من قاع سابق ' + f2(L.p) + ' (هبوط ممتد)',
          rej ? 'آخر شمعة فيها ذيل سفلي طويل (رفض سعري)' : 'لسا ما ظهرت شمعة رفض واضحة، الدخول مبكر ومخاطرته أعلى']
      };
    }
    return {
      wait: true, zones: zones,
      why: [info + '، ما في سعر ممتد عند قمة أو قاع سابق', 'مناطق الانعكاس المحتملة مرسومة: أحمر للبيع وأخضر للشراء']
    };
  }

  /* ===== النمط: سيولة واختراقات ===== */
  function modeLiquidity(X) {
    const c = X.c, n = X.n, atr = X.atr, sw = X.sw;
    const look = 6;
    let ev = null;

    for (let j = n - 1; j >= Math.max(1, n - look); j--) {
      const cj = c[j];
      for (let h = sw.highs.length - 1; h >= 0; h--) {
        const H = sw.highs[h];
        if (H.i >= j) continue;
        if (j - H.i > 100) break;
        let clean = true;
        for (let q = H.i + 1; q < j; q++) { if (c[q].h > H.p) { clean = false; break; } }
        if (!clean) continue;
        if (cj.h > H.p && cj.c < H.p) { ev = { type: 'sweepH', lvl: H.p, cj: cj, t: H.t, ago: n - 1 - j }; break; }
        if (cj.c > H.p + 0.1 * atr && (cj.c - cj.o) > 0.6 * atr) { ev = { type: 'breakUp', lvl: H.p, cj: cj, t: H.t, ago: n - 1 - j }; break; }
      }
      if (ev) break;
      for (let h = sw.lows.length - 1; h >= 0; h--) {
        const L = sw.lows[h];
        if (L.i >= j) continue;
        if (j - L.i > 100) break;
        let clean = true;
        for (let q = L.i + 1; q < j; q++) { if (c[q].l < L.p) { clean = false; break; } }
        if (!clean) continue;
        if (cj.l < L.p && cj.c > L.p) { ev = { type: 'sweepL', lvl: L.p, cj: cj, t: L.t, ago: n - 1 - j }; break; }
        if (cj.c < L.p - 0.1 * atr && (cj.o - cj.c) > 0.6 * atr) { ev = { type: 'breakDn', lvl: L.p, cj: cj, t: L.t, ago: n - 1 - j }; break; }
      }
      if (ev) break;
    }

    if (!ev) {
      return {
        wait: true,
        why: ['ما في سحب سيولة أو اختراق واضح بآخر ' + look + ' شموع', 'فعّل زر صياد السيولة لتشوف مستويات السيولة على الشارت']
      };
    }

    const lvl = ev.lvl;
    const agoTxt = ev.ago === 0 ? 'بآخر شمعة' : 'قبل ' + ev.ago + ' شمعة';
    const zones = [{ p1: lvl + 0.1 * atr, p2: lvl - 0.1 * atr, c: '#4dd0e1', label: 'LIQUIDITY', t: ev.t }];

    if (ev.type === 'sweepH') {
      return {
        side: 'sell', zl: lvl - 0.35 * atr, zh: lvl, anchor: ev.cj.h, zones: zones, conf: true,
        why: ['سحب سيولة (كسر وهمي) فوق قمة ' + f2(lvl) + ' ' + agoTxt + ' وأغلقت الشمعة تحتها', 'السعر أخذ أوامر الوقف فوق القمة ورجع، وهي إشارة بيع']
      };
    }
    if (ev.type === 'sweepL') {
      return {
        side: 'buy', zl: lvl, zh: lvl + 0.35 * atr, anchor: ev.cj.l, zones: zones, conf: true,
        why: ['سحب سيولة (كسر وهمي) تحت قاع ' + f2(lvl) + ' ' + agoTxt + ' وأغلقت الشمعة فوقه', 'السعر أخذ أوامر الوقف تحت القاع ورجع، وهي إشارة شراء']
      };
    }
    if (ev.type === 'breakUp') {
      return {
        side: 'buy', zl: lvl - 0.25 * atr, zh: lvl + 0.1 * atr, anchor: lvl - 0.5 * X.u, zones: zones, conf: true,
        why: ['اختراق صاعد لقمة ' + f2(lvl) + ' ' + agoTxt + ' بشمعة قوية', 'الدخول عند إعادة اختبار المستوى المخترَق (القمة صارت دعم)']
      };
    }
    return {
      side: 'sell', zl: lvl - 0.1 * atr, zh: lvl + 0.25 * atr, anchor: lvl + 0.5 * X.u, zones: zones, conf: true,
      why: ['اختراق هابط لقاع ' + f2(lvl) + ' ' + agoTxt + ' بشمعة قوية', 'الدخول عند إعادة اختبار المستوى المخترَق (القاع صار مقاومة)']
    };
  }

  /* ===== النمط: مدرسة ROKY (نسخة مبدئية) ===== */
  function modeRoky(X) {
    const side = X.score >= 2 ? 'buy' : (X.score <= -2 ? 'sell' : null);
    if (!side) {
      return { wait: true, why: ['شرط ROKY الأول: اتجاه واضح، وهو غير متوفر الآن (السوق عرضي)'] };
    }
    const z = bandZone(X);
    const anchor = side === 'buy'
      ? lastBelow(X.sw.lows, Math.min(X.price, z.zh))
      : lastAbove(X.sw.highs, Math.max(X.price, z.zl));
    const conf = confirmFor(X, side, z.zl, z.zh);

    const why = ['مدرسة ROKY: اتجاه واضح + تصحيح لمنطقة EMA + تأكيد + نسبة ربح/خسارة معقولة'];
    why.push(conf ? 'التأكيد متوفر: ' + conf : 'لا يوجد تأكيد بعد (شمعة رفض أو سحب سيولة)');

    return {
      side: side, zl: z.zl, zh: z.zh, anchor: anchor, why: why, conf: !!conf, aligned: true,
      check: function (b) {
        if (b.isMarket && !conf) return 'السعر داخل منطقة التصحيح لكن بدون تأكيد، انتظر شمعة رفض أو سحب سيولة';
        if (b.rr2 < 1.6) return 'نسبة الربح للخسارة ضعيفة (' + b.rr2 + ' للهدف 2)، الصفقة غير مجدية حالياً';
        return null;
      }
    };
  }

  /* ===== تقييم قوة الإعداد A / B / C ===== */
  function gradeOf(X, b, t) {
    let s = Math.min(Math.abs(X.score), 4.5) / 4.5 * 40;
    s += Math.min(b.rr2, 3) / 3 * 25;
    if (t.conf) s += 20;
    if (t.aligned) s += 15;
    if (t.range) s = Math.min(s, 54);
    s = Math.round(s);
    const g = s >= 72 ? 'A' : (s >= 52 ? 'B' : 'C');
    return { score: s, grade: g, text: g === 'A' ? 'قوي' : (g === 'B' ? 'متوسط' : 'ضعيف') };
  }

  /* ===== التحليل الرئيسي ===== */
  function analyze(c, modeKey, ds, tf, symLabel) {
    if (!MODES[modeKey]) modeKey = 'full';
    const M = MODES[modeKey];
    const res = {
      side: 'wait', mode: modeKey, modeLabel: M.label, tf: tf,
      reasons: [], zones: [], ts: Date.now(), price: null, atr: null, symbolLabel: symLabel || 'XAUUSD'
    };
    const n = c.length;
    if (n < 80) {
      res.reasons.push('عدد الشموع قليل (' + n + ')، انتظر لحد ما تتحمل البيانات');
      return res;
    }
    const last = c[n - 1];
    const price = last.c;
    const atr = Util.lastAtr(c, 14);
    if (!atr) {
      res.reasons.push('تعذّر حساب ATR');
      return res;
    }

    const closes = c.map(x => x.c);
    const E20 = Util.ema(closes, 20);
    const E50 = Util.ema(closes, 50);
    const E200 = Util.ema(closes, 200);

    const X = {
      c: c, n: n, last: last, price: price, atr: atr, M: M, ds: ds,
      E50: E50, e20: E20[n - 1], e50: E50[n - 1], e200: E200[n - 1],
      sw: swings(c, M.k), u: atr
    };
    if (M.unitDaily && ds && ds.dailyAtr) X.u = Math.max(atr, M.unitDaily * ds.dailyAtr);

    const ti = trendInfo(X);
    X.score = ti.score;
    res.price = price;
    res.atr = r2(atr);
    res.unit = r2(X.u);
    res.trendText = ti.text;
    res.score = ti.score;

    const base = ti.reasons.concat(['ATR(14) = ' + f2(atr) + ' دولار']);

    let t;
    if (modeKey === 'reversal') t = modeReversal(X);
    else if (modeKey === 'liquidity') t = modeLiquidity(X);
    else if (modeKey === 'roky') t = modeRoky(X);
    else t = modeTrend(X);

    res.zones = t.zones || [];

    if (t.wait) {
      res.reasons = base.concat(t.why);
      return res;
    }

    const b = build(X, t.side, t.zl, t.zh, t.anchor);
    if (b.invalid) {
      res.reasons = base.concat(t.why, [b.invalid]);
      return res;
    }
    if (t.check) {
      const msg = t.check(b);
      if (msg) {
        res.reasons = base.concat(t.why, [msg]);
        return res;
      }
    }

    const g = gradeOf(X, b, t);

    res.side = t.side;
    res.isMarket = b.isMarket;
    res.typeText = b.isMarket ? 'فورية' : 'معلقة';
    res.orderName = (t.side === 'buy' ? 'Buy ' : 'Sell ') + (b.isMarket ? 'Now' : 'Limit');
    res.entry = b.entry;
    res.entryLow = b.entryLow;
    res.entryHigh = b.entryHigh;
    res.sl = b.sl;
    res.tps = b.tps;
    res.risk = b.risk;
    res.rr1 = b.rr1;
    res.rr2 = b.rr2;
    res.slPts = Math.round(b.risk * 10);
    res.tpPts = b.tps.map(p => Math.round(Math.abs(p - b.entry) * 10));
    res.tpR = b.tps.map(p => r2(Math.abs(p - b.entry) / b.risk));
    res.grade = g.grade;
    res.gradeText = g.text;
    res.gradeScore = g.score;

    const entryWhy = b.isMarket
      ? 'السعر داخل أو قريب من منطقة الدخول، لذلك الدخول فوري'
      : 'السعر بعيد عن منطقة الدخول، لذلك أمر معلق ' + res.orderName + ' بانتظار وصول السعر';
    res.reasons = base.concat(t.why, [entryWhy,
      'الوقف: ' + f2(b.risk) + ' دولار عن الدخول، والهدف 2 بنسبة 1:' + b.rr2,
      'قوة الإعداد: ' + g.grade + ' (' + g.text + ')']);
    return res;
  }

  /* ===== طبقة رسم التوصية على الشارت ===== */
  function tradeLayers(res, c) {
    const out = [];
    const T = c[c.length - 1].t;

    (res.zones || []).forEach(z => {
      out.push({
        k: 'box', p1: z.p1, p2: z.p2, c: z.c, a: 0.13,
        label: z.label, from: z.t ? { t: z.t } : null, fit: false
      });
    });
    if (res.side === 'wait') return out;

    const A = { t: T, dx: 0 }, B = { t: T, dx: 12 };
    out.push({ k: 'box', p1: res.entry, p2: res.tps[3], c: '#00e676', a: 0.16, from: A, to: B, fit: true });
    out.push({ k: 'box', p1: res.entry, p2: res.sl, c: '#ff1744', a: 0.2, from: A, to: B, fit: true });
    out.push({ k: 'box', p1: res.entryLow, p2: res.entryHigh, c: '#f5c542', a: 0.3, label: 'ENTRY ZONE\n' + f2(res.entryLow) + ' - ' + f2(res.entryHigh), from: A, to: B, fit: true });

    out.push({ k: 'line', p: res.entry, c: '#f5c542', label: 'ENTRY', tag: true, from: { t: T }, fit: true });
    out.push({ k: 'line', p: res.sl, c: '#ff1744', label: 'SL', tag: true, from: { t: T }, fit: true });
    for (let i = 0; i < 4; i++) {
      out.push({ k: 'line', p: res.tps[i], c: '#00e676', label: 'TP' + (i + 1), tag: true, from: { t: T }, fit: true });
    }

    const pts = [{ t: T, dx: 0, p: res.price }];
    if (!res.isMarket) pts.push({ t: T, dx: 4, p: res.entry });
    pts.push({ t: T, dx: 8, p: res.tps[1] });
    pts.push({ t: T, dx: 11.5, p: res.tps[3] });
    out.push({ k: 'arrow', pts: pts, c: '#4dd0e1', w: 2.5, fit: true });

    return out;
  }

  /* ===== صياد السيولة: خطوط مستنتجة من حركة السعر ===== */
  function liquidity(c, ds) {
    const out = [];
    if (!c || c.length < 30) return out;
    const atr = Util.lastAtr(c, 14) || 1;
    const sw = swings(c, 3);

    const price = c[c.length - 1].c;
    let nearH = null, nearL = null;
    unsweptHighs(c, sw.highs).forEach(h => { if (h.p > price && (!nearH || h.p < nearH.p)) nearH = h; });
    unsweptLows(c, sw.lows).forEach(l => { if (l.p < price && (!nearL || l.p > nearL.p)) nearL = l; });
    if (nearH) out.push({ k: 'box', p1: nearH.p, p2: nearH.p + 0.5 * atr, c: '#b388ff', a: 0.14, label: 'BSL · Liquidity Hunter', from: { t: nearH.t } });
    if (nearL) out.push({ k: 'box', p1: nearL.p, p2: nearL.p - 0.5 * atr, c: '#b388ff', a: 0.14, label: 'SSL · Liquidity Hunter', from: { t: nearL.t } });

    unsweptHighs(c, sw.highs).slice(-3).forEach(h => {
      const p = r2(h.p + 0.1 * atr);
      out.push({ k: 'line', p: p, c: '#ff8a80', label: 'BSL ' + f2(p), from: { t: h.t } });
    });
    unsweptLows(c, sw.lows).slice(-3).forEach(l => {
      const p = r2(l.p - 0.1 * atr);
      out.push({ k: 'line', p: p, c: '#69f0ae', label: 'SSL ' + f2(p), from: { t: l.t } });
    });

    if (ds) {
      out.push({ k: 'line', p: ds.todayHigh, c: '#ffd54f', label: 'D.High ' + f2(ds.todayHigh), w: 1.4 });
      out.push({ k: 'line', p: ds.todayLow, c: '#ffd54f', label: 'D.Low ' + f2(ds.todayLow), w: 1.4 });
      out.push({ k: 'line', p: ds.yHigh, c: '#ba68c8', label: 'Y.High ' + f2(ds.yHigh), w: 1.4 });
      out.push({ k: 'line', p: ds.yLow, c: '#ba68c8', label: 'Y.Low ' + f2(ds.yLow), w: 1.4 });
    }
    return out;
  }

  /* ===== سجل التوصيات ===== */
  function makeRec(res) {
    const rec = JSON.parse(JSON.stringify(res));
    rec.zones = [];
    rec.id = 'r' + res.ts;
    rec.state = res.isMarket ? 'active' : 'pending';
    rec.best = 0;
    rec.closed = false;
    rec.lastT = res.ts + 1;
    rec.closedAt = 0;
    return rec;
  }

  /* تحديث حالة توصية حسب الشموع الجديدة. بيرجع true إذا تغيّرت */
  function evaluate(rec, candles) {
    if (!candles || !candles.length || rec.closed) return false;
    const buy = rec.side === 'buy';
    let changed = false;

    for (let q = 0; q < candles.length; q++) {
      const k = candles[q];
      if (k.t < rec.lastT) continue;
      rec.lastT = k.t;

      if (rec.state === 'pending') {
        const touch = buy ? k.l <= rec.entryHigh : k.h >= rec.entryLow;
        if (touch) {
          rec.state = 'active';
          changed = true;
        } else {
          /* فاتت: السعر ابتعد عن منطقة الدخول بمسافة الوقف (بعد أبعد من السعر وقت التوصية والهدف 1) بدون تصحيح */
          const base = buy ? Math.max(rec.price, rec.tps[0]) : Math.min(rec.price, rec.tps[0]);
          const run = buy ? k.h >= base + rec.risk : k.l <= base - rec.risk;
          if (run) { rec.state = 'missed'; rec.closed = true; changed = true; break; }
          if (k.t - rec.ts > 86400000) { rec.state = 'expired'; rec.closed = true; changed = true; break; }
          continue;
        }
      }

      if (rec.state === 'active') {
        const slHit = buy ? k.l <= rec.sl : k.h >= rec.sl;
        if (slHit) { rec.state = 'stopped'; rec.closed = true; changed = true; break; }
        for (let i = rec.best; i < 4; i++) {
          const hit = buy ? k.h >= rec.tps[i] : k.l <= rec.tps[i];
          if (hit) { rec.best = i + 1; changed = true; } else break;
        }
        if (rec.best >= 4) { rec.state = 'done'; rec.closed = true; changed = true; break; }
      }
    }
    if (rec.closed && !rec.closedAt) rec.closedAt = Date.now();
    return changed;
  }

  function statusLabel(rec) {
    switch (rec.state) {
      case 'pending': return { text: 'معلقة ⏳ بانتظار وصول السعر للدخول', cls: 'st-pending' };
      case 'active':
        return rec.best > 0
          ? { text: 'مفعّلة · حققت الهدف ' + rec.best + ' ✅', cls: 'st-tp' }
          : { text: 'مفعّلة 🔵 قيد المتابعة', cls: 'st-active' };
      case 'done': return { text: 'حققت كل الأهداف الأربعة 🏆', cls: 'st-tp' };
      case 'stopped':
        return rec.best > 0
          ? { text: 'حققت الهدف ' + rec.best + ' ثم ضربت الوقف', cls: 'st-sl' }
          : { text: 'ضربت وقف الخسارة ❌', cls: 'st-sl' };
      case 'missed': return { text: 'فاتت: السعر ابتعد عن منطقة الدخول بدون تصحيح', cls: 'st-cancel' };
      case 'expired': return { text: 'انتهت صلاحيتها (24 ساعة بدون دخول)', cls: 'st-cancel' };
    }
    return { text: '', cls: '' };
  }

  /* ===== شريط الحالة فوق الشارت ===== */
  function pickPillRec(log) {
    for (let i = 0; i < log.length; i++) {
      const r = log[i];
      if (!r.closed) return r;
      if (r.closedAt && Date.now() - r.closedAt < 30 * 60000) return r;
      break;
    }
    return null;
  }

  function pillInfo(rec, price) {
    const buy = rec.side === 'buy';
    const dir = buy ? 1 : -1;
    let text = '', sub = '', cls = 'pending';
    if (rec.state === 'pending') {
      text = 'معلّقة';
      sub = 'للدخول ' + f2(Math.abs(price - rec.entry));
    } else if (rec.state === 'active') {
      const pl = (price - rec.entry) * dir;
      if (rec.best > 0) { text = 'هدف ' + rec.best + ' ✅'; cls = 'tp'; }
      else { text = 'مفعّلة'; cls = 'active'; }
      sub = (pl >= 0 ? '+' : '') + f2(pl) + ' $';
    } else if (rec.state === 'done') {
      text = 'كل الأهداف 🏆'; cls = 'tp';
    } else if (rec.state === 'stopped') {
      text = rec.best > 0 ? 'هدف ' + rec.best + ' ثم الوقف' : 'ضرب الوقف'; cls = 'sl';
    } else if (rec.state === 'missed') {
      text = 'فاتت'; cls = 'cancel';
    } else {
      text = 'منتهية'; cls = 'cancel';
    }

    const pts = [rec.sl, rec.entry, rec.tps[0], rec.tps[1], rec.tps[2], rec.tps[3]];
    const lo = Math.min(rec.sl, rec.tps[3]), hi = Math.max(rec.sl, rec.tps[3]);
    const pos = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
    const dots = pts.map((p, i) => ({ x: pos(p), kind: i === 0 ? 'sl' : (i === 1 ? 'en' : 'tp') }));
    return { text: text, sub: sub, cls: cls, dots: dots, now: pos(price), side: rec.side };
  }

  /* ===== ملخص أداء السجل ===== */
  function summary(log) {
    let wins = 0, losses = 0, open = 0;
    log.forEach(r => {
      if (!r.closed) { open++; return; }
      if (r.state === 'done' || r.best > 0) wins++;
      else if (r.state === 'stopped') losses++;
    });
    const done = wins + losses;
    return { total: log.length, open: open, wins: wins, losses: losses, rate: done ? Math.round(wins / done * 100) : null };
  }

  /* ===== نص المشاركة ===== */
  function shareText(res) {
    if (!res) return '';
    const head = BRAND + ' · ' + (res.symbolLabel || 'XAUUSD') + '\n';
    if (res.side === 'wait') {
      return head + 'لا توصية حالياً (انتظار)\nالفريم: ' + res.tf + ' · النمط: ' + res.modeLabel;
    }
    const buy = res.side === 'buy';
    let s = head;
    s += 'التوصية: ' + (buy ? 'شراء' : 'بيع') + ' · ' + res.typeText + ' (' + res.orderName + ')\n';
    s += 'الفريم: ' + res.tf + ' · النمط: ' + res.modeLabel + '\n';
    s += 'قوة الإعداد: ' + res.grade + ' (' + res.gradeText + ')\n';
    s += 'السعر وقت التحليل: ' + f2(res.price) + '\n';
    s += 'منطقة الدخول: ' + f2(res.entryLow) + ' - ' + f2(res.entryHigh) + '\n';
    s += 'وقف الخسارة: ' + f2(res.sl) + ' (' + res.slPts + ' نقطة)\n';
    for (let i = 0; i < 4; i++) {
      s += 'الهدف ' + (i + 1) + ': ' + f2(res.tps[i]) + ' (+' + res.tpPts[i] + ' نقطة · ' + res.tpR[i] + 'R)\n';
    }
    s += 'الوقت: ' + Util.stamp(res.ts) + '\n';
    s += '⚠️ تحليل آلي بقواعد حسابية، وليس نصيحة مالية. قارن الأسعار بمنصتك قبل أي صفقة.';
    return s;
  }

  return { analyze, tradeLayers, liquidity, makeRec, evaluate, statusLabel, shareText, pickPillRec, pillInfo, summary };
})();
