// Owner tools for coupons and the Play & win game. Lives in the "Coupons & game" tab of the Orders panel.
(() => {
  'use strict';
  const { esc, day, api, setStatus } = window.BO;
  const $ = id => document.getElementById(id);
  const panel = document.querySelector('[data-panel="promo"]');
  if (!panel) return;
  const state = { promo: null, coupons: [], plays: 0, loaded: false };
  const TYPE = { percent: '% off this order', next: '% off the next order', gift: 'Special gift', none: 'No prize' };
  const send = body => api('/api/orders', { method: 'POST', body });

  /* ---------- Game ---------- */
  function prizeRow(p) {
    return `<tr data-prize="${esc(p.id)}"><td><input name="label" maxlength="40" required value="${esc(p.label)}" aria-label="Prize name"></td>
<td><select name="type" aria-label="Prize type">${Object.entries(TYPE).map(([k, v]) => `<option value="${k}"${k === p.type ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
<td><input name="value" type="number" min="1" max="90" step="1" value="${p.value || ''}" aria-label="Discount percent" style="width:80px"></td>
<td><input name="weight" type="number" min="0" max="1000" step="1" required value="${p.weight}" aria-label="Chance" style="width:90px"></td>
<td class="num" data-share></td><td><button type="button" data-remove-prize>Remove</button></td></tr>`;
  }
  function readPrizes() {
    return [...$('prizeRows').querySelectorAll('tr')].map(row => ({ id: row.dataset.prize, label: row.querySelector('[name=label]').value.trim(), type: row.querySelector('[name=type]').value, value: Number(row.querySelector('[name=value]').value || 0), weight: Number(row.querySelector('[name=weight]').value || 0) }));
  }
  function shares() {
    const rows = [...$('prizeRows').querySelectorAll('tr')], prizes = readPrizes(), total = prizes.reduce((s, p) => s + Math.max(0, p.weight), 0);
    rows.forEach((row, i) => {
      const p = prizes[i], discount = ['percent', 'next'].includes(p.type);
      row.querySelector('[name=value]').disabled = !discount;
      row.querySelector('[data-share]').textContent = !total || p.weight <= 0 ? 'Not on the wheel' : Number((p.weight / total * 100).toFixed(1)) + ' in 100 spins';
    });
  }
  function renderGame() {
    const p = state.promo;
    $('gameEnabled').checked = p.enabled; $('gameDays').value = p.validDays;
    $('prizeRows').innerHTML = p.prizes.map(prizeRow).join('');
    $('gamePlays').textContent = `${state.plays} ${state.plays === 1 ? 'person has' : 'people have'} played so far.`;
    shares();
  }

  /* ---------- Coupons ---------- */
  const what = c => c.type === 'gift' ? 'Special gift' : `${c.value}% off${c.requiresPriorOrder ? ' (next order)' : ''}`;
  const status = c => !c.active ? ['Off', ''] : c.expiresAt && Date.parse(c.expiresAt) < Date.now() ? ['Expired', 'low'] : c.maxUses > 0 && c.used >= c.maxUses ? ['Used', ''] : ['Live', 'ok'];
  function renderCoupons() {
    const show = $('couponFilter').value, q = $('couponSearch').value.trim().toLowerCase();
    const rows = state.coupons.filter(c => (!show || c.source === show) && (!q || [c.code, c.email, c.note].join(' ').toLowerCase().includes(q)));
    $('cCoupons').textContent = state.coupons.filter(c => status(c)[0] === 'Live').length;
    $('couponRows').innerHTML = rows.length ? rows.map(c => {
      const [label, kind] = status(c);
      return `<tr><td><b>${esc(c.code)}</b></td><td>${esc(what(c))}</td><td><span class="pill ${kind}">${label}</span></td><td class="num">${c.used || 0} / ${c.maxUses > 0 ? c.maxUses : 'no limit'}</td><td>${c.expiresAt ? esc(day(c.expiresAt)) : 'No expiry'}</td><td>${c.source === 'game' ? 'Won in game' : 'Made by you'}</td><td class="wrap">${esc(c.email || (c.public ? 'Shown on website' : 'Anyone with the code'))}</td><td class="wrap">${esc(c.note || '')}</td>
<td><button type="button" data-coupon-toggle="${esc(c.code)}">${c.active ? 'Turn off' : 'Turn on'}</button> <button type="button" data-coupon-delete="${esc(c.code)}">Delete</button></td></tr>`;
    }).join('') : '<tr><td colspan="9">No coupons yet.</td></tr>';
  }

  async function load() {
    setStatus($('promoStatus'), 'Loading…');
    try { Object.assign(state, await send({ action: 'promo' }), { loaded: true }); renderGame(); renderCoupons(); setStatus($('promoStatus'), ''); }
    catch (error) { setStatus($('promoStatus'), error.message, 'error'); }
  }
  document.addEventListener('click', event => { if (event.target.closest('[data-tab="promo"]') && !state.loaded) load(); });
  // The count on the tab needs the list once the panel is unlocked.
  new MutationObserver(() => { if (!$('app').hidden && !state.loaded) load(); }).observe($('app'), { attributes: true, attributeFilter: ['hidden'] });

  $('prizeRows').addEventListener('input', shares);
  $('prizeRows').addEventListener('click', event => { if (event.target.closest('[data-remove-prize]')) { event.target.closest('tr').remove(); shares(); } });
  $('addPrize').addEventListener('click', () => { $('prizeRows').insertAdjacentHTML('beforeend', prizeRow({ id: 'prize' + Date.now().toString(36), label: '', type: 'percent', value: 10, weight: 5 })); shares(); });
  $('gameForm').addEventListener('submit', async event => {
    event.preventDefault();
    try { const result = await send({ action: 'promo-save', enabled: $('gameEnabled').checked, validDays: Number($('gameDays').value), prizes: readPrizes() }); state.promo = result.promo; renderGame(); setStatus($('gameStatus'), 'Saved. The website wheel now uses these prizes.', 'ok'); }
    catch (error) { setStatus($('gameStatus'), error.message, 'error'); }
  });

  const form = $('couponForm');
  $('couponGenerate').addEventListener('click', () => { const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; form.code.value = 'TPT' + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => letters[b % letters.length]).join(''); });
  form.type.addEventListener('change', () => { form.value.disabled = form.type.value === 'gift'; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const result = await send({ action: 'coupon-save', code: form.code.value, type: form.type.value, value: Number(form.value.value || 0), maxUses: Number(form.maxUses.value || 0), expires: form.expires.value, note: form.note.value, email: form.email.value, public: form.public.checked, requiresPriorOrder: false, active: true });
      state.coupons = [result.coupon, ...state.coupons.filter(c => c.code !== result.coupon.code)]; renderCoupons(); form.reset(); form.value.disabled = false;
      setStatus($('couponStatus'), `Coupon ${result.coupon.code} is live.`, 'ok');
    } catch (error) { setStatus($('couponStatus'), error.message, 'error'); }
  });
  $('couponRows').addEventListener('click', async event => {
    const toggle = event.target.closest('[data-coupon-toggle]'), remove = event.target.closest('[data-coupon-delete]');
    try {
      if (toggle) {
        const c = state.coupons.find(x => x.code === toggle.dataset.couponToggle);
        const result = await send({ action: 'coupon-save', ...c, expires: c.expiresAt ? new Date(Date.parse(c.expiresAt) + 19800000).toISOString().slice(0, 10) : '', active: !c.active });
        Object.assign(c, result.coupon); renderCoupons();
      }
      if (remove) {
        const code = remove.dataset.couponDelete;
        if (!confirm(`Delete coupon ${code}? Anyone holding it will no longer be able to use it.`)) return;
        await send({ action: 'coupon-delete', code }); state.coupons = state.coupons.filter(c => c.code !== code); renderCoupons();
      }
    } catch (error) { setStatus($('couponStatus'), error.message, 'error'); }
  });
  $('couponFilter').addEventListener('change', renderCoupons); $('couponSearch').addEventListener('input', renderCoupons);
})();
