// ==UserScript==
// @name         Material Finder order helper
// @namespace    arlington-precision-material-finder
// @version      1.13.0
// @description  Fills in size, cut length and quantity on vendor pages opened from Shop Helper, and finds material and tool prices for it.
// @match        *://*.onlinemetals.com/*
// @match        *://*.metalsdepot.com/*
// @match        *://*.midweststeelsupply.com/*
// @match        *://*.speedymetals.com/*
// @match        *://allmetalsinc.com/*
// @match        *://*.allmetalsinc.com/*
// @match        *://coremarkmetals.com/*
// @match        *://*.coremarkmetals.com/*
// @match        *://*.metalsupermarkets.com/*
// @match        *://metalsupermarkets.com/*
// @match        *://*.interstateplastics.com/*
// @match        *://interstateplastics.com/*
// @match        *://*.professionalplastics.com/*
// @match        *://professionalplastics.com/*
// @match        *://*.ryerson.com/*
// @match        *://ryerson.com/*
// @match        *://noxmetals.com/*
// @match        *://*.noxmetals.com/*
// @match        *://*.mcmaster.com/*
// @match        *://*.mscdirect.com/*
// @match        *://*.grainger.com/*
// @match        *://*.travers.com/*
// @match        *://*.lakeshorecarbide.com/*
// @match        *://*.haastooling.com/*
// @match        *://*.kodiakcuttingtools.com/*
// @match        *://*.alro.com/*
// @match        *://getmetals.com/*
// @match        *://*.getmetals.com/*
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/james1mckinney15-png/material-finder-helper/stable/material-finder-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/james1mckinney15-png/material-finder-helper/stable/material-finder-helper.user.js
// @match        https://*.claudeusercontent.com/*
// @grant        GM_openInTab
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        window.close
// @sandbox      JavaScript
// ==/UserScript==
(function () {
  'use strict';
  const KEY = 'mf-order';
  // ---------- inside Material Shopper (Chrome): gather prices in background tabs ----------
  // The app asks with postMessage; each vendor opens in a background tab with the order (and a price ticket),
  // fills in as usual, reads the total, and hands it back through Tampermonkey's shared storage.
  if (/(^|\.)claudeusercontent\.com$/.test(location.hostname)) {
    if (window.__mfBridge) return; window.__mfBridge = true; // one bridge per page, even if the helper is loaded twice
    const running = new Set();
    // Tabs this page opens close with it: each carries this page's id in its order, this page signals "still open"
    // every 5 s, and on closing it shuts every tab it opened (a vendor tab also closes itself if the signal stops).
    const BID = Math.random().toString(36).slice(2, 10), mine = new Set();
    const alive = () => { try { GM_setValue('mfalive:' + BID, Date.now()); } catch (e) {} };
    alive(); setInterval(alive, 5000);
    window.addEventListener('pagehide', () => { mine.forEach(t => { try { t.close(); } catch (e) {} }); try { GM_deleteValue('mfalive:' + BID); } catch (e) {} });
    const stamp = u => { try { const i = u.indexOf('#mf='); if (i < 0) return u;
        const o = JSON.parse(decodeURIComponent(escape(atob(u.slice(i + 4).replace(/-/g, '+').replace(/_/g, '/'))))); o.own = BID;
        return u.slice(0, i) + '#mf=' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); } catch (e) { return u; } };
    const openTab = (url, opts) => { const t = GM_openInTab(stamp(url), opts); try { mine.add(t); t.onclose = () => mine.delete(t); } catch (e) {} return t; };
    // only open tabs on the vendor sites this helper already works on, whatever page asks
    const VENDORS = /(^|\.)(onlinemetals|metalsdepot|midweststeelsupply|speedymetals|allmetalsinc|coremarkmetals|metalsupermarkets|interstateplastics|professionalplastics|ryerson|noxmetals|mcmaster|mscdirect|grainger|travers|lakeshorecarbide|haastooling|kodiakcuttingtools|alro|getmetals)\.com$/;
    const okUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && VENDORS.test(x.hostname); } catch (e) { return false; } };
    const post = m => window.postMessage(Object.assign({ mfHelper: true }, m), '*');
    const ver = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '';
    const hello = () => post({ mf: 'ready', v: ver });
    hello(); setTimeout(hello, 1500); setTimeout(hello, 5000);
    window.addEventListener('message', e => {
      const d = e.data; if (!d || d.mfHelper) return;
      if (d.mf === 'hello') hello();
      if (d.mf === 'prices' && Array.isArray(d.jobs)) gather(String(d.reqId), d.jobs.filter(j => j && okUrl(j.url)).slice(0, 80));
      // an Open button: open the vendor in front, next to this tab; closing it returns here
      if (d.mf === 'open' && typeof d.url === 'string' && okUrl(d.url)) { try { openTab(d.url, { active: true, insert: true, setParent: true }); } catch (e) {} }
    });
    function gather(reqId, jobs) {
      // McMaster and Metal Supermarkets only price with their page on screen: open those in front, one at a time,
      // while the rest price in hidden tabs (3 at a time). Each front tab closes itself when done.
      const SHOWN = /(^|\.)(mcmaster|metalsupermarkets)\.com$/;
      const shown = j => { try { return SHOWN.test(new URL(j.url).hostname); } catch (e) { return false; } };
      const queue = jobs.filter(j => !shown(j)), front = jobs.filter(shown); let active = 0, activeFront = 0;
      const next = () => { while (active < 3 && queue.length) start(queue.shift(), false); if (activeFront < 1 && front.length) start(front.shift(), true); };
      const start = (job, inFront) => {
        const key = 'mfres:' + reqId + ':' + job.key, runKey = 'mfrun:' + reqId + ':' + job.key;
        if (running.has(key)) return; running.add(key); if (inFront) activeFront++; else active++;
        let finished = false, lid = null, tab = null;
        const done = res => { if (finished) return; finished = true; try { if (lid != null) GM_removeValueChangeListener(lid); } catch (e) {} try { tab && tab.close(); } catch (e) {} try { GM_deleteValue(runKey); } catch (e) {}
          running.delete(key); post({ mf: 'price', reqId, key: job.key, result: res }); if (inFront) activeFront--; else active--; next();
          // no price yet: keep listening for 30 minutes, so opening this vendor by hand fills its price in
          if (!(res && res.status === 'ok' && res.price)) { let late = null; try { late = GM_addValueChangeListener(key, (k, o, n) => { if (n && n.status === 'ok' && n.price) { post({ mf: 'price', reqId, key: job.key, result: n }); try { GM_removeValueChangeListener(late); } catch (e) {} } }); } catch (e) {}
            setTimeout(() => { try { GM_removeValueChangeListener(late); } catch (e) {} }, 30 * 60 * 1000); } };
        // results and running tabs are kept in Tampermonkey storage, so a reloaded Material Shopper picks them up instead of starting over
        let prev = null, began = 0; try { prev = GM_getValue(key, null); began = +GM_getValue(runKey, 0) || 0;
          if (GM_getValue('mfjob:' + reqId + ':' + job.key, '') !== job.url) { prev = null; began = 0; GM_deleteValue(key); GM_setValue('mfjob:' + reqId + ':' + job.key, job.url); } } catch (e) {} // options changed: check again
        if (prev && prev.status && prev.status !== 'working') { done(prev); return; }
        post({ mf: 'price', reqId, key: job.key, result: { status: 'working' } });
        lid = GM_addValueChangeListener(key, (k, o, n) => { if (n && n.status && n.status !== 'working') done(n); });
        const left = began && Date.now() - began < 150000 ? 150000 - (Date.now() - began) : 0;
        if (!left) { try { GM_setValue(runKey, Date.now()); tab = openTab(job.url, { active: !!inFront, insert: true, setParent: true }); } catch (e) { done({ status: 'fail', text: 'Could not open a tab.' }); return; } }
        setTimeout(() => done({ status: 'timeout' }), left || 150000);
      };
      next();
    }
    return;
  }
  // 1. Read the order from the link (#mf=...) and keep it for this tab, since some sites drop the # part.
  try {
    const m = location.hash.match(/[#&]mf=([^&]+)/);
    if (m) {
      const json = decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))));
      const o = JSON.parse(json);
      o.host = location.hostname; o.at = Date.now(); o.done = false;
      sessionStorage.setItem(KEY, JSON.stringify(o));
      // take the order out of the address before the site's own code sees it (McMaster turns #mf=... into a broken page)
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {}
    }
  } catch (e) { /* bad link: ignore */ }
  let order = null;
  try { order = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) {}
  // opened by Material Shopper: close when that page is gone (at once when it closes; after 3 min of no signal if it crashed, since Chrome slows background timers)
  if (order && order.own) { const own = String(order.own);
    // closing Material Shopper deletes its signal: that change reaches every tab at once, even background ones
    try { GM_addValueChangeListener('mfalive:' + own, (k, o, n) => { if (n == null) { try { window.close(); } catch (e) {} } }); } catch (e) {}
    setInterval(() => { let t = 0; try { t = +GM_getValue('mfalive:' + own, 0) || 0; } catch (e) { return; } if (!t || Date.now() - t > 180000) { try { window.close(); } catch (e) {} } }, 5000); }
  // some vendors reload the page after the helper fills it (Interstate): show the finished note once more
  if (order && order.done && order.msg && !order.shown && Date.now() - (order.doneAt || 0) < 90000) {
    order.shown = true; try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {}
    const show = () => { const b = document.createElement('div'); b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:340px;background:' + (order.ok ? '#15191e' : '#7a1f17') + ';color:#fff;font:14px/1.4 system-ui,sans-serif;padding:12px 14px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.3)'; b.textContent = order.msg; b.onclick = () => b.remove(); document.body.append(b); setTimeout(() => b.remove(), 20000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
  }
  if (!order || (order.done && !order.shipStage) || Date.now() - order.at > 30 * 60 * 1000) return; // only within 30 min of opening the link
  // Price-check tabs open in the background, where Chrome pauses page drawing and many shops wait for the tab to be seen.
  // Tell the page it is visible and keep its animation frames running so it loads like a normal tab.
  if (order.price) {
    const shim = function () {
      const W = window, D = document; if (W.__mfVisible) return; W.__mfVisible = true;
      const def = (o, k, v) => { try { Object.defineProperty(o, k, { configurable: true, get: () => v }); } catch (e) {} };
      def(D, 'hidden', false); def(D, 'visibilityState', 'visible'); def(D, 'webkitHidden', false); def(D, 'webkitVisibilityState', 'visible');
      try { D.hasFocus = () => true; } catch (e) {}
      const stop = e => e.stopImmediatePropagation(); W.addEventListener('visibilitychange', stop, true); D.addEventListener('visibilitychange', stop, true);
      const realRAF = W.requestAnimationFrame.bind(W), realCancel = W.cancelAnimationFrame.bind(W), timers = new Map(); let n = 0;
      W.requestAnimationFrame = cb => { const id = ++n; let fired = false; const run = t => { if (fired) return; fired = true; timers.delete(id); cb(t); };
        timers.set(id, [realRAF(run), setTimeout(() => run(W.performance.now()), 50)]); return id; };
      W.cancelAnimationFrame = id => { const x = timers.get(id); if (x) { realCancel(x[0]); clearTimeout(x[1]); timers.delete(id); } };
      // pages that load sections as they scroll into view (McMaster) never load them in a hidden tab: report everything as in view
      try { const RealIO = W.IntersectionObserver; if (RealIO) { W.IntersectionObserver = function (cb, opts) { const io = new RealIO(cb, opts); const obs = io.observe.bind(io);
        io.observe = el => { obs(el); setTimeout(() => { try { const r = el.getBoundingClientRect(); cb([{ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: r, intersectionRect: r, rootBounds: null, time: W.performance.now() }], io); } catch (e) {} }, 60); };
        return io; }; W.IntersectionObserver.prototype = RealIO.prototype; } } catch (e) {}
      if (W.requestIdleCallback) { W.requestIdleCallback = (cb) => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1); }
    };
    try { shim(); } catch (e) {} // works when the helper runs in the page itself
    try { const s = document.createElement('script'); s.textContent = '(' + shim + ')()'; (document.head || document.documentElement).append(s); s.remove(); } catch (e) {} // and when it runs beside it
  }

  // ---------- helpers ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = e => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  async function waitFor(fn, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(250); } return null; }
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  function setVal(el, v) {
    if (!el) return false;
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(v));
    ['input', 'keyup', 'change', 'blur'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
    return true;
  }
  // numbers in a label: "1-1/4", "1 1/4", "1/4", "1.25", ".25" -> decimals
  function nums(text) {
    const out = []; const t = String(text).replace(/(\d)\s*-\s*(\d+\/\d+)/g, '$1 $2');
    const re = /(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d*\.\d+|\d+)/g; let m;
    while ((m = re.exec(t))) { if (m[1]) out.push(+m[1] + +m[2] / +m[3]); else if (m[4]) out.push(+m[4] / +m[5]); else out.push(+m[6]); }
    return out;
  }
  // smallest option that is at least every needed size (never round down)
  function bestOption(options, getText, need) {
    let best = null, bestScore = Infinity;
    for (const o of options) {
      const n = nums(getText(o)).filter(x => x > 0 && x < 100); if (n.length < need.length) continue;
      let ok = true, score = 0;
      for (let i = 0; i < need.length; i++) { if (n[i] + 0.0005 < need[i]) { ok = false; break; } score += n[i] - need[i]; }
      if (ok && score < bestScore) { best = o; bestScore = score; }
    }
    return best;
  }
  function pickSelect(sel, need) { if (!sel) return false; const o = bestOption([...sel.options].filter(o => o.value && !/select/i.test(o.text)), o => o.text, need); if (!o) return false; setVal(sel, o.value); return o.text.trim(); }
  const up = (x, step) => Math.ceil(x / step - 1e-9) * step;
  function split(len, step) { const L = up(len, step); const ft = Math.floor(L / 12); const rem = L - ft * 12; const inch = Math.floor(rem + 1e-9); const frac = Math.round((rem - inch) / step) * step; return { L, ft, inch, frac, wholeIn: Math.floor(L + 1e-9), fracIn: L - Math.floor(L + 1e-9) }; }
  function fracText(f) { if (!f) return '0'; for (const d of [2, 4, 8, 16]) { const n = f * d; if (Math.abs(n - Math.round(n)) < 1e-6) return Math.round(n) + '/' + d; } return f.toFixed(4); }
  const need = order.dims || []; // cross-section, inches, minimum to buy
  const len = +order.len, qty = +order.qty, totalIn = +order.totalIn;

  // ---------- banner on the vendor page ----------
  function banner(ok, text) {
    const b = document.createElement('div'); b.setAttribute('data-mf-banner', '1');
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:340px;background:' + (ok ? '#15191e' : '#7a1f17') + ';color:#fff;font:14px/1.4 system-ui,sans-serif;padding:12px 40px 12px 14px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    b.textContent = (ok ? 'Shop Helper: ' : 'Shop Helper could not finish: ') + text;
    const x = document.createElement('button'); x.textContent = '×'; x.style.cssText = 'position:absolute;right:8px;top:6px;background:none;border:0;color:#fff;font-size:20px;cursor:pointer'; x.onclick = () => b.remove(); b.append(x);
    document.body.append(b); setTimeout(() => b.remove(), 20000);
  }
  // ---------- price ticket: tabs opened by "Get prices" report the total back, then close ----------
  const ticket = order.price || null; // {r: request id, k: vendor key, keep: leave tab open (testing)}
  let knownPrice = null;               // set by a filler that computes the price itself (McMaster)
  // What each vendor's page shows, checked Dec 5 2026. Every reader returns the total for the whole order and the price per piece.
  const money1 = s => { const m = String(s || '').match(/\$\s*([\d,]+\.\d{2})/); return m ? +m[1].replace(/,/g, '') : null; };
  // visible text first; the raw page text after it, since background tabs sometimes skip drawing parts of the page
  const pageText = () => (document.body.innerText + '\n' + document.body.textContent).replace(/[ \t\u00a0\u2009\u202f]+/g, ' ');
  const PRICE = {
    'onlinemetals.com': () => { const t = pageText(); const m = t.match(/\$\s*([\d,]+\.\d\d)\s*\$\s*([\d,]+\.\d\d)\s*ea\./); if (!m) return null;
      const sticks = [...t.matchAll(/(\d+)" \(\d+ ft\)\s*\$\s*([\d,]+\.\d\d)/g)].map(x => ({ L: +x[1], price: +x[2].replace(/,/g, '') }));
      return { total: +m[1].replace(/,/g, ''), each: +m[2].replace(/,/g, ''), sticks }; },
    'midweststeelsupply.com': () => { const t = pageText(); const tot = t.match(/Cut Piece Total\s*\$\s*([\d,]+\.\d\d)/), ea = t.match(/Price Each:\s*\$\s*([\d,]+\.\d\d)/), st = t.match(/Total Stock Price:\s*\$\s*([\d,]+\.\d\d)/), n = t.match(/Consider ordering (\d+) stock size pieces/), L = t.match(/Stock Size:\s*(\d+) inches/);
      if (!tot) return null; const r = { total: +tot[1].replace(/,/g, ''), each: ea ? +ea[1].replace(/,/g, '') : null };
      if (st && n && L) r.stickDeal = { n: +n[1], L: +L[1], total: +st[1].replace(/,/g, '') }; return r; },
    'allmetalsinc.com': () => { const t = pageText(); const base = t.match(/Regular price\s*\$\s*([\d,]+\.\d\d)/); if (!base) return null; let each = +base[1].replace(/,/g, '');
      const tiers = [...t.matchAll(/Buy (\d+)\+/g)].map(m => +m[1]), dp = (t.match(/Discount Price([^\n]*)/) || [])[1]; const dprices = dp ? [...dp.matchAll(/\$\s*([\d,]+\.\d\d)/g)].map(m => +m[1].replace(/,/g, '')) : [];
      tiers.forEach((n, i) => { if (qty >= n && dprices[i]) each = dprices[i]; }); return { total: Math.round(each * qty * 100) / 100, each }; },
    'speedymetals.com': () => { const t = pageText(); const m = t.match(/By the Inch[\s\S]{0,120}?Base Price:\s*\$\s*([\d,]+\.\d\d)/); if (!m) return null; const perIn = +m[1].replace(/,/g, ''), each = Math.round(perIn * Math.ceil(up(len, 1 / 16) - 1e-9) * 100) / 100; // their cart bills each piece in whole inches (checked Dec 5 2026)
      const sticks = [...t.matchAll(/\n(\d+)"\s*\nPlus or Minus ([\d\/ -]+)"[\s\S]{0,40}?Price:\s*\$\s*([\d,]+\.\d\d)/g)].map(x => ({ L: +x[1] - (nums(x[2].replace('-', ' '))[0] || 0), price: +x[3].replace(/,/g, ''), nominal: +x[1] }));
      return { total: Math.round(each * qty * 100) / 100, each, est: true, sticks, note: 'Speedy lists $' + perIn.toFixed(2) + ' per inch and bills each piece in whole inches; any cut charge shows in their cart.' }; },
    'noxmetals.com': () => { const t = pageText(); const tot = t.match(/Regular total\s*\$\s*([\d,]+\.\d\d)/), ea = t.match(/\$\s*([\d,]+\.\d\d)\s*for 1 piece/); if (!tot) return null;
      const total = +tot[1].replace(/,/g, ''), each = ea ? +ea[1].replace(/,/g, '') : null; if (each && Math.abs(total - each) < 0.005 && qty > 1) return null;
      const sticks = [...t.matchAll(/(\d+)\s*[″"]\s*\n?\s*\$\s*([\d,]+\.\d\d)/g)].map(x => ({ L: +x[1], price: +x[2].replace(/,/g, '') })).filter(x => x.L >= 24);
      return { total, each, sticks, note: total < 180 ? 'Billed at their $180 minimum.' : '' }; },
    'metalsdepot.com': () => { const box = $('#custom-cut-modal'); const e = box && (box.innerText + ' ' + box.textContent).replace(/\s+/g, ' ').match(/\$\s*([\d,]+\.\d\d)\s*ea\./); if (!e) return null; const each = +e[1].replace(/,/g, ''); if (!each) return null; return { total: Math.round(each * qty * 100) / 100, each }; },
    'metalsupermarkets.com': () => { const m = pageText().match(/USD\s*\$\s*([\d,]+\.\d\d)/); if (!m) return null; const total = +m[1].replace(/,/g, ''); if (!total) return null; return { total, each: Math.round(total / qty * 100) / 100 }; }
  };
  // Every way this vendor can fill the order, cheapest first: cut to size, or full stock lengths you cut yourself.
  // A stock length only counts if it yields whole pieces after the saw kerf (order.saw = piece + kerf).
  const saw = +order.saw || len, r2 = x => Math.round(x * 100) / 100;
  const ftOf = L => (L % 12 ? (Math.round(L / 12 * 10) / 10) : L / 12) + "'";
  function optionsOf(p) {
    if (!p) return [];
    const out = [];
    if (p.total) out.push({ how: 'cut', label: 'Cut to size', total: p.total, each: p.each || r2(p.total / qty), est: !!p.est });
    (p.sticks || []).forEach(s => { const per = Math.floor((s.L - 0.125) / saw); if (per < 1 || !s.price) return; const n = Math.ceil(qty / per);
      out.push({ how: 'sticks', label: n + ' × ' + ftOf(s.nominal || s.L) + ' sticks, you cut', total: r2(n * s.price), each: r2(n * s.price / qty), est: !!p.est, rem: r2(s.L - per * saw), L: s.nominal || s.L, n }); });
    if (p.stickDeal) out.push({ how: 'sticks', label: p.stickDeal.n + ' × ' + ftOf(p.stickDeal.L) + ' sticks, you cut', total: p.stickDeal.total, each: r2(p.stickDeal.total / qty), L: p.stickDeal.L, n: p.stickDeal.n });
    return out.sort((a, b) => a.total - b.total);
  }

  // ---------- deals on the page: quantity price breaks and promotions. Read only: nothing is ever applied here. ----------
  // Seen Dec 6 2026: Midwest "Buy More and Save! 38 for $3.78 each" under Quantity; All Metals "Buy 3+ / 8+ / 21+" discount table;
  // Coremark "20% OFF METALS | USE CODE: CYBERMETALS | Valid: 11/30/26 - 12/07/26" bar with an Exclusions tooltip; Speedy "10% OFF" newsletter pop-up.
  const PROMO = /\d{1,2}\s*%\s*off|\$\s*\d+\s*off|promo|coupon|\bcode\b|free shipping|\bsale\b|holiday|cyber|black friday/i;
  function dealsOf() {
    const out = { breaks: [], promos: [] };
    try {
      const host = location.hostname.replace(/^www\./, '');
      if (/midweststeelsupply\.com$/.test(host)) { const q = $('#CWqtyInner'); const m = q && q.textContent.replace(/\s+/g, ' ').match(/(\d+)\s*for\s*\$\s*([\d,]+\.\d\d)\s*each/i); if (m) out.breaks.push({ n: +m[1], each: +m[2].replace(/,/g, '') }); }
      if (/allmetalsinc\.com$/.test(host)) { const t = document.body.innerText; const tiers = [...new Set([...t.matchAll(/Buy (\d+)\+/g)].map(m => +m[1]))], dp = (t.match(/Discount Price([^\n]*)/) || [])[1];
        const dps = dp ? [...dp.matchAll(/\$\s*([\d,]+\.\d\d)/g)].map(m => +m[1].replace(/,/g, '')) : []; tiers.forEach((n, i) => { if (dps[i]) out.breaks.push({ n, each: dps[i] }); }); }
      // promotions: short visible bits of text that talk about a discount, a code or free shipping
      const bits = []; const seen = new Set();
      $$('body *').forEach(e => { if (e.children.length > 4 || e.closest('footer,[data-mf-banner],form,select,table')) return; if (!vis(e) && !e.closest('[class*=popup],[class*=offer],[class*=promo],[class*=banner],[class*=modal]')) return; // pop-ups hide the fine print until opened
        const t = (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length < 6 || t.length > 300 || !PROMO.test(t) || seen.has(t)) return; seen.add(t);
        const tip = $$('[data-original-title],[title],[data-tooltip]', e.parentElement || e).map(x => x.getAttribute('data-original-title') || x.getAttribute('data-tooltip') || x.getAttribute('title') || '').find(x => /exclu|valid|applies/i.test(x)) || '';
        bits.push({ t, tip: tip.replace(/<[^>]+>/g, ' ').replace(/&lt;|&gt;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500) }); });
      // keep the fullest wording of each offer
      const keep = bits.filter(b => !bits.some(o => o !== b && o.t.length > b.t.length && o.t.length <= 300 && o.t.includes(b.t))).slice(0, 6);
      const day = s => { const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (!m) return ''; const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return y + '-' + String(m[1]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0'); };
      keep.forEach(({ t, tip }) => { const all = t + ' ' + tip; const p = { text: t.slice(0, 200), tip: tip.slice(0, 400) };
        const pc = all.match(/(\d{1,2})\s*%\s*off/i); if (pc) p.pct = +pc[1]; const usd = all.match(/\$\s*(\d+)\s*off/i); if (usd) p.off = +usd[1];
        const cd = t.match(/code[:\s]+([A-Z0-9][A-Z0-9-]{3,20})\b/) || t.match(/code[:\s]+([A-Za-z0-9-]{4,20})\b/i); if (cd && !/^(apply|below|here|at)$/i.test(cd[1])) p.code = cd[1];
        const v = all.match(/valid:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s*(?:[-–]|to|through|thru)\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i); if (v) { p.from = day(v[1]); p.until = day(v[2]); }
        else { const u = all.match(/(?:through|thru|until|ends|expires)\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i); if (u) p.until = day(u[1]); }
        const mn = all.match(/(?:orders?|purchases?)\s*(?:of|over|above)\s*\$\s*([\d,]+)/i); if (mn) p.min = +mn[1].replace(/,/g, '');
        p.reqs = [/newsletter|sign ?up|subscribe|e-?mail list|insider/i.test(t) && 'newsletter sign-up', /\baccount\b|log ?in|register|member|rewards/i.test(t) && 'an account', /survey|review/i.test(t) && 'a survey', /first order|new customers?/i.test(all) && 'first order only', /in-?store/i.test(t) && 'in store only'].filter(Boolean);
        p.ship = /free shipping/i.test(t); p.holiday = /holiday|cyber|black friday|christmas|xmas|thanksgiving|new year|labor day|memorial day|july 4|fourth of july|independence|veterans|presidents?'? day/i.test(all);
        p.inPrice = /reflected in (?:the )?(?:online )?pric/i.test(all); p.metalsOnly = /\bmetals?\b/i.test(t) && /material only|off metals/i.test(all); p.zones = /delivery zones?|qualified purchases within/i.test(all);
        if (p.pct || p.off || p.ship) out.promos.push(p); });
    } catch (e) {}
    return out;
  }
  function readPriceFull() {
    if (knownPrice) { const m = order.mc || {}; return { total: knownPrice, each: r2(knownPrice / qty), label: (m.bars ? m.bars + ' × ' + ftOf(m.ft * 12) + ' sticks, you cut' : 'Stock lengths'),
      opts: (m.byFt || []).map(x => ({ how: 'sticks', label: x.bars + ' × ' + ftOf(x.ft * 12) + ' sticks, you cut', total: x.cost, each: r2(x.cost / qty), est: false, L: x.ft * 12, n: x.bars })) }; }
    const k = Object.keys(PRICE).find(d => location.hostname === d || location.hostname.endsWith('.' + d));
    // report prices as they are: cut to size first (what was filled in), then this vendor's best full-stick price
    if (k) { try { const p = PRICE[k](); const o = optionsOf(p); if (!o.length) return null;
      const cut = o.find(x => x.how === 'cut'), stick = o.find(x => x.how === 'sticks'), main = cut || stick, other = cut ? stick : null;
      return { total: main.total, each: main.each, est: main.est, label: main.label, note: p.note || '', deals: dealsOf(), others: other ? [{ label: other.label, total: other.total, each: other.each, est: other.est }] : [],
        opts: o.slice(0, 10).map(x => ({ how: x.how, label: x.label, total: x.total, each: x.each, est: !!x.est, L: x.L || 0, n: x.n || 0 })) }; } catch (e) { return null; } }
    const p = readPrice(); return p ? { total: p, each: null, est: true, note: 'Read from the page; check what it covers.', deals: dealsOf() } : null;
  }
  function readPrice() {
    if (knownPrice) return knownPrice;
    const money = /\$\s*([\d,]+\.\d{2})/; const cands = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue; if (!money.test(t)) continue; const el = n.parentElement;
      if (!vis(el) || el.closest('header,nav,footer,[data-mf-banner]')) continue;
      const box = el.closest('tr,li,p,div') || el; const ctx = (box.innerText || '').slice(0, 200).toLowerCase(); const v = +t.match(money)[1].replace(/,/g, '');
      let s = 0; if (/total|subtotal|extended|your price/.test(ctx)) s += 3; if (/\beach\b|per |\/ft|\/lb|\/in|\bwas\b|list price|save|shipping|minimum|free|cart \(/.test(ctx)) s -= 2;
      cands.push({ v, s });
    }
    if (!cands.length) return null; cands.sort((a, b) => b.s - a.s || b.v - a.v); return cands[0].v;
  }
  async function report(res) {
    if (!ticket) return;
    if (order.mc) res.stickFt = order.mc.ft;
    if (res.status === 'ok') { let p = null; for (let i = 0; i < 20 && !(p && p.total); i++) { await sleep(1000); p = readPriceFull(); }
      if (p && p.total) { res.price = p.total; res.each = p.each || r2(p.total / qty); if (p.est) res.est = true; if (p.note) res.note = p.note; if (p.label) res.label = p.label; if (p.others && p.others.length) res.others = p.others; if (p.opts && p.opts.length) res.opts = p.opts; if (p.deals && (p.deals.breaks.length || p.deals.promos.length)) res.deals = p.deals; } else res.price = null; if (!p && /ryerson/.test(location.hostname) && /log ?in|sign ?in/i.test(document.body.innerText.slice(0, 3000))) res.status = 'login'; }
    if (res.status === 'ok' && !res.price && !ticket.keep) res.status = 'open';
    if (order.ship && res.status === 'ok' && res.price) {
      const k = Object.keys(SHIP).find(d => location.hostname === d || location.hostname.endsWith('.' + d)); let s = null;
      try { s = k ? await SHIP[k]() : { status: 'none' }; } catch (e) { s = { status: 'fail', text: String(e && e.message || e).slice(0, 80) }; }
      if (s && s.stage) { order.pend = res; order.shipStage = s.stage; save(); location.assign(s.stage); return; } // carries on in their cart
      res.ship = s; if (s && s.cartTotal && res.price && Math.abs(s.cartTotal - res.price) > 0.5) res.note = ((res.note || '') + ' Their cart showed $' + s.cartTotal.toFixed(2) + ' for this order before checkout.').trim();
    }
    try { GM_setValue('mfres:' + ticket.r + ':' + ticket.k, Object.assign({ at: Date.now(), url: location.href }, res)); } catch (e) {}
    if (!ticket.keep) setTimeout(() => { try { window.close(); } catch (e) {} }, 500);
  }
  function finish(ok, text) {
    report({ status: ok ? 'ok' : 'fail', text });
    const site = location.hostname.replace(/^www\./, '');
    const full = text + (ok ? ' Check it before you buy.' : ' This vendor probably updated their website, so the order helper needs a fix. Tell Claude: "Fix the order helper for ' + site + '." The link still opened the right page.');
    order.done = true; order.ok = ok; order.msg = (ok ? 'Shop Helper: ' : 'Shop Helper could not finish: ') + full; order.doneAt = Date.now(); order.shown = false;
    try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {}
    banner(ok, full);
  }
  const lenTxt = L => { const w = Math.floor(L + 1e-9), f = L - w; if (f && Math.abs(f * 16 - Math.round(f * 16)) > 1e-6) return (+L.toFixed(3)) + '"'; return w + (f ? ' ' + fracText(f) : '') + '"'; };

  // every finish the app offers, as vendor pages word it
  const FINISH_RE = { 'Hot rolled': /hot[ -]?roll|\bhr\b|hrpo/, 'Hot rolled annealed': /hot[ -]?roll|annealed/, 'Hot rolled annealed & pickled': /hot[ -]?roll|\bhrap\b|pickl/,
    'Hot rolled pickled & oiled': /pickled|p ?& ?o\b|\bhrpo\b/, 'Cold finished': /cold[ -]?(finish|drawn|roll)|\bc\.?f\.?\b|\bcd\b|\bcrs\b/, 'Cold drawn': /cold[ -]?(drawn|finish)|\bcd\b/,
    'Extruded': /extrud/, 'Rolled plate': /rolled plate|\bplate\b/, 'Cast tooling plate': /cast|mic[- ]?6|atp[- ]?5|tooling plate/, 'Precision milled plate': /precision (milled|machined)|milled plate/, 'Drawn tube': /drawn tub/,
    'Centerless ground': /centerless|ground/, 'Precision ground': /precision ground|ground/, 'Turned, ground & polished': /turned|\btg ?& ?p\b|\btgp\b|polished/, 'Turned & polished': /turned|\bt ?& ?p\b|polished/,
    'Polished #4 (brushed)': /#4|brushed/, 'Polished #8 (mirror)': /#8|mirror/, 'Mill finish 2B': /\b2b\b|mill finish/, 'Galvanized': /galvaniz/, 'Chrome plated': /chrome/,
    'Decarb-free': /decarb/, 'Drill rod (ground & polished)': /drill rod|ground ?& ?polished/, 'Oversize flat (machining stock)': /oversize|machining stock|saw ?cut/,
    'Cold rolled': /cold[ -]?roll|\bcr\b|\bcrs\b/, 'Cold rolled 2D (dull)': /\b2d\b|cold[ -]?roll/, 'Bright annealed (BA)': /bright[ -]?anneal|\bba\b/, 'Peeled': /peel/,
    'Polished #3': /#3\b/, 'Polished #6': /#6\b/, 'Polished #7': /#7\b/, 'Bead blasted': /bead[ -]?blast/, 'Galvannealed': /galvanneal/, 'Electro-galvanized': /electro[ -]?galv/, 'Galvalume': /galvalume/,
    'Painted / primed': /paint|primed/, 'Mill finish': /mill finish|\bmf\b/, 'Extruded tube': /extruded tub/, 'Anodized (clear)': /clear anodiz|anodiz[a-z]*[ (]*clear|anodized/, 'Anodized (black)': /black anodiz|anodiz[a-z]*[ (]*black/,
    'Brushed': /brush/, 'Polished': /polish/, 'Tread plate (diamond)': /tread|diamond plate/, 'Alclad': /alclad/, 'Cold drawn annealed': /cold[ -]?drawn/, 'Saw cut plate': /saw[ -]?cut/,
    'Sand cast': /sand[ -]?cast/, 'Pickled': /pickl/,
    'Continuous cast': /continuous|cont\.? cast/, 'Centrifugally cast': /centrifug/, 'Compression molded': /compression/, 'Skived': /skived/, 'Annealed': /anneal/, 'Cast': /\bcast\b/ };
  const ANY_FINISH = /hot[ -]?roll|cold[ -]?(finish|drawn|roll)|extrud|ground|turned|polished|\bcast\b|decarb|pickl|galvaniz|galvanneal|galvalume|chrome|mirror|brushed|skived|drill rod|anodiz|peel|bead[ -]?blast|bright[ -]?anneal|tread/;
  // heat-treat condition, as vendor pages word it
  const COND_RE = { 'Annealed (Condition A)': /anneal|cond(ition)?\.? ?a\b/, 'H900': /h ?900/, 'H1025': /h ?1025/, 'H1150': /h ?1150/, 'Hardened & tempered': /harden|heat[ -]?treat|tempered/,
    'As rolled': /as[ -]?rolled/, 'Annealed': /anneal/, 'Normalized': /normaliz/, 'Stress relieved': /stress[ -]?reliev/, 'Pre-hard (quenched & tempered)': /pre[ -]?hard|quench|\bq ?& ?t\b|heat[ -]?treat|harden/,
    'Soft (annealed)': /soft|anneal|\bo60\b/, 'Half hard': /half[ -]?hard|\bh02\b/, 'Hard': /\bhard\b|\bh04\b/, 'Quarter hard': /quarter[ -]?hard|1\/4 hard|\bh01\b/,
    'Three-quarter hard': /three[ -]?quarter[ -]?hard|3\/4 hard|\bh03\b/, 'Extra hard': /extra[ -]?hard|\bh06\b/, 'Spring': /spring|\bh08\b/, '1/4 hard': /1\/4 hard|quarter[ -]?hard/, '1/2 hard': /1\/2 hard|half[ -]?hard/,
    'Full hard': /full[ -]?hard/, 'H925': /h ?925/, 'H1075': /h ?1075/, 'H1100': /h ?1100/, 'H1150M': /h ?1150 ?m/, 'Spheroidize annealed': /spheroid/, 'Quenched & tempered': /quench|\bq ?& ?t\b/,
    'Normalized & tempered': /normaliz/, 'Pre-hardened': /pre[ -]?hard|harden/, 'As cast': /as[ -]?cast/, 'Solution treated & aged': /\bsta\b|solution treated|aged/ };
  const ANY_COND = /anneal|h ?9[02][05]|h ?10[27]5|h ?11[05]0|harden|normaliz|stress[ -]?reliev|pre[ -]?hard|quench|quarter[ -]?hard|half[ -]?hard|full[ -]?hard|extra[ -]?hard|spring|as[ -]?cast|solution treated|spheroid/;
  // any finish or condition the app adds later still matches, from the words of its name
  const autoRe = name => { const w = String(name).toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9#\/]+/).filter(x => x.length > 2 || /[#\d]/.test(x)).slice(0, 3);
    return w.length ? new RegExp(w.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ -]?\\w*[ -]?')) : null; };
  const finRe = n => n ? (FINISH_RE[n] || autoRe(n)) : null, condRe = n => n ? (COND_RE[n] || autoRe(n)) : null;
  // ---------- pick the right product on a vendor's search or category page ----------
  function mfPick(order) {
    const SHAPE = {
      round: [/\bround\b|\brod\b|\brd\b/, /tube|tubing|pipe|hex|square|flat|sheet|plate|angle|channel|rectangular/],
      square: [/\bsquare\b|\bsq\b/, /tube|tubing|pipe|hex|round|flat|sheet|plate|angle|channel/],
      flat: [/\bflat\b|rectangular bar|rectangle bar|\bbar\b/, /tube|tubing|pipe|hex|round|square|sheet|plate|angle|channel/],
      plate: [/\bplate\b|\bsheet\b/, /tube|tubing|pipe|round|rod|angle|channel/],
      tube: [/round tube|tube|tubing|pipe/, /square|rectangular|flat|sheet|plate|angle|channel/],
      sqtube: [/(square|rectangular) tub/, /round|flat|sheet|plate|angle|channel|pipe/],
      angle: [/\bangle\b/, /tube|tubing|pipe|round|rod|flat|sheet|plate|channel/]
    }[order.shape] || [/./, /$^/];
    const grade = String(order.grade || '').toLowerCase();
    // pages sold as "Sheet & Rod" count as rod when you want round, sheet when you want plate
    const combo = t => order.shape === 'round' ? t.replace(/sheets?\s*(&|and|-|\/)\s*rods?/g, 'rod') : order.shape === 'plate' ? t.replace(/sheets?\s*(&|and|-|\/)\s*rods?/g, 'sheet') : t;
    const matWords = { 'aluminum': /alumin/, 'stainless steel': /stainless|\bss\b/, 'carbon steel': /steel|\bcs\b|1018|a36|1045/, 'alloy steel': /4140|4340|alloy/, 'tool steel': /tool steel|\b(a2|d2|o1|s7|h13)\b/,
      'uhmw': /uhmw/, 'acetal (delrin)': /acetal|delrin/, 'nylon': /nylon/, 'brass': /brass/, 'bronze': /bronze/, 'copper': /copper/, 'titanium': /titanium/ }[String(order.mat || '').toLowerCase()];
    const host = location.hostname;
    const skip = el => el.closest('header,nav,footer,[role=navigation],.breadcrumb,.breadcrumbs,.pagination,.facets,.filters,aside');
    const links = [...document.querySelectorAll('a[href]')].filter(a => {
      try { const u = new URL(a.href); if (u.hostname !== host || u.href.split('#')[0] === location.href.split('#')[0]) return false; } catch (e) { return false; }
      if (skip(a)) return false; const r = a.getBoundingClientRect(); return r.width > 0 && r.height > 0;
    });
    // card text: walk up while the box holds only links to the same page
    const cardText = a => { let el = a, best = a; for (let i = 0; i < 5 && el.parentElement; i++) { el = el.parentElement;
        const hrefs = new Set([...el.querySelectorAll('a[href]')].map(x => x.href.split('#')[0])); if (hrefs.size > 2) break; best = el; }
      return (best.innerText + ' ' + (a.title || '') + ' ' + [...best.querySelectorAll('img[alt]')].map(i => i.alt).join(' ')).replace(/\s+/g, ' ').toLowerCase(); };
    // sizes in a product title: inch-marked numbers ( 1-1/4", 1.25 in, 1/2 inch ); else the first number before the material word
    const sizesOf = t => {
      const c = t.replace(/\$\s*[\d,]+(\.\d+)?/g, ' ').replace(/\d+(\.\d+)?\s*%/g, ' ').replace(/(part|item|sku|model)\s*(#|no\.?|number)?\s*:?\s*[\w-]+/g, ' ').replace(/\b\d{3,5}-t\d+\w*|\b(t|h)\d{1,4}\b/g, ' ').replace(/(\d)\s*-\s*(\d+\/\d+)/g, '$1 $2')
        .replace(/\[\s*\+\s*\/?\s*-[^\]]*\]/g, ' ').replace(/\d+(\.\d+)?\s*(?:"|”|''|in\b|inch(es)?|ft\.?|feet|')\s*(?:length|long|lg\b|lengths)/g, ' '); // bar lengths are not sizes
      const mm = [...c.matchAll(/(\d+(?:\.\d+)?)\s*mm\b/g)].map(m => +m[1] / 25.4).filter(x => x > 0 && x < 50);
      if (mm.length) return mm;
      const marked = [...c.matchAll(/(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)\s*(?:"|”|''|in\b|inch)/g)].map(m => nums(m[1])[0]).filter(x => x > 0 && x < 50);
      if (marked.length) return marked;
      const head = c.split(/alumin|stainless|steel|brass|bronze|copper|titanium|acetal|delrin|nylon|uhmw|plastic/)[0];
      const h = nums(head).filter(x => x > 0 && x < 50); if (h.length) return h.slice(0, 1);
      // titles like "Aluminum Round Bar 1-1/4 (Grade 6061)": drop grade numbers, take the first size
      const rest = c.replace(/\(?grade[^)]*\)?/g, ' ').replace(/\b\d{4}\b|\b(303|304l?|316l?|410|416|440c?|360|260|464|932|954|510|110|101|145)\b|\b17-4\b|\b15-5\b/g, ' ');
      return nums(rest).filter(x => x > 0 && x < 50).slice(0, 1);
    };
    const need = (order.dims || [])[0] || 0;
    const seen = new Map();
    for (const a of links) {
      const href = a.href.split('#')[0]; if (/\.(jpe?g|png|gif|webp|svg|pdf)(\?|$)/i.test(href)) continue; const t = cardText(a);
      if (t.length < 6 || t.length > 600) continue;
      let s = 0;
      { const t2 = combo(t); if (!SHAPE[0].test(t2) || SHAPE[1].test(t2)) continue; }
      s += 3;
      if (matWords) { if (!matWords.test(t)) continue; s += 2; }
      if (grade) { if (t.includes(grade)) s += 4; else s -= 2; }
      const sizes = sizesOf(t);
      const two = ['flat', 'plate'].includes(order.shape) && (order.dims || []).length >= 2 && sizes.length >= 2;
      if (two) { // thickness and width: both must be at least what's needed
        const n2 = [...order.dims].slice(0, 2).sort((x, y) => x - y), s2 = sizes.slice(0, 2).sort((x, y) => x - y);
        if (s2[0] + 0.0005 < n2[0] || s2[1] + 0.0005 < n2[1]) continue; s += 3 - Math.min(2, ((s2[0] - n2[0]) + (s2[1] - n2[1])) * 4);
      } else if (need && sizes.length) { const fit = sizes.filter(x => x + 0.0005 >= need); if (!fit.length) continue; const over = Math.min(...fit) - need;
        if (order.price && over > Math.max(0.13, need * 0.15)) continue; // a price for a much bigger bar would mislead
        s += 3 - Math.min(2, over * 4); }
      if (/\d\s*mm\b|metric/.test(t) && !order.metric) s -= 3;
      if (finRe(order.finish)) { if (finRe(order.finish).test(t)) s += 3; else if (ANY_FINISH.test(t)) s -= 3; }
      if (condRe(order.cond)) { if (condRe(order.cond).test(t)) s += 2; else if (ANY_COND.test(t)) s -= 2; }
      if (/sale|clearance|remnant|drop|scrap/.test(t)) s -= 1;
      if (/glass|\bgf\b|filled|blend|\baf\b|ptfe|moly|\bmds\b|uv-stab|527uv/.test(t) && !/glass|fill|blend|af|ptfe|moly|mds|uv/.test(grade)) s -= 3;
      const prev = seen.get(href); if (!prev || s > prev.score) seen.set(href, { a, score: s, text: t.slice(0, 140) });
    }
    let list = [...seen.values()].sort((x, y) => y.score - x.score);
    if (!list.length || list[0].score < 5) {
      // pass 2: the site's own menu (often hidden until hovered) names category pages like "Aluminum Round Bar - 6061"
      const menu = new Map();
      for (const a of document.querySelectorAll('a[href]')) {
        let u; try { u = new URL(a.href); } catch (e) { continue; } if (u.hostname !== host) continue;
        const t = (a.textContent + ' ' + (a.title || '')).replace(/\s+/g, ' ').trim().toLowerCase(); if (t.length < 4 || t.length > 120) continue;
        { const t2 = combo(t); if (!SHAPE[0].test(t2) || SHAPE[1].test(t2)) continue; } let s = 3;
        if (matWords) { if (!matWords.test(t)) continue; s += 2; }
        if (grade) { if (t.includes(grade)) s += 4; else if (/\b\d{3,4}\b/.test(t)) continue; }
        const href = u.href.split('#')[0]; const prev = menu.get(href); if (!prev || s > prev.score) menu.set(href, { a, score: s, text: t });
      }
      const m = [...menu.values()].sort((x, y) => y.score - x.score); if (m.length && m[0].score >= 5) list = m;
    }
    return list.length && list[0].score >= 5 ? list[0] : null;
  }

  // ---------- per-vendor fillers ----------
  const H = location.hostname.replace(/^www\./, '');
  const sites = {
    'onlinemetals.com': async () => {
      const cc = await waitFor(() => $('input[name=productLengthCustomCut]')); if (!cc) return [false, 'no custom-cut option on this page. Open the exact size product page.'];
      cc.click(); const L = await waitFor(() => { const e = $('#customCutLength'); return vis(e) && e; }, 8000); if (!L) return [false, 'the custom-cut box did not open.'];
      const l = up(len, 1 / 16); setVal(L, l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')); setVal($('.js_custom_modal_qty'), qty);
      const calc = $('.js-custom-cut-calculate-price'); if (calc) calc.click();
      return [true, 'custom cut ' + lenTxt(l) + ' × ' + qty + ' filled in.'];
    },
    'metalsdepot.com': async () => {
      const rows = await waitFor(() => { const r = $$('.product-row').filter(r => $('select.length-select', r)); return r.length && r; }); if (!rows) return [false, 'size list not found.'];
      const row = bestOption(rows, r => (r.innerText.split('Select Size')[0] || '').replace(/^\s*\S+\s+/, ''), need); if (!row) return [false, 'no size on this page is big enough.'];
      const s = $('select.length-select', row); setVal(s, 'custom_cut');
      const m = await waitFor(() => $$('.modal').find(vis), 8000); if (!m) return [false, 'the cut-to-size box did not open.'];
      const p = split(len, 1 / 8); setVal($('.custom-qty-input', m), qty); setVal($('.custom-len-ft-input', m), p.ft); setVal($('.custom-len-inch-input', m), p.inch);
      const f = $('.custom-len-fraction-input', m); const fo = f && p.frac ? [...f.options].find(o => o.text.trim() === fracText(p.frac)) : null; if (fo) setVal(f, fo.value);
      // the box can take the numbers before its price script is listening: wait, and enter them again until a price shows
      const priced = () => /\$\s*[\d,]+\.\d\d\s*ea\./.test((m.innerText + ' ' + m.textContent).replace(/\s+/g, ' ')) && !/\$\s*0\.00\s*ea\./.test(m.innerText);
      for (let i = 0; i < 5 && !priced(); i++) { await sleep(1200); if (priced()) break;
        setVal($('.custom-qty-input', m), qty); setVal($('.custom-len-ft-input', m), p.ft); setVal($('.custom-len-inch-input', m), p.inch); if (fo) setVal(f, fo.value); }
      return [true, (row.innerText.match(/[\d\-\/]+ inch[^\n]*/) || [''])[0].slice(0, 40) + ', ' + qty + ' pcs at ' + p.ft + ' ft ' + p.inch + (p.frac ? ' ' + fracText(p.frac) : '') + ' in filled in.'];
    },
    'midweststeelsupply.com': async () => {
      const s = await waitFor(() => $('#optionSel')); if (!s) return [false, 'size list not found.'];
      const t = pickSelect(s, need); if (!t) return [false, 'no size on this page is big enough.']; await sleep(600);
      const l = up(len, 1 / 16); setVal($('#lengthInput'), l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')); setVal($('#qtyInput'), qty);
      return [true, 'size ' + t + ', ' + lenTxt(l) + ' × ' + qty + ' filled in.'];
    },
    'speedymetals.com': async () => {
      const L = await waitFor(() => $('input[name=Length]')); if (!L) return [false, 'length box not found. Open the exact size product page.'];
      let box = L; for (let i = 0; i < 8 && box && !$('input[name=Quantity]', box); i++) box = box.parentElement;
      const p = split(len, 1 / 16); setVal(L, p.wholeIn); const f = $('select[name=LFraction]', box || document); if (f) setVal(f, p.fracIn ? fracText(p.fracIn) : '0');
      setVal($('input[name=Quantity]', box || document), qty);
      return [true, lenTxt(p.L) + ' × ' + qty + ' filled in. Price shows in the cart.'];
    },
    'allmetalsinc.com': async () => {
      const c = await waitFor(() => $('select[name="options[Cut Length]"]')); if (!c) return [false, 'cut length list not found.'];
      const p = split(len, 1 / 16); if (p.wholeIn > 96 || p.L > 96) return [false, 'pieces longer than 96" are not sold here.'];
      let whole = p.wholeIn, fr = p.fracIn; if (whole < 1) { whole = 1; fr = 0; }
      setVal(c, whole + '"');
      // picking a length switches the variant and redraws the form, so set fraction and quantity after it settles, and check
      for (let t = 0; t < 4; t++) {
        await sleep(1200);
        const f = $('select[name="properties[Additional Cut Length Fraction]"]'); if (f) setVal(f, '+' + (fr ? fracText(fr) : '0') + '"');
        const q = $$('input[name=quantity]').find(vis); if (q) setVal(q, qty);
        await sleep(800);
        const q2 = $$('input[name=quantity]').find(vis), c2 = $('select[name="options[Cut Length]"]');
        if (q2 && +q2.value === qty && c2 && c2.value === whole + '"') return [true, lenTxt(p.L) + ' × ' + qty + ' filled in.'];
        if (c2 && c2.value !== whole + '"') setVal(c2, whole + '"');
      }
      return [false, 'the quantity did not stay set. Enter ' + qty + ' pieces.'];
    },
    'coremarkmetals.com': async () => {
      const s = await waitFor(() => $('#attr1')); if (!s) return [false, 'size list not found.'];
      const t = pickSelect(s, need); if (!t) return [false, 'no size on this page is big enough.'];
      const radio = await waitFor(() => $$('input[name=skuNo]').find(r => /custom/i.test((r.closest('label,li,div,tr') || r.parentElement).innerText)), 8000);
      if (!radio) return [false, 'custom size option not found.']; radio.click();
      await waitFor(() => vis($('#lenFeet')), 5000); const p = split(len, 1 / 16);
      setVal($('#lenFeet'), p.ft); setVal($('#lenInches'), p.inch); if (p.frac) setVal($('#lenFraction'), String(p.frac)); setVal($('#cartQty'), qty);
      return [true, 'size ' + t + ', ' + p.ft + ' ft ' + p.inch + (p.frac ? ' ' + fracText(p.frac) : '') + ' in × ' + qty + ' filled in.'];
    },
    'metalsupermarkets.com': async () => {
      const a = await waitFor(() => $('#aDiamension')); if (!a) return [false, 'size filter not found.'];
      const o = bestOption([...a.options].filter(o => o.value !== 'all'), o => o.value, need.slice(0, 1)); if (!o) return [false, 'no size on this page is big enough.'];
      setVal(a, o.value);
      // picking the size redraws the table, which can wipe numbers typed too early: fill, wait, and fill again until a price shows
      const l = up(len, 1 / 16); const lt = l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
      let L = null, row = null, ok = false; await sleep(1500);
      for (let i = 0; i < 6 && !ok; i++) {
        L = await waitFor(() => $$('input.pro_length').find(vis), 8000); if (!L) return [false, 'length box not found.'];
        row = L; for (let j = 0; j < 8 && row && !$('input[name=sel_quantity]', row); j++) row = row.parentElement;
        const q = $('input[name=sel_quantity]', row || document);
        if (+L.value !== +lt) setVal(L, lt); if (q && +q.value !== qty) setVal(q, qty);
        await sleep(1500);
        const t = (row || document.body).innerText; ok = +L.value === +lt && q && +q.value === qty && /USD\s*\$\s*[1-9][\d,]*\.\d\d/.test(t);
      }
      return [true, 'size ' + o.value + '", ' + lenTxt(l) + ' × ' + qty + ' filled in.'];
    },
    'interstateplastics.com': async () => {
      const s = await waitFor(() => $('select[name=kitoptionpk]')); if (!s) return [false, 'size list not found.'];
      const t = pickSelect(s, need); if (!t) return [false, 'no size on this page is big enough.'];
      const ft = Math.ceil(totalIn / 12 - 1e-9); setVal($('input[name=qty]'), ft);
      const btn = $('#recalculateBtn'); const m = t + ', ' + ft + ' ft total (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + '; note the cut list at checkout). Check it before you buy.'; order.done = true; order.ok = true; order.msg = 'Shop Helper: ' + m; order.doneAt = Date.now(); order.shown = false; sessionStorage.setItem(KEY, JSON.stringify(order)); if (btn) btn.click();
      return [true, t + ', ' + ft + ' ft total (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + '; note the cut list at checkout).'];
    },
    'professionalplastics.com': async () => {
      // one product page holds several calculators (sheet, rod per ft, tube); open the one for this shape
      const qs = await waitFor(() => { const q = $$('input[id^=calc][id$=_qty]'); return q.length && q; }); if (!qs) return [false, 'quantity box not found.'];
      const calcs = qs.map(q => { const id = q.id.replace(/_qty$/, ''); const sizeSel = $('select[name="' + id + '_thickness"]') || $$('select[name^="' + id + '_"]')[0];
        const txt = sizeSel ? [...sizeSel.options].map(o => o.text).join(' ') : ''; return { id, q, sizeSel, txt }; });
      const want = { round: /\bDIA\b/i, tube: /\bO\.?D\b|\bI\.?D\b/i, square: /\bSQ|SQUARE/i, plate: /THICK/i, flat: /THICK|\bX\b/i }[order.shape] || /./;
      const c = calcs.find(x => want.test(x.txt) && !(order.shape === 'round' && /THICK/i.test(x.txt))) || calcs.find(x => vis(x.q));
      if (!c || !c.sizeSel) return [false, 'no calculator for this shape on the page.'];
      const btn = $$('button,a').find(b => (b.getAttribute('onclick') || b.getAttribute('href') || '').includes("showCalc('" + c.id + "')"));
      if (btn) btn.click(); else { const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window; if (typeof W.showCalc === 'function') { try { W.hideAllCalc && W.hideAllCalc(); W.showCalc(c.id); } catch (e) {} } }
      await sleep(500);
      const size = pickSelect(c.sizeSel, need.slice(0, 1)); if (!size) return [false, 'no size on this page is big enough.'];
      const type = $('select[name="' + c.id + '_type"]'); if (type && !type.value) { const o = [...type.options].find(o => o.value && !/select/i.test(o.text)); if (o) setVal(type, o.value); }
      await sleep(300);
      const perFt = /per ft|DIA|O\.?D/i.test((btn ? btn.textContent : '') + ' ' + c.txt);
      const ft = Math.ceil(totalIn / 12 - 1e-9); setVal(c.q, perFt ? ft : qty);
      return [true, size + ', ' + (perFt ? ft + ' ft total (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + '; they sell rod by the foot)' : 'qty ' + qty) + '.'];
    },
    'ryerson.com': async () => {
      // Ryerson is one app page: search box, then sidebar filters (radio buttons), then the product. Walk it in place.
      const onProduct = () => $('#quantity-uom-dropdown-uom');
      if (order.search && !onProduct()) {
        const box = await waitFor(() => $('#search-bar-input'), 15000); if (!box) return [false, 'search box not found.'];
        const words = [order.grade, String(order.mat || '').replace(/ \(.*\)/, '').toLowerCase(), { round: 'round bar', square: 'square bar', flat: 'flat bar', plate: 'plate', tube: 'round tube', sqtube: 'square tube', angle: 'angle' }[order.shape]].filter(Boolean).join(' ');
        order.ryHops = (order.ryHops || 0) + 1; save(); if (order.ryHops > 6) return [false, 'Ryerson kept reloading. Pick the bar by hand; the helper fills the quantity on the product page.'];
        if (!/\/store\/search/.test(location.pathname) || order.ryHops === 1) { // type the search once; the page reloads into results and this runs again
          box.focus(); setVal(box, words); ['keydown', 'keypress', 'keyup'].forEach(t => box.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })));
        }
        await waitFor(() => /Search Results for/.test(document.body.innerText), 15000); await sleep(2500);
        const HEADS = ['Product', 'Form', 'Shape', 'Primary Grade', 'Diameter', 'Side A', 'Side B', 'Gauge', 'Thickness', 'Width', 'Wall 1 - Inch', 'Length', 'Type', 'OD', 'ID - Inch'];
        const section = name => { const h = $$('span').find(x => x.childElementCount === 0 && x.textContent.trim() === name); if (!h) return null;
          let e = h; for (let k = 0; k < 6 && e.parentElement; k++) { e = e.parentElement; if ($$('input[type=radio],input[type=checkbox]', e).length) { const other = $$('span', e).some(x => x !== h && x.childElementCount === 0 && HEADS.includes(x.textContent.trim())); return other ? null : e; } } return null; };
        const options = sec => $$('input[type=radio],input[type=checkbox]', sec).map(inp => { let r = inp; for (let k = 0; k < 5 && r.parentElement; k++) { r = r.parentElement; if (r.innerText.trim()) break; } return { inp, t: r.innerText.trim().replace(/\s+/g, ' ') }; });
        const apply = async (name, test) => { let sec = section(name); if (!sec) return null;
          const live = x => test(x.t) && !/\s0$/.test(x.t); // skip options with no products
          let o = options(sec).find(live);
          if (!o) { const more = $$('button,a,span', sec).find(x => /view more/i.test(x.textContent)); if (more) { more.click(); await sleep(800); sec = section(name) || sec; o = options(sec).find(live); } }
          if (!o) return null; (o.inp.closest('label') || o.inp).click(); await sleep(3500); return o.t; };
        const shapeName = { round: /^Round\b/, square: /^Square\b/, flat: /^(Flat|Rectangle)\b/, plate: /^(Flat|Rectangle)\b/, tube: /^Round\b/, sqtube: /^(Square|Rectangle)\b/, angle: /^Angle\b/ }[order.shape];
        if (shapeName) await apply('Shape', t => shapeName.test(t));
        const sizeAt = (want) => t => { const n = nums(t)[0]; return n + 0.0005 >= want && n - want < 0.0005; }; // exact size first
        const dimSec = { round: 'Diameter', square: 'Side A', flat: 'Thickness', plate: 'Thickness', tube: 'OD', sqtube: 'Side A' }[order.shape];
        if (dimSec && need[0]) await apply(dimSec, sizeAt(need[0]));
        // read the result cards and take the first whose fields fit
        const cards = () => { const seen = new Set(); return $$('a[href^="/store/products/"]').filter(a => !seen.has(a.getAttribute('href')) && seen.add(a.getAttribute('href'))).map(a => {
          let e = a; for (let k = 0; k < 8 && e.parentElement; k++) { const p = e.parentElement; if (new Set($$('a[href^="/store/products/"]', p).map(z => z.getAttribute('href'))).size > 1) break; e = p; }
          return { a, t: e.innerText.replace(/\s+/g, ' ') }; }); };
        const field = (t, f) => { const m = t.match(new RegExp(f + '\\s+([\\d.]+)\\s*IN', 'i')); return m ? +m[1] : null; };
        const fits = c => { const t = c.t; if (order.grade) { const g = String(order.grade).toLowerCase(); if (!t.toLowerCase().includes(/^grade /.test(g) ? g : 'grade ' + g)) return false; }
          if (order.shape === 'round') { const d = field(t, 'Diameter'); return d != null && d + 0.0005 >= need[0] && d - need[0] < 0.26; }
          if (order.shape === 'square') { const a = field(t, 'Side A') ?? field(t, 'Thickness'); return a != null && a + 0.0005 >= need[0] && a - need[0] < 0.26; }
          if (order.shape === 'flat' || order.shape === 'plate') { const th = field(t, 'Thickness'), w = field(t, 'Width'); return th != null && th + 0.0005 >= need[0] && (!need[1] || (w != null && w + 0.0005 >= need[1])); }
          return true; };
        const hit = await waitFor(() => cards().find(fits), 8000);
        if (!hit) { order.done = true; save(); return [false, 'Ryerson shows no ' + what() + ' online. Call them: 855-793-7766.']; }
        hit.a.click(); const p = await waitFor(onProduct, 15000); if (!p) return [false, 'the product page did not open.'];
        await sleep(1500);
      }
      const u = await waitFor(onProduct); if (!u) return [false, 'quantity box not found. Open the exact size product page.'];
      setVal(u, 'IN'); await sleep(400); const tot = Math.ceil(totalIn - 1e-9); const box = $('#quantity-uom-input-uom'); setVal(box, tot);
      await sleep(1500); const shown = box ? +String(box.value).replace(/[^\d.]/g, '') : tot;
      const note = shown > tot + 0.5 ? ' Ryerson raised it to ' + shown + '" (' + +(shown / 12).toFixed(2) + ' ft, their full bar). Use Define Cut on this page to buy just ' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + '.' : ' Use Define Cut on this page if you want them cut to length.';
      return [true, tot + '" needed (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + ').' + note];
    },
    'mcmaster.com': async () => {
      // McMaster only honors filters reached through its own sidebar links, so walk them one at a time.
      // Each step is a real page load; the order rides along in sessionStorage.
      const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {} };
      const PART = /^\d{4,5}[A-Z]\d{1,4}$/;
      const go = href => { location.assign(new URL(href, location.href).href); return new Promise(() => {}); }; // page reloads; this run ends
      const ready = await waitFor(() => $$('a[href*="~"]').length > 5 || $$('a').some(a => PART.test(a.textContent.trim())) || $('input[class*=quantityInput]'), order.price && !order.price.keep ? 25000 : 20000); // background tabs load McMaster slowly
      // a price tab that opens hidden can stall on its very first McMaster page; later page loads work, so load it once more
      if (!ready && order.price && !order.price.keep) { report({ status: 'open', text: 'McMaster only loads with its page on screen.' }); return new Promise(() => {}); }
      if (!ready) return [false, 'the McMaster page did not load its filters.'];
      await sleep(1200);
      const pick = order.mc;
      // ---- final page: length chosen, set quantity ----
      if (pick) {
        const lenLinks = $$('a').filter(a => (a.getAttribute('href') || '').includes(pick.part + '-'));
        const onPart = location.pathname.toUpperCase().includes(pick.part.toUpperCase());
        const want = lenLinks.find(a => { const n = nums(a.textContent); return n.length === 1 && Math.abs(n[0] - pick.ft) < 1e-6; });
        if (onPart && want && !location.pathname.includes(want.getAttribute('href').replace(/\//g, ''))) return go(want.getAttribute('href'));
        const q = await waitFor(() => $$('input[class*=quantityInput]').find(vis), 10000);
        if (!onPart) return go('/' + pick.part + '/');
        if (!q) return [false, 'the quantity box was not found on the part page.'];
        setVal(q, pick.bars); knownPrice = Math.round(pick.cost * 100) / 100;
        const ftTxt = pick.ft === 0.5 ? '1/2' : String(pick.ft);
        const fin = pick.premium ? ' Only has ' + pick.finish + ' at this size, which costs more than plain bar.' : (order.finish && pick.finish && !(finRe(order.finish) || /$^/).test(pick.finish.toLowerCase()) ? ' Finish here: ' + pick.finish + '.' : '');
        return [true, pick.part + ': ' + pick.bars + ' × ' + ftTxt + ' ft bars (' + pick.per + ' pieces of ' + lenTxt(len) + ' per bar, ' + pick.per * pick.bars + ' total for your ' + qty + '). About $' + (pick.cost).toFixed(2) + '.' + fin];
      }
      // ---- catalog page: apply the next filter ----
      const links = $$('a').filter(a => /^[a-z0-9-]+~/.test(a.getAttribute('href') || ''));
      const group = key => links.filter(a => a.getAttribute('href').startsWith(key + '~'));
      const applied = key => new RegExp('/' + key + '~').test(location.pathname);
      const grade = String(order.grade || '').toLowerCase(), mat = String(order.mat || '').toLowerCase().replace(/ steel$/, '');
      if (grade && !location.pathname.toLowerCase().includes('material~' + grade)) {
        const g = group('material').find(a => a.textContent.toLowerCase().includes(grade));
        if (g) return go(g.getAttribute('href'));
        const m = group('material').find(a => mat && a.textContent.trim().toLowerCase().startsWith(mat));
        if (m && !applied('material')) return go(m.getAttribute('href'));
      }
      const shapeRe = { round: /^rod$/i, square: /^(square )?bar$/i, flat: /^(rectangular )?bar$/i, plate: /^(plate|sheet)$/i, tube: /^round tube$/i, sqtube: /^(square|rectangular) tube$/i, angle: /angle/i }[order.shape];
      // finish and condition filters McMaster offers: fabrication (hot rolled, cold drawn, annealed, hardened...), mechanical finish (ground, polished, turned), heat treatment
      if (finRe(order.finish) && !applied('fabrication') && !applied('mechanical-finish')) { const fb = group('fabrication').concat(group('mechanical-finish')).find(a => finRe(order.finish).test(a.textContent.toLowerCase())); if (fb) return go(fb.getAttribute('href')); }
      if (condRe(order.cond) && !applied('heat-treatment')) { const hb = group('heat-treatment').find(a => condRe(order.cond).test(a.textContent.toLowerCase())); if (hb) return go(hb.getAttribute('href')); }
      if (shapeRe && !applied('shape')) { const sh = group('shape').find(a => shapeRe.test(a.textContent.trim())); if (sh) return go(sh.getAttribute('href')); }
      const d = need;
      const steps = { round: [['diameter', d[0]]], square: [['thickness', d[0]], ['width', d[0]]], flat: [['thickness', d[0]], ['width', d[1]]], plate: [['thickness', d[0]]],
        tube: [['od', d[0]], ['wall-thickness', order.wall]], sqtube: [['width', d[0]], ['wall-thickness', order.wall]], angle: [['leg-length', Math.max(d[0] || 0, d[1] || 0)], ['thickness', d[2]]] }[order.shape] || [];
      for (const [key, v] of steps) {
        if (!v || applied(key)) continue;
        const opts = group(key).filter(a => !/mm/i.test(a.textContent));
        const best = bestOption(opts, a => a.textContent, [v]);
        if (best) return go(best.getAttribute('href'));
      }
      // ---- product table: pick the cheapest bar length that covers the cut list ----
      // With no finish picked, McMaster's default list can be all premium stock (mirror polished, ground, tight tolerance)
      // at many times the price of plain bar, so plain rows win whenever one fits; otherwise say what it is.
      const PREMIUM = /mirror|brushed|matte|polish|precision|ground|tight|ultra|super/i;
      const heads = $$('h2,h3');
      let bestRow = null; const byFt = {};
      for (const tbl of $$('table')) {
        const head = tbl.tHead ? tbl.tHead.innerText.replace(/\s+/g, ' ') : '';
        const fam = (heads.filter(x => x.compareDocumentPosition(tbl) & 4).pop() || {}).innerText || ''; let label = '';
        const lens = [...head.matchAll(/(\d+(?:\s+\d+\/\d+|\/\d+)?)\s*ft\.\s*Long/g)].map(m => nums(m[1])[0] || 0.5 * (m[1] === '1/2'));
        if (!lens.length) continue;
        for (const tr of tbl.tBodies ? [...tbl.tBodies].flatMap(b => [...b.rows]) : []) {
          const a = [...tr.querySelectorAll('a')].find(x => PART.test(x.textContent.trim()));
          if (!a) { const t = tr.innerText.replace(/\s+/g, ' ').trim(); if (t) label = t.slice(0, 40); continue; }
          const finishTxt = (label + ' ' + fam).trim(), premium = !order.finish && PREMIUM.test(finishTxt);
          // price cells follow the part number; only the first row carries "$", and "—" means that length is not sold
          const cells = [...tr.cells].map(c => c.innerText.trim()); const pi = cells.findIndex(c => PART.test(c));
          const prices = cells.slice(pi + 1).filter(c => /^\$?[\d,]+\.\d\d$|^—$/.test(c)).map(c => c === '—' ? null : +c.replace(/[$,]/g, ''));
          if (pi < 0 || prices.length !== lens.length) continue;
          lens.forEach((ft, i) => {
            if (prices[i] == null) return; const per = Math.floor((ft * 12 - 0.125) / len); if (per < 1) return;
            const bars = Math.ceil(qty / per), cost = bars * prices[i];
            // every length's best part, so the app can switch lengths without checking again
            const bf = byFt[ft]; if (!bf || (premium !== bf.premium ? !premium : cost < bf.cost - 0.005)) byFt[ft] = { ft, per, bars, cost, premium };
            if (order.stickFt && Math.abs(ft - order.stickFt) > 1e-6) return;
            const better = !bestRow || (premium !== bestRow.premium ? !premium : cost < bestRow.cost - 0.005);
            if (better) bestRow = { part: a.textContent.trim(), ft, per, bars, cost, premium, finish: label || fam.trim() };
          });
        }
      }
      if (!bestRow) return [false, 'no McMaster ' + (order.stickFt ? order.stickFt + ' ft ' : '') + 'bar fits ' + qty + ' × ' + lenTxt(len) + ' with these filters. Pick the part by hand.'];
      order.mc = Object.assign(bestRow, { byFt: Object.values(byFt).map(x => ({ ft: x.ft, bars: x.bars, cost: Math.round(x.cost * 100) / 100 })) }); save();
      return go('/' + bestRow.part + '/');
    },
    'noxmetals.com': async () => {
      // the materials page prices only in the cart; each diameter has a product page that shows the price, so go there
      if (/^\/materials\//.test(location.pathname)) {
        const prods = await waitFor(() => { const a = $$('a[href*="/products/"]').filter(a => /-[\d-]+x\d+-inch/.test(a.getAttribute('href'))); return a.length && a; }, 10000);
        if (prods) { const dia = a => { const m = a.getAttribute('href').match(/-(\d+(?:-\d+)?)x\d+-inch/); return m ? +m[1].replace('-', '.') : 0; };
          const best = prods.filter(a => dia(a) + 0.0005 >= (need[0] || 0)).sort((x, y) => dia(x) - dia(y))[0];
          if (best && !(order.price && dia(best) - need[0] > Math.max(0.13, need[0] * 0.15))) { location.assign(new URL(best.getAttribute('href'), location.href).href); return new Promise(() => {}); } }
      }
      const L = await waitFor(() => $$('input[id$="-length"]').find(vis)); if (!L) return [false, 'length box not found.'];
      // size pickers are dropdown buttons (diameter/thickness, width); open each and pick the smallest size that is big enough
      const choose = async (btn, want) => {
        btn.click(); const opts = await waitFor(() => { const o = $$('[role=option]').filter(vis); return o.length && o; }, 4000); if (!opts) return null;
        const best = bestOption(opts, o => o.textContent, [want]); if (!best) { btn.click(); return null; }
        ['pointerdown', 'pointerup'].forEach(t => best.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'mouse', button: 0 }))); best.click();
        await sleep(600); return best.textContent.trim();
      };
      const picked = [];
      const tb = $$('button[role=combobox]').find(b => /-(thickness|diameter)$/.test(b.id));
      if (tb && need[0]) { const r = await choose(tb, need[0]); if (!r) return [false, 'no size on this page is big enough.']; picked.push(r); }
      const wb = $$('button[role=combobox]').find(b => /-width$/.test(b.id)), wi = $$('input[id$="-width"]').find(vis);
      if (need[1] && wb) { const r = await choose(wb, need[1]); if (r) picked.push(r); } else if (need[1] && wi) { setVal(wi, need[1]); picked.push(need[1] + ' in wide'); }
      const l = up(len, 1 / 16); setVal($$('input[id$="-length"]').find(vis), l.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''));
      // the quantity box is redrawn after the length changes (its id carries the length), so set it after, then check it stuck
      let qOk = false;
      for (let i = 0; i < 6 && !qOk; i++) { await sleep(900); const q = $$('input[id$="-quantity"],input[id^="quantity-"]').find(vis); if (!q) continue; if (+q.value !== qty) setVal(q, qty); await sleep(400); qOk = +q.value === qty; }
      if (!qOk) return [false, 'the quantity box would not take ' + qty + '. Enter it by hand.'];
      return [true, (picked.length ? picked.join(' × ') + ', ' : '') + lenTxt(l) + ' × ' + qty + ' filled in.'];
    }
  };

  // ---------- real shipping (asked for by Material Shopper with order.ship) ----------
  // Puts this order in the vendor's cart, reads their shipping quote for the shop's ZIP, then takes that line back out.
  // It never checks out. If the cart already holds other things it stops, since their quote would cover those too.
  // How each cart quotes was checked by hand on Dec 5 2026.
  const SHIPTO = { zip: '38002', city: 'Arlington', state: 'TN' };
  const ratesOf = list => { const r = list.filter(x => x && x.price != null && isFinite(x.price) && !/will ?call|pick ?up|our location|collect|unavailable|your .*account/i.test(x.name));
    if (!r.length) return null; const gr = r.filter(x => /ground|truck|freight|ltl/i.test(x.name)), best = (gr.length ? gr : r).slice().sort((a, b) => a.price - b.price)[0];
    return { cost: best.price, name: best.name.replace(/\s+/g, ' ').trim().slice(0, 40), rates: r.slice(0, 8).map(x => ({ name: x.name.replace(/\s+/g, ' ').trim().slice(0, 40), price: x.price })) }; };
  const docOf = async (u, init) => new DOMParser().parseFromString(await (await fetch(u, Object.assign({ credentials: 'same-origin' }, init || {}))).text(), 'text/html');
  const clickAdd = async (root) => { const b = await waitFor(() => $$('button,input[type=submit],a', root || document).find(x => vis(x) && /add to cart/i.test(x.innerText || x.value || '')), 6000); if (!b) return false; b.click(); return true; };
  // add with the button in the cut-to-size box, wait until their cart shows the line, then go on in the cart page
  async function addThenCart(cart, line, btnSel) {
    const n = async () => $$(line, await docOf(cart)).length;
    if (await n()) return { status: 'busy' };
    for (let tries = 0; tries < 2; tries++) {
      const b = $$(btnSel).find(vis); if (b) b.click(); else if (!await clickAdd($$('.modal').find(vis))) return { status: 'fail', text: 'add-to-cart button not found' };
      for (let i = 0; i < 12; i++) { await sleep(1000); if (await n()) return { stage: cart }; }
    }
    return { status: 'fail', text: 'their cart did not take the order' };
  }
  const SHIP = {
    // their cart quotes by ZIP, city and state with one form post, so all of it runs from here
    'midweststeelsupply.com': async () => {
      const keys = d => $$('#formUpdateCart input[name^="remove["]', d).map(i => i.name);
      const before = keys(await docOf('/store/cart.php')); if (before.length) return { status: 'busy' };
      const f = $('#CWformAddToCart'); if (!f) return { status: 'fail', text: 'add-to-cart form not found' };
      const fd = new FormData(f); fd.set('cartsubmit', '1'); await fetch(f.action, { method: 'POST', body: fd, credentials: 'same-origin' });
      const cd = await docOf('/store/cart.php'); const added = keys(cd).filter(k => !before.includes(k));
      let out = null;
      try { const cf = $('form[action*=CWshipEstimate]', cd); if (cf) { const q = new FormData(cf); q.set('shipzip', SHIPTO.zip); q.set('shipcity', SHIPTO.city); q.set('shipstate', SHIPTO.state); q.set('customer_dock', '1'); q.delete('customer_residential'); q.set('submitZip', 'Get Rates');
        const rd = await docOf('/store/cart.php', { method: 'POST', body: q });
        out = ratesOf($$('.CWshipOption:not(.cw-ship-hidden)', rd).map(e => { const n = $('.CWshipName', e); const t = e.textContent.replace(/\s+/g, ' ').trim(); return { name: (n ? n.textContent : t.split('$')[0]).trim(), price: money1(t) }; })); } }
      finally { for (const k of added) { const d2 = await docOf('/store/cart.php'); const u = new FormData($('#formUpdateCart', d2)); [...u.keys()].filter(x => /^remove\[/.test(x)).forEach(x => u.delete(x)); u.set(k, 'Delete'); await fetch('/store/cart.php', { method: 'POST', body: u, credentials: 'same-origin' }); } }
      return out ? Object.assign({ status: 'ok' }, out) : { status: 'fail', text: 'no shipping rates came back' };
    },
    // Shopify store: add with their button, ask the cart API for rates, remove the line by its key
    'allmetalsinc.com': async () => {
      const before = await (await fetch('/cart.js')).json(); if (before.item_count) return { status: 'busy' };
      if (!await clickAdd()) return { status: 'fail', text: 'add-to-cart button not found' };
      let c = null; for (let i = 0; i < 20; i++) { await sleep(500); c = await (await fetch('/cart.js')).json(); if (c.item_count) break; }
      let out = null;
      try { if (c && c.item_count) { const qs = 'shipping_address[zip]=' + SHIPTO.zip + '&shipping_address[country]=United%20States&shipping_address[province]=Tennessee';
        for (let i = 0; i < 4 && !out; i++) { const r = await (await fetch('/cart/shipping_rates.json?' + qs)).json().catch(() => null); if (r && Array.isArray(r.shipping_rates)) out = ratesOf(r.shipping_rates.map(x => ({ name: x.name, price: +x.price }))); if (!out) await sleep(1500); } } }
      finally { const now = await (await fetch('/cart.js')).json(); for (const it of now.items || []) await fetch('/cart/change.js', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.key, quantity: 0 }) }); }
      return out ? Object.assign({ status: 'ok', cartTotal: c && c.total_price ? c.total_price / 100 : 0 }, out) : { status: 'fail', text: 'no shipping rates came back' };
    },
    // these two quote on their cart page: add here, then carry on in the cart (see shipStage below)
    'metalsdepot.com': async () => addThenCart('/catalog/cart', 'a.removeFromCart', '#add-to-cart-custom'),
    'onlinemetals.com': async () => addThenCart('/en/cart', 'a.js-remove-entry', '.js_custom_cut_addtocart')
  };
  // on the cart page: read the quote, remove the line that was added, then hand the price and shipping back
  const CART = {
    'metalsdepot.com': async () => {
      const calc = await waitFor(() => $$('button,a').find(b => vis(b) && /calculate shipping/i.test(b.innerText)), 10000); if (calc) calc.click();
      const z = await waitFor(() => { const e = $('#shipping_postal_code'); return vis(e) && e; }, 8000); if (!z) return { status: 'fail', text: 'shipping calculator not found' };
      setVal(z, SHIPTO.zip); const t = $('#shipping-address-type'); if (t) setVal(t, 'business');
      const rows = await waitFor(() => { const r = $$('.shipping-calc-row').filter(e => /\$\s*[\d,]+\.\d\d/.test(e.textContent)); return r.length && r; }, 25000);
      const out = rows ? ratesOf(rows.map(e => { const n = $('.shipping-calc-option-name', e); return { name: (n ? n.textContent : e.textContent.split('$')[0]).trim(), price: money1(e.textContent) }; })) : null;
      for (const h of [...new Set($$('a.removeFromCart').map(a => a.href))]) { try { await fetch(h, { credentials: 'same-origin' }); } catch (e) {} }
      return out ? Object.assign({ status: 'ok' }, out) : { status: 'fail', text: 'no shipping rates came back' };
    },
    'onlinemetals.com': async () => {
      const read = () => { const l = $$('#shipping-options .dropdown-menu label').map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(x => /\$/.test(x)); return l.length && l; };
      let l = await waitFor(read, 6000);
      if (!l && (order.zipTries || 0) < 2) { const z = await waitFor(() => { const e = $('#pincodeInput'); return vis(e) && e; }, 8000);
        if (z) { order.zipTries = (order.zipTries || 0) + 1; save(); setVal(z, SHIPTO.zip); let b = z; let btn = null; for (let i = 0; i < 4 && b && !btn; i++) { b = b.parentElement; btn = b && $$('button,a,input[type=button],input[type=submit]', b).find(x => /update/i.test(x.innerText || x.value || '')); }
          if (btn) { btn.click(); l = await waitFor(read, 15000); } } }
      const out = l ? ratesOf(l.map(x => ({ name: x.replace(/^\$\s*[\d,]+\.\d\d\s*-\s*/, ''), price: money1(x) }))) : null;
      const res = out ? Object.assign({ status: 'ok' }, out) : { status: 'fail', text: 'no shipping rates came back' };
      // removing the line reloads the page, so keep the answer and hand it back after the reload (shipStage 'report')
      const rm = $$('a.js-remove-entry'); if (rm.length !== 1) return res;
      order.shipOut = res; order.shipLine = 'a.js-remove-entry'; order.shipStage = 'report'; save(); rm[0].click(); return { pending: true };
    }
  };
  async function shipStage() {
    let s = null;
    if (order.shipStage === 'report') { // back after removing the added line: make sure it is gone, then answer
      await sleep(2500); const left = $$(order.shipLine || 'none-such');
      if (left.length === 1 && (order.rmTries || 0) < 2) { order.rmTries = (order.rmTries || 0) + 1; save(); left[0].click(); return; }
      s = Object.assign({}, order.shipOut || { status: 'fail', text: 'lost the quote' }); if (left.length) s.left = true;
    } else {
      const k = Object.keys(CART).find(d => H === d || H.endsWith('.' + d));
      try { s = k ? await CART[k]() : { status: 'fail', text: 'not a cart page' }; } catch (e) { s = { status: 'fail', text: String(e && e.message || e).slice(0, 80) }; }
      if (s && s.pending) return; // the page reloads; this carries on from there
    }
    const res = Object.assign({}, order.pend || { status: 'ok' }, { ship: s }); order.shipStage = null; order.pend = null; order.shipOut = null; save();
    try { GM_setValue('mfres:' + ticket.r + ':' + ticket.k, Object.assign({ at: Date.now(), url: location.href }, res)); } catch (e) {}
    if (!ticket.keep) setTimeout(() => { try { window.close(); } catch (e) {} }, 500);
  }

  // ---------- Tool Shopper: find a cutting tool by its specs on a distributor's site (read only) ----------
  // order.kind 'tool', order.tool = { q: search words, type, specs: [{ k, v, must }], n: how many to return }.
  // Checked by hand Dec 6 2026: MSC search pages carry filter links (?refinements=Name:Value--Name:Value) and the
  // listing titles spell out the specs; product pages carry PowerReviews reviews. Grainger search shows product cards
  // with a spec list, price and arrival date; its product pages state the flute count and full specs, no reviews.
  const TOOL = order.tool && typeof order.tool === 'object' ? order.tool : null;
  const TOOLSPEC = {
    dia: /^(mill|drill bit|milling|cutting|reamer|tool)?\s*(diameter|size|dia)\b.*\(inch\)$|^(mill|milling|drill bit|cutting) diameter$|^drill bit size \(inch\)$/i,
    flutes: /^number of flutes$/i, material: /^(end mill|drill bit|tap|reamer|tool|cutting tool|insert)?\s*material$/i, coating: /^coating/i, loc: /^(length of cut|flute length|thread length|cutting length)( \(inch\))?$/i,
    oal: /^overall length( \(inch\))?$/i, shank: /^(shank|body) diameter( \(inch\))?$/i, helix: /^helix angle$/i, radius: /(corner|nose) radius( \((decimal )?inch\))?$/i,
    thread: /^thread size$/i, point: /^point angle$/i,
    // added Dec 6 2026 with the longer tool list (chamfer mills, countersinks, reamers, saws, inserts, holders)
    angle: /^(included|countersink|chamfer) angle$/i, width: /^(groove |cutting |cut )?width( \(inch\))?$/i, thick: /^(blade )?thickness( \(inch\))?$/i,
    teeth: /^number of teeth$/i, arbor: /^arbor hole( diameter)?( \(inch\))?$/i, series: /^collet series$/i, taper: /^(taper size|shank taper|taper)$/i,
    gage: /^gage length( \(inch\))?$/i, reach: /^(reach length|reach|length below shank)( \(inch\))?$/i, minbore: /^min(imum)? bore( diameter)?( \(inch\))?$/i,
    // Dec 6 2026: every dimension of every tool (pilots, inserts' inscribed circle, groove and bore depth, holder noses)
    pilot: /^(pilot|drill point|point) diameter( \(inch\))?$/i, ic: /^(inscribed circle|i\.?c\.?)( \((decimal )?inch\))?$/i,
    depth: /^max(imum)?\.? (groove |bore |boring |cutting )?depth( of cut)?( \(inch\))?$/i, nose: /^nose diameter( \(inch\))?$/i
  };
  // how close a size has to be: reamers to the tenth, everything else within half a thou
  const tolOf = k => k === 'dia' && TOOL && /reamer/i.test(TOOL.type || '') ? 0.00005 : 0.0006;
  const numIn = x => { const n = nums(String(x).replace(/"/g, ' ')); return n.length ? n[0] : NaN; };
  const norm = x => String(x == null ? '' : x).toLowerCase().replace(/[^a-z0-9./#-]+/g, ' ').trim();
  // the specs a title or spec list states
  function specsOf(text, table) {
    // metric listings ("6mm Dia", "0.5 mm Corner Radius") read as inches, so one set of rules covers both
    const t = ' ' + String(text || '').replace(/[″”]/g, '"').replace(/\s+/g, ' ').replace(/(?<![xX]\s?)\b(\d+(?:\.\d+)?)\s*mm\b/gi, (m, n) => +(n / 25.4).toFixed(5) + '"').replace(/(\d)"-(\d)/g, '$1-$2') + ' ', o = {}; // Haas writes 1/4"-20
    // only the size right before the mark counts: "RUSHMORE 102737 1/2\" Size" is 1/2, not 102737-1/2
    const inch = re => { const m = t.match(re); if (!m) return undefined; const z = String(m[1]).trim().match(/(?:^|[^\d.\/])((?:\d{1,2}[ -])?\d+\/\d+|\d*\.\d+|\d+)$/); return z ? numIn(z[1]) : numIn(m[1]); };
    o.dia = inch(/([\d./ -]+)"\s*(?:Ø|Diam?\b|Diameter\b|Mill Dia|Size\b)/i); if (o.dia === undefined && /drill|reamer|collet|countersink|spot|counterbore|saw|holder/i.test(t)) o.dia = inch(/(?:^|[ ,])(\d+(?:[ -]\d+\/\d+|\/\d+|\.\d+)?|\.\d+)"/);
    // end mills sold as "4 Piece 1/2\" 4 Flute ..." (Travers): the first size that isn't a length is the diameter
    if (o.dia === undefined && /end ?mill/i.test(t)) o.dia = inch(/(?:^|[ ,])(\d+(?:[ -]\d+\/\d+|\/\d+|\.\d+)?|\.\d+)"(?!\s*(?:LOC|OAL|Shank|Reach|Corner|Radius|Length|Overall|Flute Length|Neck))/i); // drill titles often start with the size
    o.loc = inch(/([\d./ -]+)"\s*(?:LOC|Flute Length|Length of Cut|Thread Length)/i); o.oal = inch(/([\d./ -]+)"\s*OAL/i); o.shank = inch(/([\d./ -]+)"\s*Shank Dia/i); if (o.shank === undefined) o.shank = inch(/([\d./ -]+)"\s*(?:Smooth |Weldon |Straight )?Shank\b(?!\s*Length)/i);
    o.radius = inch(/([\d./ -]+)"\s*Corner Radius/i); if (o.radius === undefined) o.radius = inch(/(\.\d+|\d+\/\d+)\s*(?:in\.?\s*)?(?:CORNER RADIUS|CORNER RAD|CR)\b/i); if (o.radius === undefined) o.radius = inch(/([\d./ -]+)"\s*Radius\b/i);
    const fl = t.match(/(\d+)\s*Flutes?\b/i); if (fl) o.flutes = +fl[1];
    const hx = t.match(/(\d+(?:-\d+)?)\s*deg\s*Helix/i); if (hx) o.helix = hx[1];
    o.material = /solid carbide|\bcarbide\b/i.test(t) ? 'carbide' : /cobalt/i.test(t) ? 'cobalt' : /high speed steel|\bhss\b/i.test(t) ? 'hss' : undefined;
    if (/uncoated|bright finish/i.test(t)) o.coating = 'uncoated'; else { const ct = t.match(/([A-Za-z][A-Za-z/+-]{1,14})\s*(?:Finish|Coated|Coating)\b/); if (ct) o.coating = ct[1].toLowerCase();
      else { const cn = t.match(/\b(AlTiN|TiAlN|TiCN|TiN|AlCrN|ZrN|DLC|nACo|Black Oxide|Diamond)\b/i); if (cn) o.coating = cn[1].toLowerCase(); } }
    o.end = /\bball\b/i.test(t) ? 'ball' : /corner radius/i.test(t) ? 'corner radius' : /\bsquare\b/i.test(t) ? 'square' : undefined;
    const pa = t.match(/(\d{2,3})\s*(?:°|deg)\s*(?:point|included)/i) || t.match(/point angle:?\s*(\d{2,3})/i) || t.match(/\b(90|118|120|130|135|140|142|145|150)\s*°/); if (pa) o.point = +pa[1];
    // drills and taps: the kind, as their titles name it
    o.dtype = /jobber/i.test(t) ? 'jobber length' : /screw machine|stub/i.test(t) ? 'screw machine length' : /taper length/i.test(t) ? 'taper length' : /spotting|spot drill/i.test(t) ? 'spotting' : /center drill|combined drill/i.test(t) ? 'center drill' : undefined;
    o.tstyle = /spiral point|gun tap/i.test(t) ? 'spiral point' : /spiral flute/i.test(t) ? 'spiral flute' : /thread forming|roll form|forming tap/i.test(t) ? 'thread forming' : /hand tap|straight flute/i.test(t) ? 'hand (straight flute)' : undefined;
    o.chamfer = /semi-?bottoming|mod(?:ified|\.)? ?bottoming/i.test(t) ? 'semi-bottoming' : /bottoming/i.test(t) ? 'bottoming' : /\bplug\b/i.test(t) ? 'plug' : /\btaper\b(?! length)/i.test(t) ? 'taper' : undefined;
    // longer tool list: read what the titles say
    o.width = inch(/([\d./ -]+)"\s*(?:Groove |Cutting |Cut )?Width/i); o.thick = inch(/([\d./ -]+)"\s*(?:Blade )?Thick/i); o.arbor = inch(/([\d./ -]+)"\s*Arbor/i);
    o.pilot = inch(/([\d./ -]+)"\s*Pilot\b/i); o.ic = inch(/([\d./ -]+)"\s*(?:I\.?C\.?|Inscribed Circle)\b/i); o.nose = inch(/([\d./ -]+)"\s*Nose Dia/i); o.depth = inch(/([\d./ -]+)"\s*Max(?:imum)?\.?\s*(?:Groove |Bore |Boring |Cutting )?Depth/i);
    o.gage = inch(/([\d./ -]+)"\s*Gage Length/i); o.reach = inch(/([\d./ -]+)"\s*(?:Reach|Length Below Shank|LBS)\b/i); o.minbore = inch(/([\d./ -]+)"\s*Min(?:imum)?\.? Bore/i);
    const tt = t.match(/(\d+)\s*Teeth/i); if (tt) o.teeth = tt[1];
    const an = t.match(/(\d{2,3})\s*(?:°|deg)\s*(?:Included|Chamfer|Countersink)?\s*(?:Angle)?/i); if (an && !/point/i.test(t.slice(an.index, an.index + 30))) o.angle = an[1];
    if (o.point === undefined && o.angle && /spot|center drill/i.test(t)) o.point = +o.angle;
    o.rstyle = /spiral flute/i.test(t) ? 'spiral flute' : /straight flute/i.test(t) ? 'straight flute' : undefined;
    const er = t.match(/\bER\s?-?(8|11|16|20|25|32|40|50)\b/i); if (er) o.series = 'er' + er[1];
    const tp = t.match(/\b(CAT\s?40|CAT\s?50|BT\s?30|BT\s?40|HSK\s?-?63\s?A?|R8|NMTB\s?40)\b/i); if (tp) o.taper = tp[1].replace(/[\s-]/g, '').toLowerCase();
    const cd = t.match(/(?:^|\s)#\s?(\d{1,2})\b(?!-)/); if (cd && /center drill|combined drill/i.test(t)) o.cdsize = '#' + cd[1];
    o.bmat = /carbide/i.test(t) ? 'carbide' : /heavy metal|tungsten/i.test(t) ? 'heavy metal' : /\bsteel\b/i.test(t) ? 'steel' : undefined;
    const iso = t.match(/\b([CDKRSTVW][A-Z]{3})\s*-?\s*(\d{3,6})/); if (iso) o.iso = (iso[1] + iso[2]).toLowerCase();
    const th = t.match(/(#\d+-\d+|\d+\/\d+-\d+|\d+-\d+|M\d+(?:\.\d+)?\s*x\s*[\d.]+)/i); if (th) o.thread = th[1].replace(/\s+/g, '').toLowerCase();
    if (table) Object.entries(table).forEach(([k, v]) => { const key = Object.keys(TOOLSPEC).find(x => TOOLSPEC[x].test(k.trim())); if (!key) return;
      if (['dia', 'loc', 'oal', 'shank', 'radius', 'width', 'thick', 'arbor', 'gage', 'minbore', 'reach', 'shlen', 'pilot', 'ic', 'depth', 'nose'].includes(key)) { const n = /\d\s*mm/.test(v) ? numIn(v) / 25.4 : numIn(v); if (isFinite(n)) o[key] = n; } else if (key === 'flutes') { const n = parseInt(v, 10); if (n) o.flutes = n; }
      else if (key === 'material') o.material = /carbide/i.test(v) ? 'carbide' : /cobalt/i.test(v) ? 'cobalt' : /high speed|hss/i.test(v) ? 'hss' : norm(v);
      else if (key === 'coating') o.coating = /uncoated|bright/i.test(v) ? 'uncoated' : norm(v); else if (key === 'point' || key === 'helix' || key === 'angle' || key === 'teeth') { const n = String(v).match(key === 'teeth' ? /\d+/ : /\d{2,3}/); if (n) o[key] = key === 'point' ? +n[0] : n[0]; }
      else if (key === 'series') { const m = String(v).match(/ER\s?-?(\d+)/i); if (m) o.series = 'er' + m[1]; } else if (key === 'taper') o.taper = norm(v).replace(/[\s-]/g, '');
      else o[key] = norm(String(v).split(/\s{2,}|\n/)[0]).slice(0, 60); }); // Grainger puts tooltip text in the value
    return o;
  }
  // how each asked-for spec compares: ok, miss, or unknown (the listing does not say)
  function matchOf(o, specs) {
    return specs.map(sp => { let got = o[sp.k]; let st = 'unknown';
      if (sp.k === 'iso' && got) { const a = norm(got).replace(/[^a-z0-9]/g, ''), b = norm(sp.v).replace(/[^a-z0-9]/g, ''); return { k: sp.k, st: a === b || a.startsWith(b) || b.startsWith(a) ? 'ok' : 'miss', must: !!sp.must, got: String(got) }; }
      if (got === undefined && ['grade', 'chip', 'iso', 'brand', 'code', 'screw'].includes(sp.k) && o._title) { const a = norm(o._title).replace(/[^a-z0-9]/g, ''), b = norm(sp.v).replace(/[^a-z0-9]/g, ''); return { k: sp.k, st: b && a.includes(b) ? 'ok' : 'unknown', must: !!sp.must, got: '' }; }
      if (got !== undefined && got !== null && got !== '') { if (typeof got === 'number') { const w = numIn(sp.v); st = sp.k === 'reach' ? (got >= w - 0.0006 && got <= w + Math.max(0.25, w / 4) ? 'ok' : 'miss') : sp.k === 'shlen' ? (Math.abs(got - w) <= 0.125 + 0.0006 ? 'ok' : 'miss') : Math.abs(got - w) < tolOf(sp.k) ? 'ok' : 'miss'; }
        else if (sp.k === 'taper') st = norm(got).replace(/[\s-]/g, '') === norm(sp.v).replace(/[\s-]/g, '') ? 'ok' : 'miss';
        else if (sp.k === 'series') st = norm(got).replace(/[\s-]/g, '') === norm(sp.v).replace(/[\s-]/g, '') ? 'ok' : 'miss';
        else if (sp.k === 'thread') { const t = x => norm(x).replace(/npt|unc|unf|\s+/g, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); st = t(got) === t(sp.v) ? 'ok' : 'miss'; } // M8x1 is not M8x1.25
        else if (['chamfer', 'dtype', 'tstyle', 'material', 'rstyle', 'series', 'cdsize', 'bmat', 'angle', 'teeth'].includes(sp.k)) st = norm(got) === norm(sp.v) ? 'ok' : 'miss'; // semi-bottoming is not bottoming
        else { const a = norm(got), b = norm(sp.v); st = a === b || a.includes(b) || b.includes(a) ? 'ok' : 'miss'; } }
      return { k: sp.k, st, must: !!sp.must, got: got === undefined ? '' : String(got) }; });
  }
  function rankTools(list) {
    const specs = (TOOL && TOOL.specs) || [];
    return list.map(c => { if (specs.some(x => x.k === 'shlen') && c.specs.shlen === undefined && c.specs.oal !== undefined && (c.specs.reach !== undefined || c.specs.loc !== undefined)) c.specs.shlen = Math.round((c.specs.oal - (c.specs.reach !== undefined ? c.specs.reach : c.specs.loc)) * 1e4) / 1e4;
      if (specs.some(x => x.k === 'reach') && c.specs.reach === undefined && c.specs.loc !== undefined && !/reach|neck|lbs/i.test(c.title)) c.specs.reach = c.specs.loc;
      c.specs._title = c.title + ' ' + (c.brand || ''); const m = matchOf(c.specs, specs); delete c.specs._title; return Object.assign(c, { match: m }); })
      .filter(c => c.price > 0 && !c.match.some(m => m.must && m.st === 'miss'))
      .map(c => Object.assign(c, { unk: c.match.filter(m => m.must && m.st === 'unknown').length, off: c.match.filter(m => !m.must && m.st === 'miss').length }))
      .sort((a, b) => a.unk - b.unk || a.price - b.price).slice(0, Math.max(1, Math.min(8, +TOOL.n || 3)));
  }
  // pick up to 5 reviews: the 2 newest, the lowest-rated, and the 2 most detailed
  function pickReviews(rs) {
    const out = []; const add = r => { if (r && !out.includes(r) && out.length < 5) out.push(r); };
    const age = r => { const m = String(r.date || '').match(/(\d+)\s*(day|week|month|year)/i); if (!m) return 1e9; return +m[1] * { day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()]; };
    [...rs].sort((a, b) => age(a) - age(b)).slice(0, 2).forEach(add);
    add([...rs].sort((a, b) => a.stars - b.stars)[0]);
    [...rs].sort((a, b) => b.body.length - a.body.length).forEach(add);
    return out.map(r => ({ stars: r.stars, date: r.date, head: r.head.slice(0, 80), body: r.body.slice(0, 220) }));
  }
  const toolDoc = async u => new DOMParser().parseFromString(await (await fetch(u, { credentials: 'same-origin' })).text(), 'text/html');
  const TOOLSITE = {
    'mscdirect.com': async () => {
      const refine = d => [...d.querySelectorAll('a[href*="refinements="]')].map(a => { const u = new URL(a.getAttribute('href'), location.href); const r = u.searchParams.get('refinements') || ''; const last = r.split('--').pop(); const i = last.indexOf(':');
        return { name: last.slice(0, i), val: last.slice(i + 1), href: u.href }; }).filter(x => x.name);
      let cur = new URL('/browse/tn/?searchterm=' + encodeURIComponent(TOOL.q), location.href).href; let d = await toolDoc(cur); const used = [];
      // narrow with their own filters, one must-match spec at a time
      for (const sp of TOOL.specs.filter(x => x.must && TOOLSPEC[x.k])) {
        const want = numIn(sp.v), hit = refine(d).find(f => TOOLSPEC[sp.k].test(f.name) && (isFinite(want) && /\d/.test(f.val) && !/[a-z]{3,}/i.test(f.val) ? Math.abs(numIn(f.val) - want) < tolOf(sp.k) : norm(f.val) === norm(sp.v) || norm(f.val).includes(norm(sp.v))));
        if (hit) { cur = hit.href; d = await toolDoc(cur); used.push(sp.k); continue; }
        // their filter lists only show the first few values: build the filter link ourselves from the facet name they use
        const names = [...new Set(refine(d).map(f => f.name))], dec = names.find(n => /\(decimal inch\)$/i.test(n) && TOOLSPEC[sp.k].test(n.replace(/\(decimal inch\)/i, '(Inch)')));
        const any = refine(d)[0]; // any filter link carries the filters already applied
        if (dec && isFinite(want) && any) { const u = new URL(any.href); const r = (u.searchParams.get('refinements') || '').split('--').slice(0, -1).concat(dec + ':' + want.toFixed(4)).join('--'); u.searchParams.set('refinements', r);
          const d2 = await toolDoc(u.href); const n2 = +(((d2.body.textContent.match(/([\d,]+) items? returned/) || [])[1] || '0').replace(/,/g, '')); if (n2 > 0) { d = d2; cur = u.href; used.push(sp.k); } } }
      // a long reach (over 3x the diameter) is a special tool: use their Extended Reach filter, or the cheapest page is all stub tools
      { const rq = TOOL.specs.find(x => x.k === 'reach'), dq = TOOL.specs.find(x => x.k === 'dia');
        if (rq && (!dq || numIn(rq.v) > 3 * numIn(dq.v))) { const hit = refine(d).find(f => /^extended reach$/i.test(f.name) && /^yes$/i.test(f.val)); if (hit) { cur = hit.href; d = await toolDoc(cur); } } }
      const total = +(((d.body.textContent.match(/([\d,]+) items? returned/) || [])[1] || '0').replace(/,/g, ''));
      const cards = d => { const seen = new Set(), out = [];
        d.querySelectorAll('a[href^="/product/details/"] img').forEach(im => { const a = im.closest('a'), href = a.getAttribute('href'); if (seen.has(href)) return; seen.add(href);
          let c = a; for (let i = 0; i < 10 && c && !/MSC#[\s\S]*\$[\d,]+\.\d\d/.test(c.textContent); i++) c = c.parentElement; if (!c) return; const tx = c.textContent.replace(/\s+/g, ' ');
          const brand = [...c.querySelectorAll('a')].map(x => x.textContent.trim()).find(x => x && x.length < 40 && !/["\d]{2}|View Alternatives|^\d+$/.test(x) && x !== im.alt) || '';
          const rc = [...c.querySelectorAll('span.ml-2')].map(x => x.textContent.trim()).find(x => /^\d{1,5}$/.test(x)); // the review count beside the stars
          out.push({ url: new URL(href, location.href).href, title: im.alt, brand, part: (tx.match(/MSC#\s*(\d+)/) || [])[1] || '', mfr: (tx.match(/Mfr#\s*(\S+)/) || [])[1] || '',
            price: +(((tx.match(/\$([\d,]+\.\d\d)\s*\/\s*ea/) || [])[1] || '0').replace(/,/g, '')), stock: /In Stock/i.test(tx), reviews: rc ? +rc : 0, mult: +((tx.match(/multiples of\s*(\d+)/i) || [])[1] || 1), specs: specsOf(im.alt) }); });
        return out; };
      // cheapest first (their own price sort), first two pages
      const su = new URL(cur); su.searchParams.set('sortby', 'price'); su.searchParams.delete('page'); let list = cards(await toolDoc(su.href));
      if (total > list.length && list.length) { try { su.searchParams.set('page', '2'); list = list.concat(cards(await toolDoc(su.href))); } catch (e) {} }
      // a spec their own filter already guaranteed counts as matched even when the title leaves it out
      const sp0 = {}; TOOL.specs.forEach(x => { if (used.includes(x.k)) sp0[x.k] = ['dia', 'loc', 'oal', 'shank', 'radius', 'width', 'thick', 'arbor', 'gage', 'minbore', 'reach', 'shlen'].includes(x.k) ? numIn(x.v) : x.k === 'flutes' ? +x.v : x.v; });
      list.forEach(c => Object.keys(sp0).forEach(k => { if (c.specs[k] === undefined) c.specs[k] = sp0[k]; }));
      if (TOOL.specs.some(x => x.k === 'reach' || x.k === 'shlen')) for (const c of list.slice(0, 30)) { try { const pd = await toolDoc(c.url); const tx = pd.body.textContent.replace(/\s+/g, ' ');
        const m = tx.match(/Reach Length \(Inch\):\s*([\d\/. -]*\d)/i) || tx.match(/Length Below Shank \(Inch\):\s*([\d\/. -]*\d)/i); if (m) c.specs.reach = numIn(m[1]); } catch (e) {} }
      return { total, used, list: rankTools(list) };
    },
    'grainger.com': async () => {
      if (!/\/search|\/category\//.test(location.pathname)) { location.assign('/search?searchQuery=' + encodeURIComponent(TOOL.q) + location.hash); return { wait: true }; }
      const secs = await waitFor(() => { const s = $$('[data-testid^="product-detail-"][data-testid$="-section"]'); return s.length && s; }, 20000); if (!secs) return { total: 0, used: [], list: [] };
      const list = secs.map(c => { const tbl = {}; $$('dt', c).forEach(dt => { const dd = dt.nextElementSibling; if (dd) tbl[dt.textContent.trim()] = dd.textContent.trim(); });
        const a = $('a[href^="/product/"]', c), title = a ? a.textContent.trim() : '';
        return { url: a ? a.href : '', title, brand: (title.match(/^([A-Z0-9][A-Z0-9 &.-]+?)\s+[A-Z][a-z]/) || [])[1] || '', part: tbl['Item'] || '', mfr: tbl['Mfr. Model'] || '',
          price: money1(c.textContent) || 0, eta: ($('strong', c) || {}).textContent || '', stock: true, reviews: 0, mult: +((c.textContent.match(/Min\.?\s*qty\.?\s*of\s*(\d+)/i) || [])[1] || 1), specs: specsOf(title, tbl), tbl }; });
      // their cards leave out the flute count and coating: read each product page for the full spec list (first 8)
      for (const c of list.slice(0, 8)) { try { const pd = await toolDoc(c.url); const tbl = {}; pd.querySelectorAll('dt').forEach(dt => { const dd = dt.nextElementSibling; if (dd && dd.tagName === 'DD') tbl[dt.textContent.trim()] = dd.textContent.trim(); });
        c.title = (pd.title || c.title).split(' - ')[0]; c.specs = specsOf(c.title + ' ' + ((pd.body.textContent.match(/"name":"([^"]{0,200})/) || [])[1] || ''), Object.assign({}, c.tbl, tbl)); } catch (e) {} delete c.tbl; }
      list.forEach(c => delete c.tbl);
      return { total: list.length, used: [], list: rankTools(list), noReviews: true };
    },
    // Travers Tool (checked Dec 6 2026): search results draw in the browser, 15 to a page, no price sort.
    // Each card: title link, Item #, Brand, Unit Of Measure (Each or Pack), Finish Coating, then MSRP and their price.
    'travers.com': async () => {
      const cards = await waitFor(() => { const c = $$('.list-item'); return c.length && c; }, 20000); if (!cards) return { total: 0, used: [], list: [] };
      const total = +((document.body.innerText.match(/([\d,]+)\s+items/) || [])[1] || '0').replace(/,/g, '') || cards.length;
      const list = cards.map(c => { const a = $$('a[href*="/product/"]', c).sort((x, y) => y.textContent.trim().length - x.textContent.trim().length)[0], title = a ? a.textContent.trim() : '', tx = c.innerText.replace(/\s+/g, ' ');
        const ps = $$('.price-plp, .price', c).map(e => money1(e.innerText)).filter(x => x > 0), pack = /Unit Of Measure:\s*Pack/i.test(tx) ? +((title.match(/(\d+)\s*(?:Piece|Pc\.?|Pcs)\b/i) || [])[1] || 0) : 0;
        const price = ps.length ? Math.min(...ps) : 0, tbl = {}; const fc = tx.match(/Finish Coating:\s*([^:]+?)\s+(?:Size|MSRP|UOM|\$)/i); if (fc) tbl['Coating'] = fc[1];
        return { url: a ? a.href : '', title, brand: (tx.match(/Brand:\s*(.+?)\s+Unit Of Measure/i) || [])[1] || '', part: (tx.match(/Item #\s*(\S+)/) || [])[1] || '', mfr: '',
          price: pack > 1 ? Math.round(price / pack * 100) / 100 : price, mult: pack > 1 ? pack : 1, stock: !/out of stock/i.test(tx), reviews: 0, specs: specsOf(title, tbl) }; }).filter(c => c.url);
      return { total, used: [], list: rankTools(list), noReviews: true };
    },
    // LakeShore Carbide (checked Dec 6 2026): makes and sells its own carbide tools. No usable search, so the shopper reads the
    // category for the tool type: category pages list sub-categories (.category-list-item h5 a), those list products
    // (.product-list-item, h5 a = name, .product-list-cost-value = price). Product pages say "1/2 Dia. 1.0 Flute Length 1/2 Shank 3.0 OAL".
    'lakeshorecarbide.com': async () => {
      const CATS = { 'Square end mill': ['reglengthendmills', 'stubendmills', 'longlengthendmills', '6fluteendmills', '45and60degreehelixendmills', 'variableflute-1', 'hardmillingendmills', 'metricendmills'],
        'Ball end mill': ['ballnoseendmills'], 'Corner radius end mill': ['cornerradiusendmills'], 'Roughing end mill': ['roughingendmills', 'tasrougher'], 'Chamfer mill': ['chamfermills'],
        'Spot drill': ['spotdrillscarbide'], 'Center drill': ['centerdrillscomb'], 'Countersink': ['countersinks'], 'Thread mill': ['threadmills'] };
      const cats = CATS[TOOL.type]; if (!cats) return { total: 0, used: [], list: [] };
      const seen = new Set(), items = [];
      const walk = async (path, label, depth) => { if (seen.has(path) || seen.size > 40) return; seen.add(path); let d; try { d = await toolDoc(path); } catch (e) { return; }
        const subs = [...d.querySelectorAll('.category-list-item h5 a')].map(a => [a.getAttribute('href'), a.textContent.trim()]);
        d.querySelectorAll('.product-list-item').forEach(it => { const a = it.querySelector('h5 a'), pr = it.querySelector('.product-list-cost-value'); if (!a || !pr) return;
          items.push({ url: new URL(a.getAttribute('href'), location.href).href, name: a.textContent.trim(), cat: label, price: money1(pr.textContent) || 0 }); });
        if (depth < 2) for (const [h, t] of subs) if (h && /\.aspx$/i.test(h)) await walk(h.startsWith('/') ? h : '/' + h, label + ' ' + t, depth + 1); };
      for (const c of cats) await walk('/' + c + '.aspx', TOOL.type, 0); // the tool type rides along, so "Size #3" reads as a center drill size
      // every LakeShore tool is solid carbide; the category name carries the coating and the end shape
      const kind = { 'Ball end mill': /ball/i, 'Corner radius end mill': /radius/i }[TOOL.type], notSq = TOOL.type === 'Square end mill' ? /ball|radius|chamfer|rougher|roughing/i : null;
      let list = items.filter((x, i, a) => a.findIndex(y => y.url === x.url) === i).filter(x => x.price > 0).map(x => { const t = x.name + ' ' + x.cat;
        const sp = specsOf(t + ' Solid Carbide', {}); if (sp.dia === undefined) { const m = x.name.match(/^\s*(\.\d+|\d+(?:[ -]\d+\/\d+|\/\d+|\.\d+)?)\s*(mm)?\b/i); if (m) sp.dia = m[2] ? numIn(m[1]) / 25.4 : numIn(m[1]); } // "1/8\" CARBIDE STUB...", ".162 DIA."
        return { url: x.url, title: x.name, brand: 'LakeShore', part: '', mfr: '', price: x.price, stock: true, reviews: 0, mult: 1, _t: t, specs: sp }; })
        .filter(c => (!kind || kind.test(c._t)) && (!notSq || !notSq.test(c._t)));
      // read the product pages of the likely ones (diameter right, cheapest first) for flute length, shank, overall length, helix and part number
      const dq = TOOL.specs.find(x => x.k === 'dia'), want = dq ? numIn(dq.v) : NaN;
      const fitsD = c => isFinite(want) && c.specs.dia !== undefined && Math.abs(c.specs.dia - want) < tolOf('dia') + 1e-6;
      const likely = list.filter(c => !isFinite(want) || c.specs.dia === undefined || fitsD(c)).sort((a, b) => (fitsD(b) - fitsD(a)) || a.price - b.price).slice(0, 12);
      for (const c of likely) { try { const pd = await toolDoc(c.url); pd.querySelectorAll('script,style').forEach(e => e.remove()); const tx = pd.body.textContent.replace(/\s+/g, ' ');
        const m = tx.match(/([\d./ -]*\d)\s*(?:mm\s*)?Dia\.?\s+([\d./ -]*\d)\s*(?:mm\s*)?(?:Flute|LOC|Length of Cut)[^\d]{0,12}([\d./ -]*\d)\s*(?:mm\s*)?Shank\s+([\d./ -]*\d)\s*(?:mm\s*)?OAL/i);
        const tbl = {}; if (m) { tbl['Mill Diameter'] = m[1]; tbl['Length of Cut'] = m[2]; tbl['Shank Diameter'] = m[3]; tbl['Overall Length'] = m[4]; }
        const hx = tx.match(/(\d{2})\s*degree helix/i); if (hx) tbl['Helix Angle'] = hx[1]; c.part = (tx.match(/Part Number:\s*(\S+)/i) || [])[1] || '';
        const d0 = c.specs.dia; c.specs = specsOf(c._t + ' Solid Carbide', tbl); if (c.specs.dia === undefined) c.specs.dia = d0; } catch (e) {} }
      list.forEach(c => delete c._t);
      return { total: list.length, used: [], list: rankTools(list), noReviews: true };
    },
    // Haas Tooling (checked Dec 6 2026): Haas's own tooling store. Search draws in the browser, 20 to a page; titles carry
    // every size ('1/2" Ø Carbide End Mill, 4 Flute, ... 1/2" Shank x 1-1/4" LOC, 0.12" Radius'), "Part #: 03-0551", then sale and list price.
    // Their price sort drops most results, so read by relevance and press their own "Show more" twice (60 listings).
    'haastooling.com': async () => {
      // "Sale" / "New" badges ride in the link text, so they are cut off the title
      const read = () => { const seen = new Map(); $$('a[href*="/p/"]').forEach(a => { let c = a; for (let i = 0; i < 8 && c && !/\$\d/.test(c.innerText || ''); i++) c = c.parentElement; if (!c) return; const u = new URL(a.href, location.href).pathname;
        const t = (a.textContent || '').trim().replace(/^((?:New|Sale|Clearance|Hot)\s*)+/i, ''); const prev = seen.get(u); if (!prev || t.length > prev.title.length) seen.set(u, { c, a, title: t || (prev && prev.title) || '' }); }); return [...seen.values()]; };
      if (!await waitFor(() => read().length, 20000)) return { total: 0, used: [], list: [] };
      for (let k = 0; k < 2; k++) { const more = $$('button').find(b => /^show more$/i.test((b.innerText || '').trim())); if (!more) break; const n0 = read().length; more.click(); await waitFor(() => read().length > n0, 8000); }
      const total = +((document.title.match(/\((\d[\d,]*)\)/) || [])[1] || '0').replace(/,/g, '');
      const kind = { 'Ball end mill': [/ball/i, null], 'Corner radius end mill': [/radius/i, /ball/i], 'Square end mill': [null, /ball|radius|chamfer mill/i], 'Roughing end mill': [/rough/i, null] }[TOOL.type] || [null, null];
      const list = read().map(({ c, a, title }) => { const tx = c.innerText.replace(/\s+/g, ' '), ps = (tx.match(/\$\s*[\d,]+\.\d\d/g) || []).map(x => +x.replace(/[$,\s]/g, '')).filter(x => x > 0);
        return { url: new URL(a.href, location.href).href.split('?')[0], title, brand: 'Haas Tooling', part: (tx.match(/Part #:\s*(\S+)/) || [])[1] || '', mfr: '', price: ps.length ? Math.min(...ps) : 0,
          stock: !/out of stock/i.test(tx), reviews: 0, mult: 1, specs: specsOf(title, {}) }; })
        .filter(x => x.price > 0 && x.title && !/membership/i.test(x.title) && (!kind[0] || kind[0].test(x.title)) && (!kind[1] || !kind[1].test(x.title)));
      return { total: total || list.length, used: [], list: rankTools(list), noReviews: true };
    },
    // Kodiak Cutting Tools (checked Dec 6 2026): sells its own tools plus Harvey, Micro 100, Dorian and Whitney. Category
    // (/viewcategory/x) -> series (/viewseries/x/y/) -> product tables (/viewproducts/...): one row per size with
    // Item | Size | Shank Diameter | Length of Cut | Overall Length | Flutes | Coating | In Stock | Price. Page names say flutes, ball, coating.
    'kodiakcuttingtools.com': async () => {
      const id = { 'Square end mill': 'sq', 'Ball end mill': 'ball', 'Corner radius end mill': 'cr', 'Roughing end mill': 'rough', 'Chamfer mill': 'chamf', 'Drill': 'drill', 'Spot drill': 'spot',
        'Center drill': 'center', 'Reamer': 'ream', 'Countersink': 'csink', 'Counterbore': 'cbore', 'Tap': 'tap', 'Thread mill': 'tmill' }[TOOL.type]; if (!id) return { total: 0, used: [], list: [] };
      const mat = (TOOL.specs.find(x => x.k === 'material') || {}).v || '', em = ['sq', 'ball', 'cr', 'rough'].includes(id);
      const cats = em ? (/carbide/i.test(mat) ? ['carbide-end-mills'] : /hss|cobalt/i.test(mat) ? ['end-mills-hss-and-cobalt'] : ['carbide-end-mills', 'end-mills-hss-and-cobalt'])
        : { chamf: ['chamfer-mills'], drill: ['drills'], spot: ['spotting-drills'], center: ['combined-drill-and-countersinks'], ream: ['reamers'], cbore: ['reamers'], csink: ['countersinks'], tap: ['taps'], tmill: ['threadmills'] }[id];
      const want = { ball: /ball/i, cr: /radius/i, rough: /rough/i, cbore: /counterbore/i, ream: /chucking/i }[id], skip = { sq: /ball|radius|chamfer|rough|set/i, ream: /bridge|construction|counterbore|taper|pin|set/i, drill: /set|wrench|reamer/i, tap: /set|wrench|die/i }[id] || /set\b|sets\b/i;
      const fq = TOOL.specs.find(x => x.k === 'flutes'), fl = fq ? String(fq.v) : '';
      const dq = (TOOL.specs.find(x => x.k === 'dtype') || {}).v || '', dWant = id === 'drill' ? (/jobber/i.test(dq) ? /jobber/i : /screw/i.test(dq) ? /stub|screw/i : /taper length/i.test(dq) ? /taper-length/i : null) : null;
      const okSlug = (p, final) => { if (skip && skip.test(p)) return false; if (dWant && /^\/viewseries\//i.test(p) && !dWant.test(p)) return false; const f = p.match(/(\d)-flute/i); if (fl && f && f[1] !== fl) return false; return !final || !want || want.test(p); };
      const links = (d, re) => [...new Set([...d.querySelectorAll('a[href]')].map(a => new URL(a.getAttribute('href'), location.href).pathname).filter(x => re.test(x)))];
      const prods = new Set();
      for (const c of cats) { let d; try { d = await toolDoc('/viewcategory/' + c); } catch (e) { continue; }
        links(d, /^\/viewproducts\//i).filter(x => okSlug(x, true) && !/sale|\.pdf/i.test(x)).forEach(x => prods.add(x));
        for (const sr of links(d, new RegExp('^/viewseries/' + c + '/', 'i')).filter(x => okSlug(x, false)).slice(0, 15)) { try { const sd = await toolDoc(sr); links(sd, /^\/viewproducts\//i).filter(x => okSlug(x, true)).forEach(x => prods.add(x)); } catch (e) {} } }
      const KEY = [[/^item/, 'part'], [/in stock/, 'stock'], [/price/, 'price'], [/shank/, 'Shank Diameter'], [/length of cut|flute length|cutting length|^loc$/, 'Length of Cut'], [/overall|^oal$/, 'Overall Length'],
        [/^flutes?$|of flutes/, 'Number of Flutes'], [/coating|finish/, 'Coating'], [/radius/, 'Corner Radius'], [/point/, 'Point Angle'], [/angle/, 'Included Angle'], [/thread|tap size/, 'Thread Size'],
        [/reach|length below/, 'Reach Length'], [/material/, 'Material'], [/^(size|decimal.*|dia(meter)?|cutter dia.*|body dia.*|mill dia.*|drill (size|dia.*))$/, 'size']];
      const list = [];
      // their size tables run several pages; "Next" is their own form post, so send the page's form the way the button does
      const nextPage = async (d, pu) => { const a = [...d.querySelectorAll('a[href^="javascript:__doPostBack"]')].find(x => /^next$/i.test(x.textContent.trim())); const f = d.querySelector('form'); if (!a || !f) return null;
        const tgt = (a.getAttribute('href').match(/__doPostBack\('([^']+)'/) || [])[1]; if (!tgt) return null; const fd = new URLSearchParams();
        f.querySelectorAll('input[type=hidden]').forEach(i => { if (i.name) fd.set(i.name, i.value || ''); }); fd.set('__EVENTTARGET', tgt); fd.set('__EVENTARGUMENT', '');
        try { const r = await fetch(pu, { method: 'POST', body: fd, credentials: 'same-origin' }); return new DOMParser().parseFromString(await r.text(), 'text/html'); } catch (e) { return null; } };
      let fetched = 0;
      for (const pu of [...prods]) { if (fetched >= 60) break; let d; try { d = await toolDoc(pu); fetched++; } catch (e) { continue; }
       for (let pg = 0; d && pg < 6; pg++, d = fetched < 60 ? (fetched++, await nextPage(d, pu)) : null) {
        // the page heading is often empty: the page name in the address says the rest ("carbide-end-mills-4-flute-single-end-stub-length")
        const slug = decodeURIComponent(pu.replace(/\/$/, '').split('/').pop()).replace(/-/g, ' ').replace(/\b(\d) flute\b/gi, '$1 Flute').replace(/\b\w/g, x => x.toUpperCase());
        const h1 = ([...d.querySelectorAll('h1,h2')].map(x => x.textContent.trim()).find(x => x.length > 5) || '') + ' ' + slug, tb = [...d.querySelectorAll('table')].find(x => /Price/i.test(x.textContent) && /Item/i.test(x.textContent)); if (!tb) continue;
        const rows = [...tb.querySelectorAll('tr')], hi = rows.findIndex(r => /Price/i.test(r.textContent) && /Item/i.test(r.textContent)); if (hi < 0) continue;
        const heads = [...rows[hi].children].map(x => x.textContent.trim().toLowerCase());
        rows.slice(hi + 1).forEach(r => { const cells = [...r.children].map(x => x.textContent.trim().replace(/\s+/g, ' ')); if (!/\$\s*\d/.test(r.textContent)) return;
          const tbl = {}, extra = []; let part = '', stock = true, price = 0;
          const qs = r.querySelector('select'), mult = qs ? Math.min(...[...qs.options].map(o => +o.value || +o.textContent).filter(n => n > 0)) : 1; // sold by the dozen: 0/12/24...
          heads.forEach((h, i) => { const v = cells[i] || ''; if (!v) return; const k = (KEY.find(([re]) => re.test(h)) || [])[1];
            if (k === 'part') part = v; else if (k === 'stock') stock = !/^0$/.test(v); else if (k === 'price') price = money1(v) || 0;
            else if (k === 'size') { if (/\d\s*-\s*\d|^M\d/i.test(v)) tbl['Thread Size'] = v; else { const dm = v.match(/\d*\.\d+/); tbl['Mill Diameter'] = dm ? dm[0] : v; extra.push(v.split(' ')[0]); } }
            else if (k) tbl[k] = v; else if (!/image|quantity|index/.test(h)) extra.push(v); });
          if (price > 0) list.push({ url: new URL(pu, location.href).href, title: (slug + (extra.length ? ' ' + extra.join(' ') : '')).trim(), brand: (h1.match(/^(Harvey|Micro ?100|Dorian|Whitney)/i) || ['Kodiak'])[0], part, mfr: '', price, stock, reviews: 0, mult: isFinite(mult) && mult > 1 ? mult : 1, specs: specsOf(h1 + ' ' + extra.join(' '), tbl) }); }); } }
      return { total: list.length, used: [], list: rankTools(list), noReviews: true };
    }
  };
  // reviews on the best match's own page (MSC): the tab goes there and reads them once they load
  async function toolReviews() {
    const sec = await waitFor(() => $('.pr-review-display, [class*=pr-review-display], #pr-reviewdisplay'), 12000); if (sec) { try { sec.scrollIntoView(); } catch (e) {} }
    const got = await waitFor(() => { const r = $$('.pr-review'); return r.length && r; }, 15000);
    const avg = (document.body.innerText.match(/\((\d(?:\.\d)?)\)\s*\n?\s*(\d+)\s*reviews?/i) || []);
    const rs = (got || []).map(r => ({ stars: +(($('.pr-snippet-rating-decimal,[class*=rating-decimal]', r) || {}).textContent || 0), date: ([...r.querySelectorAll('span,time')].map(e => e.textContent.trim()).find(x => /ago$|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(x)) || ''),
      head: (($('.pr-rd-review-headline', r) || {}).textContent || '').trim(), body: (($('.pr-rd-description-text', r) || {}).textContent || '').replace(/\s+/g, ' ').trim() })).filter(x => x.body || x.head);
    return { avg: avg[1] ? +avg[1] : null, count: avg[2] ? +avg[2] : rs.length, picked: pickReviews(rs), url: location.href };
  }
  async function toolRun() {
    const put = res => { try { GM_setValue('mfres:' + ticket.r + ':' + ticket.k, Object.assign({ at: Date.now(), url: location.href }, res)); } catch (e) {} if (!ticket.keep) setTimeout(() => { try { window.close(); } catch (e) {} }, 500); };
    if (!ticket || !TOOL) return;
    if (order.toolStage === 'reviews') { let rv = null; try { rv = await toolReviews(); } catch (e) {} const res = order.toolPend || { status: 'ok' }; const q = order.toolRv || [];
      const i = q.shift(); if (rv && res.tools && res.tools[i]) res.tools[i].rv = rv;
      if (q.length) { order.toolRv = q; order.toolPend = res; save(); location.assign(res.tools[q[0]].url); return; }
      order.toolStage = null; order.toolPend = null; order.toolRv = null; order.done = true; save(); put(res); return; }
    const k = Object.keys(TOOLSITE).find(d => location.hostname === d || location.hostname.endsWith('.' + d)); if (!k) { put({ status: 'fail', text: 'not a tool site' }); return; }
    let r = null; try { r = await TOOLSITE[k](); } catch (e) { put({ status: 'fail', text: String(e && e.message || e).slice(0, 80) }); return; }
    if (r && r.wait) return; // moved to their search page; carries on there
    const res = { status: r.list.length ? 'ok' : 'none', tools: r.list, total: r.total, used: r.used, noReviews: !!r.noReviews, deals: dealsOf() };
    if (TOOL.bulk) for (const t of res.tools) { try { t.bulk = bulkOf(await toolDoc(t.url)); } catch (e) {} } // looked for, even when only one is wanted
    const rvq = r.noReviews ? [] : res.tools.map((t, i) => t.reviews > 0 ? i : -1).filter(i => i >= 0).slice(0, 3);
    if (rvq.length) { order.toolStage = 'reviews'; order.toolRv = rvq; order.toolPend = res; save(); location.assign(res.tools[rvq[0]].url); return; }
    order.done = true; save(); put(res);
  }
  // quantity price breaks a product page lists, if any ("10+ $9.00", "Buy 10 or more, save 5%"). Read only.
  function bulkOf(d) {
    const tx = d.body.textContent.replace(/\s+/g, ' '), out = { breaks: [], pct: [] };
    const sec = tx.match(/(volume pricing|quantity (?:discounts?|pricing|price breaks?)|price breaks?|buy more,? (?:and )?save|bulk pricing)[\s\S]{0,400}/i);
    if (sec) { for (const m of sec[0].matchAll(/(\d{1,4})\s*(?:-\s*\d{1,4}|\+|or more)\s*(?:pcs|pieces|ea\.?|each|units)?\s*:?\s*\$\s*([\d,]+\.\d\d)/gi)) out.breaks.push({ n: +m[1], each: +m[2].replace(/,/g, '') }); }
    for (const m of tx.matchAll(/buy (\d+)\s*(?:or more|\+)[^.%$]{0,40}?(\d{1,2})\s*%/gi)) out.pct.push({ n: +m[1], pct: +m[2] });
    out.breaks = out.breaks.filter((b, i, a) => b.n > 1 && b.each > 0 && a.findIndex(x => x.n === b.n) === i).sort((a, b) => a.n - b.n); return out;
  }
  // general fallback for any other page: find boxes labeled length / quantity
  async function generic() {
    await sleep(2500);
    const label = e => ((e.labels && e.labels[0] ? e.labels[0].innerText : '') + ' ' + e.name + ' ' + e.id + ' ' + (e.placeholder || '') + ' ' + (e.getAttribute('aria-label') || '')).toLowerCase();
    const ins = $$('input').filter(e => vis(e) && /text|number|^$/.test(e.type));
    const L = ins.find(e => /length|cut/.test(label(e)) && !/width|search/.test(label(e)));
    const Q = ins.find(e => /qty|quantity/.test(label(e)));
    if (!L && !Q) return [false, 'this page has no length or quantity box the helper recognizes. Enter ' + qty + ' × ' + lenTxt(up(len, 1 / 16)) + '.'];
    const l = up(len, 1 / 16); if (L) setVal(L, l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')); if (Q) setVal(Q, qty);
    return [true, (L ? 'length ' + lenTxt(l) : '') + (L && Q ? ' and ' : '') + (Q ? 'qty ' + qty : '') + ' filled in.'];
  }
  // a page that already has the vendor's size/length boxes: fill it. Otherwise pick the product and go there.
  const PRODUCT = { 'onlinemetals.com': 'input[name=productLengthCustomCut]', 'metalsdepot.com': 'select.length-select', 'midweststeelsupply.com': '#optionSel',
    'speedymetals.com': 'input[name=Length]', 'allmetalsinc.com': 'select[name="options[Cut Length]"]', 'coremarkmetals.com': '#attr1', 'metalsupermarkets.com': '#aDiamension',
    'interstateplastics.com': 'select[name=kitoptionpk]', 'professionalplastics.com': 'input[id^=calc][id$=_qty]', 'ryerson.com': '#quantity-uom-dropdown-uom', 'noxmetals.com': 'input[id$="-length"]' };
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {} };
  const what = () => [order.grade, String(order.mat || '').toLowerCase(), { round: 'round bar', square: 'square bar', flat: 'flat bar', plate: 'plate', tube: 'round tube', sqtube: 'square tube', angle: 'angle' }[order.shape]].filter(Boolean).join(' ') + (need.length ? ' at ' + need.map(lenTxt).join(' × ') + ' or bigger' : '');
  async function run() {
    const key = Object.keys(sites).find(k => H === k || H.endsWith('.' + k));
    if (key !== 'mcmaster.com' && key !== 'ryerson.com' && PRODUCT[key] !== undefined || !key) {
      const sel = PRODUCT[key];
      // search and list pages can carry buy boxes too (Metals Depot), so never treat a search address as the product page
      const searchy = /\/search|search\.(php|aspx|cfm)|searchsuper|search-results|productlist\.php|[?&](s|q|keyword|searchtext|string|terms|searchterm)=/i.test(location.pathname + location.search);
      const isProduct = sel && !(order.search && searchy) ? await waitFor(() => $(sel), order.search ? 5000 : 15000) : null;
      if (!isProduct && order.search) {
        order.hops = (order.hops || 0) + 1; save();
        if (order.hops > 4) { finish(false, 'could not find ' + what() + ' on this site. Pick it by hand; the helper fills it in once you open the product.'); return; }
        const pick = await waitFor(() => mfPick(order), 8000);
        if (pick) { banner(true, 'opening ' + pick.text.slice(0, 80) + '…'); setTimeout(() => location.assign(pick.a.href), 700); return; }
        order.done = true; save();
        report({ status: 'none' });
        banner(true, 'this site does not list ' + what() + '. Try another vendor, or pick a size by hand here.'); return;
      }
    }
    try { const [ok, msg] = await (key ? sites[key]() : generic()); finish(ok, msg); }
    catch (e) { finish(false, 'something on this page changed (' + (e && e.message || e) + '). Enter ' + qty + ' × ' + lenTxt(up(len, 1 / 16)) + '.'); }
  }
  const go = () => (order.kind === 'tool' ? (order.done ? null : toolRun()) : order.shipStage && ticket ? shipStage() : order.done ? null : run());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(go, 800)); else setTimeout(go, 800);
})();
