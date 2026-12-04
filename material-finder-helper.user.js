// ==UserScript==
// @name         Material Finder order helper
// @namespace    arlington-precision-material-finder
// @version      1.0.4
// @description  Fills in size, cut length and quantity on vendor pages opened from the Material Finder.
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
// @match        *://*.alro.com/*
// @match        *://getmetals.com/*
// @match        *://*.getmetals.com/*
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/james1mckinney15-png/material-finder-helper/main/material-finder-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/james1mckinney15-png/material-finder-helper/main/material-finder-helper.user.js
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  const KEY = 'mf-order';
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
  if (!order || order.done || Date.now() - order.at > 30 * 60 * 1000) return; // only within 30 min of opening the link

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
    const b = document.createElement('div');
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:340px;background:' + (ok ? '#15191e' : '#7a1f17') + ';color:#fff;font:14px/1.4 system-ui,sans-serif;padding:12px 40px 12px 14px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    b.textContent = (ok ? 'Material Finder: ' : 'Material Finder could not finish: ') + text;
    const x = document.createElement('button'); x.textContent = '×'; x.style.cssText = 'position:absolute;right:8px;top:6px;background:none;border:0;color:#fff;font-size:20px;cursor:pointer'; x.onclick = () => b.remove(); b.append(x);
    document.body.append(b); setTimeout(() => b.remove(), 20000);
  }
  function finish(ok, text) {
    order.done = true; try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {}
    const site = location.hostname.replace(/^www\./, '');
    banner(ok, text + (ok ? ' Check it before you buy.' : ' This vendor probably updated their website, so the order helper needs a fix. Tell Claude: "Fix the order helper for ' + site + '." The link still opened the right page.'));
  }
  const lenTxt = L => { const w = Math.floor(L + 1e-9), f = L - w; if (f && Math.abs(f * 16 - Math.round(f * 16)) > 1e-6) return (+L.toFixed(3)) + '"'; return w + (f ? ' ' + fracText(f) : '') + '"'; };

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
      const f = $('.custom-len-fraction-input', m); if (f && p.frac) { const o = [...f.options].find(o => o.text.trim() === fracText(p.frac)); if (o) setVal(f, o.value); }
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
      setVal(c, whole + '"'); const f = $('select[name="properties[Additional Cut Length Fraction]"]'); if (f) setVal(f, '+' + (fr ? fracText(fr) : '0') + '"');
      setVal($('input[name=quantity]'), qty);
      return [true, lenTxt(p.L) + ' × ' + qty + ' filled in.'];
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
      const L = await waitFor(() => $$('input.pro_length').find(vis), 8000); if (!L) return [false, 'length box not found.'];
      let row = L; for (let i = 0; i < 8 && row && !$('input[name=sel_quantity]', row); i++) row = row.parentElement;
      const l = up(len, 1 / 16); setVal(L, l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')); setVal($('input[name=sel_quantity]', row || document), qty);
      return [true, 'size ' + o.value + '", ' + lenTxt(l) + ' × ' + qty + ' filled in.'];
    },
    'interstateplastics.com': async () => {
      const s = await waitFor(() => $('select[name=kitoptionpk]')); if (!s) return [false, 'size list not found.'];
      const t = pickSelect(s, need); if (!t) return [false, 'no size on this page is big enough.'];
      const ft = Math.ceil(totalIn / 12 - 1e-9); setVal($('input[name=qty]'), ft);
      const btn = $('#recalculateBtn'); order.done = true; sessionStorage.setItem(KEY, JSON.stringify(order)); if (btn) btn.click();
      return [true, t + ', ' + ft + ' ft total (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + '; note the cut list at checkout).'];
    },
    'professionalplastics.com': async () => {
      const q = await waitFor(() => $$('input[id^=calc][id$=_qty]').find(vis)); if (!q) return [false, 'quantity box not found.'];
      const ft = Math.ceil(totalIn / 12 - 1e-9); setVal(q, ft);
      return [true, ft + ' ft total entered (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + ').'];
    },
    'ryerson.com': async () => {
      const u = await waitFor(() => $('#quantity-uom-dropdown-uom')); if (!u) return [false, 'quantity box not found. Open the exact size product page.'];
      setVal(u, 'IN'); await sleep(400); const tot = Math.ceil(totalIn - 1e-9); setVal($('#quantity-uom-input-uom'), tot);
      return [true, tot + '" total entered (' + qty + ' pieces of ' + lenTxt(up(len, 1 / 16)) + ').'];
    },
    'mcmaster.com': async () => {
      // McMaster only honors filters reached through its own sidebar links, so walk them one at a time.
      // Each step is a real page load; the order rides along in sessionStorage.
      const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(order)); } catch (e) {} };
      const PART = /^\d{4,5}[A-Z]\d{1,4}$/;
      const go = href => { location.assign(new URL(href, location.href).href); return new Promise(() => {}); }; // page reloads; this run ends
      const ready = await waitFor(() => $$('a[href*="~"]').length > 5 || $$('a').some(a => PART.test(a.textContent.trim())) || $('input[class*=quantityInput]'), 20000);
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
        setVal(q, pick.bars);
        const ftTxt = pick.ft === 0.5 ? '1/2' : String(pick.ft);
        return [true, pick.part + ': ' + pick.bars + ' × ' + ftTxt + ' ft bars (' + pick.per + ' pieces of ' + lenTxt(len) + ' per bar, ' + pick.per * pick.bars + ' total for your ' + qty + '). About $' + (pick.cost).toFixed(2) + '.'];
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
      let bestRow = null;
      for (const tbl of $$('table')) {
        const head = tbl.tHead ? tbl.tHead.innerText.replace(/\s+/g, ' ') : '';
        const lens = [...head.matchAll(/(\d+(?:\s+\d+\/\d+|\/\d+)?)\s*ft\.\s*Long/g)].map(m => nums(m[1])[0] || 0.5 * (m[1] === '1/2'));
        if (!lens.length) continue;
        for (const tr of tbl.tBodies ? [...tbl.tBodies].flatMap(b => [...b.rows]) : []) {
          const a = [...tr.querySelectorAll('a')].find(x => PART.test(x.textContent.trim())); if (!a) continue;
          const prices = [...tr.innerText.matchAll(/\$([\d,]+\.\d\d)/g)].map(m => +m[1].replace(/,/g, ''));
          if (prices.length !== lens.length) continue;
          lens.forEach((ft, i) => {
            const per = Math.floor((ft * 12 - 0.125) / len); if (per < 1) return;
            const bars = Math.ceil(qty / per), cost = bars * prices[i];
            if (!bestRow || cost < bestRow.cost - 0.005) bestRow = { part: a.textContent.trim(), ft, per, bars, cost };
          });
        }
      }
      if (!bestRow) return [false, 'no McMaster bar length fits ' + qty + ' × ' + lenTxt(len) + ' with these filters. Pick the part by hand.'];
      order.mc = bestRow; save();
      return go('/' + bestRow.part + '/');
    },
    'noxmetals.com': async () => {
      const L = await waitFor(() => $$('input[id$="-length"]').find(vis)); if (!L) return [false, 'length box not found.'];
      const l = up(len, 1 / 16); setVal(L, l.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')); setVal($$('input[id^="quantity-"]').find(vis), qty);
      return [true, lenTxt(l) + ' × ' + qty + ' filled in.'];
    }
  };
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
  // links that open a vendor's search page carry search:1. Keep the order until he clicks into a size.
  const onSearch = () => /search|keyword=|searchtext=|searchterm=|[?&]s=/i.test(location.pathname + location.search);
  async function run() {
    if (order.search && onSearch()) { banner(true, 'click the size you want. Your length and quantity fill in on that page.'); return; }
    const key = Object.keys(sites).find(k => H === k || H.endsWith('.' + k));
    try {
      const [ok, msg] = await (key ? sites[key]() : generic());
      if (!ok && order.search) { banner(true, 'open the exact size you want and the helper fills it in there.'); return; } // not a product page yet: keep waiting
      finish(ok, msg);
    }
    catch (e) { finish(false, 'something on this page changed (' + (e && e.message || e) + '). Enter ' + qty + ' × ' + lenTxt(up(len, 1 / 16)) + '.'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(run, 800)); else setTimeout(run, 800);
})();
