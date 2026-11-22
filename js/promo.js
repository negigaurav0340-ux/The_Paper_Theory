// Play & win wheel, public offers and the coupon field in the bag.
// The prize is chosen by the server (/api/orders, action "spin"); this file only shows the wheel landing on it.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'tpt-coupon-v1';
  const post = async payload => {
    const response = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(Error(result.error || 'Something went wrong. Please try again.'), { status: response.status });
    return result;
  };
  const dateText = iso => iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const copy = async (text, button) => { try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = text; } };

  /* ---------- Coupon in the bag ---------- */
  let applied = null;
  try { applied = JSON.parse(localStorage.getItem(KEY)); } catch { applied = null; }
  if (applied && !(applied.code && ['percent', 'gift'].includes(applied.type))) applied = null;
  const store = () => { try { applied ? localStorage.setItem(KEY, JSON.stringify(applied)) : localStorage.removeItem(KEY); } catch {} };
  function showApplied(message = '') {
    const status = $('couponStatus'), input = $('couponCode'), button = $('couponApply');
    if (!status) return;
    input.value = applied?.code || ''; input.readOnly = Boolean(applied); button.textContent = applied ? 'Remove' : 'Apply';
    status.textContent = message || (applied ? `${applied.label} will be applied to this order.${applied.nextOrder ? ' This code is for your next order after your first.' : ''}` : '');
    window.TPTStore?.renderCart();
  }
  window.TPTCoupon = {
    current: () => applied,
    set(info) { applied = info; store(); showApplied(); },
    clear() { applied = null; store(); showApplied(); }
  };
  $('couponForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (applied) return window.TPTCoupon.clear();
    const code = $('couponCode').value.trim().toUpperCase(), status = $('couponStatus');
    if (!code) { status.textContent = 'Enter your coupon code.'; return; }
    $('couponApply').disabled = true; status.textContent = 'Checking…';
    try { const { coupon } = await post({ action: 'coupon', code }); window.TPTCoupon.set(coupon); window.TPTAnalytics?.track('coupon_applied', { surface: 'bag' }); }
    catch (error) { status.textContent = error.status === 503 || !error.status ? 'Coupons cannot be checked right now. Please try again in a minute.' : error.message; }
    finally { $('couponApply').disabled = false; }
  });
  window.addEventListener('DOMContentLoaded', () => showApplied());
  if (document.readyState !== 'loading') showApplied();

  /* ---------- Wheel ---------- */
  const COLOURS = ['#ed693e', '#faf7f0', '#39654d', '#e5ed9b', '#c4b9e4', '#24251f', '#f3c9a8', '#dcded1'];
  const INK = { '#ed693e': '#fff', '#39654d': '#fff', '#24251f': '#fff' };
  const point = (angle, radius) => [Math.sin(angle) * radius, -Math.cos(angle) * radius].map(n => n.toFixed(2)).join(' ');
  function drawWheel(svg, prizes) {
    const step = 2 * Math.PI / prizes.length;
    const colour = i => COLOURS[i % COLOURS.length];
    svg.innerHTML = `<g id="playSpinner" style="transform:rotate(${(-180 / prizes.length).toFixed(2)}deg)">${prizes.map((prize, i) => {
      const fill = colour(i), mid = (i + .5) * step, words = prize.label.split(' '), half = Math.ceil(words.length / 2);
      const lines = prize.label.length > 12 && words.length > 1 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [prize.label];
      const [x, y] = point(mid, 62).split(' ');
      return `<path d="M0 0 L${point(i * step, 100)} A100 100 0 0 1 ${point((i + 1) * step, 100)} Z" fill="${fill}" stroke="#24251f" stroke-width="1"/>
<text transform="translate(${x} ${y}) rotate(${(mid * 180 / Math.PI).toFixed(1)})" text-anchor="middle" font-size="${prizes.length > 6 ? 7 : 8.5}" font-weight="800" fill="${INK[fill] || '#24251f'}">${lines.map((line, n) => `<tspan x="0" dy="${n ? 10 : lines.length > 1 ? -3 : 3}">${esc(line)}</tspan>`).join('')}</text>`;
    }).join('')}</g><circle r="13" fill="#24251f"/><circle r="5" fill="#faf7f0"/>`;
  }
  let turns = 0;
  function landOn(index, count) {
    const spinner = $('playSpinner'), slice = 360 / count, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    turns += still ? 0 : 5;
    const target = turns * 360 - (index + .5) * slice;
    return new Promise(resolve => {
      spinner.style.transition = still ? 'none' : 'transform 4.4s cubic-bezier(.17,.8,.2,1)';
      spinner.style.transform = `rotate(${target}deg)`;
      setTimeout(resolve, still ? 50 : 4500);
    });
  }

  function showResult(result) {
    const box = $('playResult'), prize = result.prize;
    const won = prize.type !== 'none' && result.code;
    const lead = result.again ? 'You have already played with this email. ' : '';
    if (!won) box.innerHTML = `<h3>${esc(prize.label)}</h3><p>${lead}No prize this time. Thank you for playing. Regular sticker sheets are still 3 for ₹249.</p>`;
    else {
      const next = prize.type === 'next';
      box.innerHTML = `<h3>${result.again ? 'Your prize: ' : 'You won: '}${esc(prize.label)}</h3><p>${lead}Your code is <b class="play-code">${esc(result.code)}</b>, valid until ${esc(dateText(result.expiresAt))}. It works once, with the email you played with.${next ? ' Use it on your next order after your first one with us.' : prize.type === 'gift' ? ' We add a small gift to your parcel.' : ''}</p>
<p class="play-actions"><button type="button" class="button dark" id="playCopy">Copy code</button>${next ? '' : '<button type="button" class="button light" id="playUse">Use it in my bag</button>'}</p>`;
      $('playCopy').onclick = event => copy(result.code, event.currentTarget);
      const info = { code: result.code, type: prize.type === 'gift' ? 'gift' : 'percent', value: prize.value || 0, label: prize.type === 'gift' ? 'Special gift with your order' : `${prize.value}% off`, nextOrder: next };
      if (!next) { window.TPTCoupon.set(info); $('playUse').onclick = () => { $('playDialog').close(); window.TPTStore?.openCart(); }; }
    }
    box.hidden = false;
  }

  async function start() {
    let view;
    try { const response = await fetch('/api/orders?promo=1', { cache: 'no-store' }); if (!response.ok) return; view = await response.json(); } catch { return; }
    const offers = view.offers || [], section = $('offers');
    if (section && offers.length) {
      $('offerGrid').innerHTML = offers.map(o => `<article class="offer-card"><h3>${esc(o.title)}</h3>${o.detail ? `<p>${esc(o.detail)}</p>` : ''}<p class="offer-code"><b>${esc(o.code)}</b><button type="button" data-offer-copy="${esc(o.code)}">Copy</button><button type="button" data-offer-use="${esc(o.code)}">Use in bag</button></p>${o.expiresAt ? `<small>Valid until ${esc(dateText(o.expiresAt))}</small>` : ''}</article>`).join('');
      section.hidden = false;
      section.addEventListener('click', async event => {
        const copyButton = event.target.closest('[data-offer-copy]'), use = event.target.closest('[data-offer-use]');
        if (copyButton) copy(copyButton.dataset.offerCopy, copyButton);
        if (use) { try { const { coupon } = await post({ action: 'coupon', code: use.dataset.offerUse }); window.TPTCoupon.set(coupon); window.TPTStore?.toast(`${coupon.label} added to your bag`); } catch (error) { window.TPTStore?.toast(error.message); } }
      });
    }
    const game = view.game, wheel = $('playWheel');
    if (!wheel || !game?.enabled || (game.prizes || []).length < 2) return;
    drawWheel(wheel, game.prizes); $('playWin').hidden = false;
    // The game opens in a pop-up. It appears by itself once, a few seconds after the page loads, and not again for
    // three days after it is closed or once the visitor has played; the "Spin the wheel" button always reopens it.
    const dialog = $('playDialog'), SEEN = 'tpt-play-seen-v1', DONE = 'tpt-play-done-v1';
    const recall = key => { try { return localStorage.getItem(key); } catch { return null; } };
    const note = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
    const open = () => { if (!dialog.open && !document.querySelector('dialog[open]')) dialog.showModal(); };
    document.addEventListener('click', event => { if (event.target.closest('[data-play-open]')) open(); });
    $('playClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); }); // a click on the dimmed backdrop
    dialog.addEventListener('close', () => note(SEEN, String(Date.now())));
    if (!recall(DONE) && Date.now() - Number(recall(SEEN) || 0) > 3 * 86400000) setTimeout(() => { if (!$('siteLoader') || $('siteLoader').hidden || getComputedStyle($('siteLoader')).display === 'none') open(); else setTimeout(open, 2500); }, 3500);
    $('playForm').addEventListener('submit', async event => {
      event.preventDefault();
      const email = $('playEmail').value.trim(), button = $('playSpin'), box = $('playResult');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { box.hidden = false; box.innerHTML = '<p>Enter a valid email address to play.</p>'; $('playEmail').focus(); return; }
      button.disabled = true; button.textContent = 'Spinning…'; box.hidden = true;
      try {
        const result = await post({ action: 'spin', email, consent: true, website: $('playWebsite').value });
        await landOn(result.index, game.prizes.length);
        showResult(result); note(DONE, '1');
        window.TPTAnalytics?.track('game_played', { surface: 'play_and_win' });
        button.textContent = 'Played';
      } catch (error) {
        box.hidden = false; box.innerHTML = `<p>${esc(error.status === 503 || !error.status ? 'The game could not be reached just now. Please try again in a minute.' : error.message)}</p>`;
        button.disabled = false; button.textContent = 'Spin the wheel';
      }
    });
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start); else start();
})();
