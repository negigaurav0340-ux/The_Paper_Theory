// Owner inventory editor: any number of sections (a partner shop, a stall, your own shelf) and the products recorded in each.
(() => {
  'use strict';
  const { esc, money, api, csv, setStatus } = window.BO;
  const $ = id => document.getElementById(id);
  const state = { rev: 0, places: [], items: [], filter: 'all', dirty: false };
  const MAX_SECTIONS = 20, OTHER = '__other';
  const today = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
  const left = i => Math.max(0, Number(i.quantity || 0) - Number(i.sold || 0));
  const placeName = id => state.places.find(p => p.id === id)?.name || id;
  // A section's private link. It opens the read-only list directly; a section that has not been saved yet has no link.
  const link = p => p.key ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}stock.html?place=${p.id}&k=${p.key}` : '';
  const dirty = (value = true) => { state.dirty = value; $('save').textContent = value ? 'Save changes •' : 'Save changes'; };
  const catalogue = () => (window.CATALOGUE?.products || []).map(p => p.name);
  // A row is an "other" product when its name is not one of the website's products.
  const isOther = item => item.other === true || (Boolean(item.name) && !catalogue().includes(item.name));

  function renderPlaces() {
    $('places').innerHTML = state.places.map((p, index) => {
      const items = state.items.filter(i => i.placeId === p.id), units = items.reduce((n, i) => n + left(i), 0), value = items.reduce((n, i) => n + left(i) * Number(i.price || 0), 0), sold = items.reduce((n, i) => n + Number(i.sold || 0) * Number(i.price || 0), 0), url = link(p);
      return `<div class="card" style="margin-top:0" data-place="${p.id}"><div class="row" style="justify-content:space-between;margin-top:0"><p class="eyebrow" style="margin:0">Section ${index + 1}</p>${state.places.length > 1 ? `<button type="button" class="quiet" data-remove-section="${p.id}">Remove section</button>` : ''}</div>
<div class="grid2" style="margin-top:8px"><label>Name<input data-field="name" maxlength="80" value="${esc(p.name)}" placeholder="e.g. Campus Cafe, Sunday stall, My shelf"></label><label>Contact person / phone<input data-field="contact" maxlength="120" value="${esc(p.contact)}" placeholder="Optional"></label></div>
<p style="margin:12px 0 4px"><b>${units}</b> units there now · worth <b>${money(value)}</b> · sold so far <b>${money(sold)}</b></p>
${p.lastReport ? `<p class="hint" style="margin:0 0 4px">Last sales update from this section: ${esc(new Date(p.lastReport.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }))} · ${p.lastReport.units} sold${p.lastReport.message ? ' · “' + esc(p.lastReport.message) + '”' : ''}</p>` : ''}
${url ? `<label style="margin-top:10px">Private link for this section<small>Anyone with this link can see this section's list and send you a sales update, with nothing to type. They cannot change anything else.</small></label>
<div class="row" style="margin-top:6px"><input readonly value="${esc(url)}" aria-label="Private link for ${esc(p.name)}" style="flex:1;min-width:180px" onfocus="this.select()"><button type="button" data-copy="${p.id}">Copy link</button><button type="button" class="quiet" data-reset="${p.id}">${p.resetLink ? 'New link on save' : 'Reset link'}</button></div>` : '<p class="hint" style="margin-top:10px">Press Save changes to create this section and its private link.</p>'}</div>`;
    }).join('');
    $('addSection').disabled = state.places.length >= MAX_SECTIONS;
    $('placeFilter').innerHTML = [['all', 'All sections'], ...state.places.map(p => [p.id, p.name])].map(([k, label]) => `<button type="button" data-filter="${k}" aria-pressed="${state.filter === k}">${esc(label)} ${k === 'all' ? state.items.length : state.items.filter(i => i.placeId === k).length}</button>`).join('');
  }

  function productCell(i) {
    const names = catalogue(), other = isOther(i);
    return `<select data-f="pick" aria-label="Product"><option value="">Choose a product…</option>${names.map(n => `<option${!other && n === i.name ? ' selected' : ''}>${esc(n)}</option>`).join('')}<option value="${OTHER}"${other ? ' selected' : ''}>Other product (not on the website)…</option></select>
<input data-f="name" maxlength="120" value="${esc(other ? i.name : '')}" placeholder="Type the product name" aria-label="Other product name"${other ? '' : ' hidden'} style="margin-top:6px">`;
  }
  function renderRows() {
    const shown = state.items.map((item, index) => ({ item, index })).filter(x => state.filter === 'all' || x.item.placeId === state.filter);
    $('rows').innerHTML = shown.length ? shown.map(({ item: i, index }) => `<tr data-index="${index}">
<td><select data-f="placeId" aria-label="Section">${state.places.map(p => `<option value="${p.id}"${p.id === i.placeId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></td>
<td class="w-name">${productCell(i)}</td>
<td class="w-num"><input data-f="price" type="number" min="0" step="1" value="${i.price ?? ''}" aria-label="Price"></td>
<td class="w-num"><input data-f="quantity" type="number" min="0" step="1" value="${i.quantity ?? ''}" aria-label="Quantity given"></td>
<td class="w-num"><input data-f="sold" type="number" min="0" step="1" value="${i.sold ?? 0}" aria-label="Sold"></td>
<td class="num"><span class="pill${left(i) === 0 && i.quantity ? ' out' : left(i) <= 2 && i.quantity ? ' low' : ''}" data-left>${left(i)}</span></td>
<td class="w-date"><input data-f="givenOn" type="date" value="${esc(i.givenOn || '')}" aria-label="Date given"></td>
<td><input data-f="note" maxlength="240" value="${esc(i.note || '')}" placeholder="Optional" aria-label="Note"></td>
<td><button type="button" class="quiet" data-remove aria-label="Remove ${esc(i.name || 'row')}">Remove</button></td></tr>`).join('') : '<tr><td colspan="9" class="muted" style="padding:22px 10px">No products recorded here yet. Press “+ Add product”.</td></tr>';
    renderTotals();
  }
  function renderTotals() {
    const items = state.items.filter(i => state.filter === 'all' || i.placeId === state.filter), n = fn => items.reduce((s, i) => s + fn(i), 0);
    $('totals').innerHTML = items.length ? `<tr class="total"><td colspan="3">Total · stock value ${money(n(i => left(i) * Number(i.price || 0)))} · sold value ${money(n(i => Number(i.sold || 0) * Number(i.price || 0)))}</td><td class="num">${n(i => Number(i.quantity || 0))}</td><td class="num">${n(i => Number(i.sold || 0))}</td><td class="num">${n(left)}</td><td colspan="3"></td></tr>` : '';
  }
  const render = () => { renderPlaces(); renderRows(); };

  async function load() {
    setStatus($('status'), 'Loading inventory…');
    const data = await api('/api/inventory');
    Object.assign(state, { rev: data.rev, places: data.places, items: data.items }); dirty(false);
    $('signin').hidden = true; $('app').hidden = false; setStatus($('status'), ''); render();
  }

  $('signin').addEventListener('submit', async event => { event.preventDefault(); const value = $('password').value.trim(); if (!value) return; window.BO.remember(value); try { await load(); } catch (error) { window.BO.remember(''); setStatus($('status'), error.message, 'error'); } });
  $('places').addEventListener('input', event => { const card = event.target.closest('[data-place]'), field = event.target.dataset.field; if (!card || !field) return; state.places.find(x => x.id === card.dataset.place)[field] = event.target.value; dirty(); });
  $('places').addEventListener('change', event => { if (event.target.dataset.field === 'name') render(); });
  $('places').addEventListener('click', async event => {
    const copy = event.target.closest('[data-copy]')?.dataset.copy, reset = event.target.closest('[data-reset]')?.dataset.reset, remove = event.target.closest('[data-remove-section]')?.dataset.removeSection;
    if (copy) { try { await navigator.clipboard.writeText(link(state.places.find(p => p.id === copy))); setStatus($('saveStatus'), `Private link for ${placeName(copy)} copied. Send it to them; there is no code to type.`, 'ok'); } catch { setStatus($('saveStatus'), 'Copy is blocked by this browser. Select the link and copy it yourself.', 'error'); } }
    if (reset) { const p = state.places.find(x => x.id === reset); if (!p.resetLink && !confirm(`Make a new private link for ${p.name}? The current link stops working when you save.`)) return; p.resetLink = !p.resetLink; dirty(); renderPlaces(); }
    if (remove) {
      const count = state.items.filter(i => i.placeId === remove).length;
      if (!confirm(count ? `Remove “${placeName(remove)}” and the ${count} product row${count === 1 ? '' : 's'} recorded in it? This happens when you save.` : `Remove “${placeName(remove)}”?`)) return;
      state.places = state.places.filter(p => p.id !== remove); state.items = state.items.filter(i => i.placeId !== remove); if (state.filter === remove) state.filter = 'all'; dirty(); render();
    }
  });
  $('addSection').addEventListener('click', () => {
    if (state.places.length >= MAX_SECTIONS) return;
    const id = 's' + Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');
    state.places.push({ id, name: 'Section ' + (state.places.length + 1), contact: '', key: '' }); dirty(); render();
    const card = $('places').querySelector(`[data-place="${id}"] [data-field=name]`); card?.focus(); card?.select();
  });
  $('placeFilter').addEventListener('click', event => { const b = event.target.closest('[data-filter]'); if (b) { state.filter = b.dataset.filter; render(); } });
  $('rows').addEventListener('input', event => {
    const row = event.target.closest('[data-index]'), f = event.target.dataset.f; if (!row || !f || f === 'pick') return;
    const item = state.items[row.dataset.index]; item[f] = ['price', 'quantity', 'sold'].includes(f) ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value;
    row.querySelector('[data-left]').textContent = left(item); renderTotals(); dirty();
  });
  $('rows').addEventListener('change', event => {
    const row = event.target.closest('[data-index]'), f = event.target.dataset.f; if (!row) return;
    if (f === 'placeId') return render();
    if (f !== 'pick') return;
    const item = state.items[row.dataset.index], input = row.querySelector('[data-f=name]');
    if (event.target.value === OTHER) { item.other = true; item.name = ''; input.hidden = false; input.value = ''; input.focus(); }
    else {
      item.other = false; item.name = event.target.value; input.hidden = true;
      // Picking a website product fills its starting price when the price is still empty.
      if (item.price === '' || item.price == null) { const price = (window.CATALOGUE?.products || []).find(p => p.name === item.name)?.variants?.find(v => Number.isFinite(v.price))?.price; if (price != null) { item.price = price; row.querySelector('[data-f=price]').value = price; } }
    }
    renderTotals(); dirty();
  });
  $('rows').addEventListener('click', event => { const b = event.target.closest('[data-remove]'); if (!b) return; const index = Number(b.closest('[data-index]').dataset.index), item = state.items[index]; if (item.name && !confirm(`Remove “${item.name}” from ${placeName(item.placeId)}?`)) return; state.items.splice(index, 1); dirty(); render(); });
  $('addRow').addEventListener('click', () => { state.items.push({ placeId: state.filter === 'all' ? state.places[0].id : state.filter, name: '', price: '', quantity: 1, sold: 0, givenOn: today(), note: '' }); dirty(); render(); const picks = $('rows').querySelectorAll('[data-f=pick]'); picks[picks.length - 1]?.focus(); });
  $('save').addEventListener('click', async () => {
    const button = $('save'); button.disabled = true; setStatus($('saveStatus'), 'Saving…');
    try {
      const data = await api('/api/inventory', { method: 'POST', body: { action: 'save', rev: state.rev, places: state.places.map(p => ({ id: p.id, name: p.name, contact: p.contact, resetLink: p.resetLink === true })), items: state.items.map(({ other, ...i }) => ({ ...i, price: i.price === '' ? NaN : i.price, quantity: i.quantity === '' ? NaN : i.quantity, sold: i.sold === '' ? 0 : i.sold })) } });
      Object.assign(state, { rev: data.rev, places: data.places, items: data.items }); dirty(false); render(); setStatus($('saveStatus'), 'Saved. Each section sees the update when it refreshes its link.', 'ok');
    } catch (error) { setStatus($('saveStatus'), error.message, 'error'); } finally { button.disabled = false; }
  });
  $('exportInv').addEventListener('click', () => csv('the-paper-theory-inventory.csv', ['Section', 'Product', 'On the website', 'Price', 'Qty given', 'Sold', 'Left', 'Date given', 'Note'], state.items.map(i => [placeName(i.placeId), i.name, isOther(i) ? 'No' : 'Yes', i.price, i.quantity, i.sold || 0, left(i), i.givenOn, i.note])));
  addEventListener('beforeunload', event => { if (state.dirty) event.preventDefault(); });
  if (window.BO.password()) load().catch(error => { if (error.status === 401) window.BO.remember(''); setStatus($('status'), error.message, 'error'); });
})();
