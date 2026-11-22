'use strict';
// Stock records, grouped into sections (a partner shop, a stall, your own shelf).
//   Owner (x-catalogue-secret): read everything, add or remove sections, save items.
//   A section's private link (?place=ID&k=KEY): read-only view of that section's items. No code to type:
//   the long key in the link is the access. "Reset link" makes a new key and switches the old link off.
//   The same link can send a sales update (POST {action:'report'}): it changes only the sold counts of that section
//   and emails the owner what changed.
const crypto = require('node:crypto');
const S = require('../server/store.cjs');

const KEY = 'tpt:inventory:v1';
const MAX_SECTIONS = 20;
const fail = (status, message) => Object.assign(Error(message), { status });
const empty = () => ({ rev: 0, updatedAt: '', places: [{ id: 'a', name: 'Place 1', contact: '', link: 1 }, { id: 'b', name: 'Place 2', contact: '', link: 1 }], items: [] });
const linkKey = (password, place) => S.sign(password, 'stock:' + place.id + ':' + (place.link || 1)).slice(0, 32);

async function load(cfg) {
  const [value] = await S.redis(cfg, [['GET', KEY]]);
  try { return { ...empty(), ...JSON.parse(value) }; } catch { return empty(); }
}
const forOwner = (state, cfg) => ({ rev: state.rev, updatedAt: state.updatedAt, places: state.places.map(p => ({ id: p.id, name: p.name, contact: p.contact, key: linkKey(cfg.password, p), lastReport: p.lastReport || null })), items: state.items });
const forPlace = (state, place) => ({ place: { name: place.name }, updatedAt: state.updatedAt, items: state.items.filter(i => i.placeId === place.id).map(({ id, name, price, quantity, sold, givenOn, note }) => ({ id, name, price, quantity, sold, givenOn, note })) });
async function placeFromLink(cfg, req, placeId, key) {
  const state = await load(cfg), place = state.places.find(p => p.id === placeId);
  if (!await S.withinLimit(cfg, 'place-auth:' + S.clientKey(req, cfg.password), 60, 3600)) throw fail(429, 'Too many attempts. Try again in an hour.');
  if (!place || typeof key !== 'string' || !S.sameSecret(key, linkKey(cfg.password, place))) throw fail(401, 'This stock link is not valid any more. Ask The Paper Theory to send you the current link.');
  return { state, place };
}

function cleanItems(input, placeIds) {
  if (!Array.isArray(input) || input.length > 1000) throw fail(400, 'Too many inventory rows.');
  return input.map(raw => {
    const name = S.text(raw?.name, 120), price = Number(raw?.price), quantity = Number(raw?.quantity), sold = Number(raw?.sold || 0);
    if (!placeIds.includes(raw?.placeId)) throw fail(400, 'Choose a section for every product.');
    if (!name) throw fail(400, 'Every product needs a name.');
    if (!Number.isFinite(price) || price < 0 || price > 1000000) throw fail(400, `Enter a valid price for "${name}".`);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) throw fail(400, `Enter a whole-number quantity for "${name}".`);
    if (!Number.isInteger(sold) || sold < 0 || sold > quantity) throw fail(400, `Sold count for "${name}" must be between 0 and the quantity given.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.givenOn || '') || Number.isNaN(Date.parse(raw.givenOn))) throw fail(400, `Choose the date "${name}" was given.`);
    return { id: /^[a-f0-9]{12}$/.test(raw.id || '') ? raw.id : crypto.randomBytes(6).toString('hex'), placeId: raw.placeId, name, price, quantity, sold, givenOn: raw.givenOn, note: S.text(raw.note, 240) };
  });
}

async function save(input, cfg) {
  const state = await load(cfg);
  if (input.rev !== state.rev) throw fail(409, 'The inventory changed since you opened it. Reload, then make your change again.');
  if (!Array.isArray(input.places) || !input.places.length) throw fail(400, 'Keep at least one section.');
  if (input.places.length > MAX_SECTIONS) throw fail(400, `You can have up to ${MAX_SECTIONS} sections.`);
  const seen = new Set();
  // The sections sent are the sections kept: one that is left out is removed, and a new id adds a section.
  const places = input.places.map((next, index) => {
    const id = String(next?.id || '');
    if (!/^[a-z0-9]{1,12}$/.test(id) || seen.has(id)) throw fail(400, 'A section is not valid. Reload and try again.');
    seen.add(id);
    const prior = state.places.find(p => p.id === id);
    return { id, name: S.text(next.name, 80) || prior?.name || 'Section ' + (index + 1), contact: S.text(next.contact, 120), link: (prior?.link || 1) + (prior && next.resetLink === true ? 1 : 0), ...(prior?.lastReport ? { lastReport: prior.lastReport } : {}) };
  });
  const next = { rev: state.rev + 1, updatedAt: new Date().toISOString(), places, items: cleanItems(input.items, places.map(p => p.id)) };
  await S.redis(cfg, [['SET', KEY, JSON.stringify(next)]]);
  return forOwner(next, cfg);
}

// A sales update sent from a section's private link. Only the "sold" count of that section's own rows can change.
async function report(req, input, cfg) {
  const { state, place } = await placeFromLink(cfg, req, input.place, input.k);
  if (!await S.withinLimit(cfg, 'place-report:' + place.id, 20, 3600)) throw fail(429, 'Too many updates in the last hour. Try again later.');
  const sent = new Map((Array.isArray(input.sales) ? input.sales : []).slice(0, 1000).map(s => [String(s?.id || ''), Number(s?.sold)]));
  const message = S.text(input.message, 600), changes = [];
  for (const item of state.items) {
    if (item.placeId !== place.id || !sent.has(item.id)) continue;
    const sold = sent.get(item.id);
    if (!Number.isInteger(sold) || sold < 0 || sold > item.quantity) throw fail(400, `Sold for "${item.name}" must be between 0 and ${item.quantity}.`);
    if (sold !== (item.sold || 0)) { changes.push({ name: item.name, price: item.price, before: item.sold || 0, after: sold, left: item.quantity - sold }); item.sold = sold; }
  }
  if (!changes.length && !message) throw fail(400, 'Change at least one "sold" number or write a message before sending.');
  const now = new Date().toISOString(), units = changes.reduce((n, c) => n + (c.after - c.before), 0), value = changes.reduce((n, c) => n + (c.after - c.before) * c.price, 0);
  place.lastReport = { at: now, units, value, message };
  Object.assign(state, { rev: state.rev + 1, updatedAt: now });
  await S.redis(cfg, [['SET', KEY, JSON.stringify(state)]]);
  const e = S.escapeHtml, rows = changes.map(c => `<tr><td style="padding:8px 0;border-bottom:1px solid #dcded1">${e(c.name)}</td><td align="right" style="padding:8px;border-bottom:1px solid #dcded1">${c.before} → <b>${c.after}</b></td><td align="right" style="padding:8px 0;border-bottom:1px solid #dcded1">${c.left} left</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#24251f"><h2 style="margin:0 0 6px">Sales update from ${e(place.name)}</h2><p style="margin:0 0 14px;color:#686c60">${e(S.istTime(now))}</p>${changes.length ? `<p style="font-size:16px;margin:0 0 10px"><b>${units}</b> more sold since the last count, worth <b>${e(S.money(value))}</b>.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px"><tr><th align="left">Product</th><th align="right" style="padding:0 8px">Sold</th><th align="right">Stock</th></tr>${rows}</table>` : '<p>No sold numbers changed.</p>'}${message ? `<p style="margin:16px 0 0;padding:12px;background:#f1f3e6;border-radius:8px"><b>Message:</b> ${e(message)}</p>` : ''}<p style="margin:18px 0 0"><a href="${e(S.siteUrl(req))}/inventory" style="color:#1f6b45;font-weight:bold">Open inventory</a></p></div>`;
  const plain = `Sales update from ${place.name} (${S.istTime(now)})\n` + (changes.length ? `${units} more sold, worth ${S.money(value)}.\n` + changes.map(c => `- ${c.name}: sold ${c.before} -> ${c.after}, ${c.left} left`).join('\n') : 'No sold numbers changed.') + (message ? `\nMessage: ${message}` : '');
  const mail = await S.sendMail({ to: S.mailConfig()?.alert, subject: `Sales update from ${place.name}: ${units} sold`, html, plain });
  return { ok: true, emailed: mail.ok, ...forPlace(state, place) };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = S.config();
  if (!cfg) return res.status(503).json({ error: 'Inventory storage is not set up yet.' });
  try {
    const secret = req.headers['x-catalogue-secret'], owner = S.sameSecret(secret, cfg.password);
    if (secret && !owner) {
      if (!await S.withinLimit(cfg, 'owner-auth:' + S.clientKey(req, cfg.password), 20, 3600)) throw fail(429, 'Too many incorrect attempts. Try again in an hour.');
      throw fail(401, 'Owner password is incorrect.');
    }
    if (req.method === 'GET') {
      const state = await load(cfg);
      if (owner) return res.status(200).json(forOwner(state, cfg));
      const found = await placeFromLink(cfg, req, req.query?.place, req.query?.k);
      return res.status(200).json(forPlace(found.state, found.place));
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const input = S.body(req);
    if (input.action === 'report' && !owner) return res.status(200).json(await report(req, input, cfg));
    if (!owner) throw fail(401, 'Only the owner can change inventory.');
    if (input.action !== 'save') return res.status(400).json({ error: 'Unknown action' });
    return res.status(200).json(await save(input, cfg));
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message || 'Request failed' });
  }
};
