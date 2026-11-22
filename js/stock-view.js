// Read-only stock list for one section. Opened from its private link (stock.html?place=ID&k=KEY): the key in the link is the access, so there is nothing to type.
(() => {
  'use strict';
  const { esc, money, day, api, setStatus } = window.BO;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search), place = params.get('place') || '', key = params.get('k') || '';
  const invalid = () => { $('lede').textContent = ''; setStatus($('status'), 'This stock link is incomplete or no longer valid. Ask The Paper Theory to send you the current link.', 'error'); };
  if (!/^[a-z0-9]{1,12}$/.test(place) || !key) return invalid();

  let current = [];
  async function load() {
    setStatus($('status'), 'Loading…');
    show(await api(`/api/inventory?place=${encodeURIComponent(place)}&k=${encodeURIComponent(key)}`, { secret: '' }));
  }
  function show(data) {
    current = data.items;
    const items = [...data.items].sort((a, b) => b.givenOn.localeCompare(a.givenOn) || a.name.localeCompare(b.name));
    const sum = fn => items.reduce((n, i) => n + fn(i), 0), left = i => i.quantity - (i.sold || 0);
    $('title').textContent = data.place.name; $('lede').textContent = 'Products The Paper Theory has recorded for this section.';
    $('kLines').textContent = items.length; $('kGiven').textContent = sum(i => i.quantity); $('kSold').textContent = sum(i => i.sold || 0) + ' recorded as sold'; $('kLeft').textContent = sum(left); $('kValue').textContent = money(sum(i => left(i) * i.price));
    $('rows').innerHTML = items.length ? items.map(i => `<tr><td><b>${esc(i.name)}</b></td><td class="num"><span class="pill${left(i) === 0 ? ' out' : ''}">${left(i)}</span></td><td class="num">${money(i.price)}</td><td class="num">${i.quantity}</td><td class="num"><input type="number" class="sold-input" data-sold="${esc(i.id)}" min="0" max="${i.quantity}" step="1" value="${i.sold || 0}" aria-label="Sold so far: ${esc(i.name)}" style="width:84px;text-align:right"></td><td>${esc(day(i.givenOn + 'T12:00:00+05:30'))}</td><td class="wrap">${esc(i.note)}</td></tr>`).join('') : '<tr><td colspan="7" class="muted">Nothing has been recorded here yet.</td></tr>';
    $('updated').textContent = data.updatedAt ? 'Last updated by The Paper Theory on ' + new Date(data.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + '.' : '';
    $('app').hidden = false; setStatus($('status'), ''); summary();
  }
  // What the update would report, so the shop can check it before sending.
  const pending = () => [...document.querySelectorAll('[data-sold]')].map(input => ({ id: input.dataset.sold, sold: input.value === '' ? NaN : Number(input.value) })).filter(s => s.sold !== (current.find(i => i.id === s.id)?.sold || 0));
  function summary() { const changed = pending(), extra = changed.reduce((n, s) => n + (s.sold - (current.find(i => i.id === s.id)?.sold || 0)), 0); $('reportSummary').textContent = changed.length ? `${changed.length} product${changed.length === 1 ? '' : 's'} changed · ${extra >= 0 ? extra + ' more sold' : -extra + ' fewer sold'}` : 'No numbers changed yet.'; }
  $('rows').addEventListener('input', summary);
  $('reportForm').addEventListener('submit', async event => {
    event.preventDefault();
    const sales = pending(), message = $('reportMessage').value.trim(), button = $('reportSend');
    if (!sales.length && !message) return setStatus($('reportStatus'), 'Change at least one “Sold so far” number or write a message.', 'error');
    button.disabled = true; setStatus($('reportStatus'), 'Sending…');
    try {
      const data = await api('/api/inventory', { method: 'POST', secret: '', body: { action: 'report', place, k: key, sales, message } });
      show(data); $('reportMessage').value = '';
      setStatus($('reportStatus'), data.emailed ? 'Sent. The Paper Theory has been emailed your update.' : 'Saved. The Paper Theory will see your update in their inventory.', 'ok');
    } catch (error) { setStatus($('reportStatus'), error.message, 'error'); } finally { button.disabled = false; }
  });
  const open = () => load().catch(error => { $('app').hidden = true; error.status === 401 ? invalid() : setStatus($('status'), error.message, 'error'); });
  $('print').addEventListener('click', () => print());
  $('refresh').addEventListener('click', open);
  open();
})();
