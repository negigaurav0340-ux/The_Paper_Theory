'use strict';
// Coupons and the "Play & win" game.
//   Every prize is decided here on the server, by the weights the owner sets, so the browser cannot choose its own prize.
//   A prize with a weight of 0 is not offered and is not shown on the wheel: the wheel only shows prizes that can be won.
const crypto = require('node:crypto');
const S = require('./store.cjs');

const PROMO = 'tpt:promo:v1', COUPONS = 'tpt:coupons:v1', PLAYS = 'tpt:promo-plays:v1';
const fail = (status, message) => Object.assign(Error(message), { status });
const parse = value => { try { return JSON.parse(value); } catch { return null; } };
const TYPES = ['percent', 'next', 'gift', 'none'];

// Default prizes. "weight" is the share of spins that land on a prize: 60 of every 100 spins land on 10% off.
const DEFAULT = {
  enabled: true,
  validDays: 14,
  prizes: [
    { id: 'p10', label: '10% off', type: 'percent', value: 10, weight: 60 },
    { id: 'luck', label: 'Better luck next time', type: 'none', value: 0, weight: 15 },
    { id: 'next10', label: '10% off your next order', type: 'next', value: 10, weight: 12 },
    { id: 'p20', label: '20% off', type: 'percent', value: 20, weight: 8 },
    { id: 'gift', label: 'Special gift', type: 'gift', value: 0, weight: 4 },
    { id: 'p50', label: '50% off', type: 'percent', value: 50, weight: 1 }
  ]
};

function cleanPromo(input) {
  const list = Array.isArray(input?.prizes) ? input.prizes : [];
  if (list.length < 2 || list.length > 8) throw fail(400, 'The game needs between 2 and 8 prizes.');
  const seen = new Set();
  const prizes = list.map((raw, index) => {
    const type = TYPES.includes(raw?.type) ? raw.type : 'none';
    const label = S.text(raw?.label, 40), weight = Math.round(Number(raw?.weight));
    let id = S.text(raw?.id, 20).replace(/[^\w-]/g, '') || 'prize' + (index + 1);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    const value = ['percent', 'next'].includes(type) ? Math.round(Number(raw?.value)) : 0;
    if (!label) throw fail(400, 'Every prize needs a name.');
    if (!Number.isFinite(weight) || weight < 0 || weight > 1000) throw fail(400, 'Each chance must be a number from 0 to 1000.');
    if (['percent', 'next'].includes(type) && !(value >= 1 && value <= 90)) throw fail(400, 'A discount prize must be between 1% and 90%.');
    return { id, label, type, value, weight };
  });
  if (!prizes.some(p => p.weight > 0)) throw fail(400, 'At least one prize needs a chance above 0.');
  const validDays = Math.round(Number(input?.validDays));
  if (!(validDays >= 1 && validDays <= 365)) throw fail(400, 'Coupon validity must be between 1 and 365 days.');
  return { enabled: input?.enabled !== false, validDays, prizes };
}

async function loadPromo(cfg) {
  const [value] = await S.redis(cfg, [['GET', PROMO]]);
  const saved = parse(value);
  return saved?.prizes?.length ? saved : structuredClone(DEFAULT);
}
const offered = promo => promo.prizes.filter(p => p.weight > 0);
async function allCoupons(cfg) {
  const [values] = await S.redis(cfg, [['HVALS', COUPONS]]);
  return (values || []).map(parse).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
const expired = coupon => Boolean(coupon.expiresAt) && Date.parse(coupon.expiresAt) < Date.now();
const usedUp = coupon => coupon.maxUses > 0 && coupon.used >= coupon.maxUses;
const describe = coupon => coupon.type === 'gift' ? 'Special gift with your order' : `${coupon.value}% off`;

/* ---------- Public ---------- */
// What the storefront may see: the prize names (never the chances) and the coupons the owner chose to show.
async function publicView(cfg) {
  const [promo, coupons] = await Promise.all([loadPromo(cfg), allCoupons(cfg)]);
  return {
    game: { enabled: promo.enabled, prizes: offered(promo).map(p => ({ id: p.id, label: p.label })) },
    offers: coupons.filter(c => c.public && c.active && !expired(c) && !usedUp(c)).slice(0, 12).map(c => ({ code: c.code, title: describe(c), detail: c.note || '', expiresAt: c.expiresAt || '' }))
  };
}

function pick(prizes) {
  const total = prizes.reduce((sum, p) => sum + p.weight, 0);
  let roll = crypto.randomInt(total);
  for (const prize of prizes) { if (roll < prize.weight) return prize; roll -= prize.weight; }
  return prizes[prizes.length - 1];
}
function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'TPT-' + [...crypto.randomBytes(6)].map(b => alphabet[b % alphabet.length]).join('');
}

// One spin per email address. Asking again with the same email returns the same result, so a prize cannot be re-rolled.
async function spin(req, input, cfg, saveLead) {
  if (!S.sameOrigin(req)) throw fail(403, 'Play on this website.');
  if (input.website) return { prize: { id: 'luck', label: 'Better luck next time', type: 'none' }, index: 0 };
  const email = S.text(input.email, 160).toLowerCase();
  if (!S.EMAIL.test(email) || input.consent !== true) throw fail(400, 'Enter a valid email address to play.');
  const promo = await loadPromo(cfg), prizes = offered(promo);
  if (!promo.enabled) throw fail(409, 'The game is closed right now.');
  const [prior] = await S.redis(cfg, [['HGET', PLAYS, email]]);
  const before = parse(prior);
  if (before) {
    const at = prizes.findIndex(p => p.id === before.prizeId);
    return { again: true, prize: { id: before.prizeId, label: before.label, type: before.type, value: before.value || 0 }, code: before.code || '', expiresAt: before.expiresAt || '', index: Math.max(0, at) };
  }
  if (!await S.withinLimit(cfg, 'spin:' + S.clientKey(req, cfg.password), 3, 86400)) throw fail(429, 'That is all the spins for today from this connection. Come back tomorrow.');
  if (!await S.withinLimit(cfg, 'spin-all', 500, 86400)) throw fail(429, 'The game is resting for today. Come back tomorrow.');
  const prize = pick(prizes), now = new Date();
  const play = { prizeId: prize.id, label: prize.label, type: prize.type, value: prize.value, at: now.toISOString() };
  const commands = [];
  if (prize.type !== 'none') {
    const days = prize.type === 'next' ? Math.max(60, promo.validDays) : promo.validDays;
    const coupon = { code: newCode(), type: prize.type === 'gift' ? 'gift' : 'percent', value: prize.value, note: prize.label, source: 'game', email, requiresPriorOrder: prize.type === 'next', public: false, active: true, maxUses: 1, used: 0, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + days * 86400000).toISOString() };
    play.code = coupon.code; play.expiresAt = coupon.expiresAt;
    commands.push(['HSET', COUPONS, coupon.code, JSON.stringify(coupon)]);
  }
  commands.push(['HSET', PLAYS, email, JSON.stringify(play)]);
  await S.redis(cfg, commands);
  await saveLead(cfg, email, { type: 'subscriber', source: 'play-and-win', subscribed: true });
  return { prize: { id: prize.id, label: prize.label, type: prize.type, value: prize.value }, code: play.code || '', expiresAt: play.expiresAt || '', index: prizes.indexOf(prize) };
}

// Checks a code. With an email (at order time) it also enforces who may use it.
async function validate(cfg, code, { email = '', priorOrders = 0, strict = false } = {}) {
  const key = S.text(code, 24).toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9-]{4,20}$/.test(key)) throw fail(400, 'That coupon code is not valid.');
  const [value] = await S.redis(cfg, [['HGET', COUPONS, key]]);
  const coupon = parse(value);
  if (!coupon || !coupon.active) throw fail(400, 'That coupon code is not valid.');
  if (expired(coupon)) throw fail(400, 'That coupon has expired.');
  if (usedUp(coupon)) throw fail(400, 'That coupon has already been used.');
  if (strict && coupon.email && coupon.email !== email) throw fail(400, 'This coupon belongs to the email address that won it. Order with that email to use it.');
  if (strict && coupon.requiresPriorOrder && priorOrders < 1) throw fail(400, 'This coupon is for your next order, after your first one with us.');
  return coupon;
}
const summary = coupon => ({ code: coupon.code, type: coupon.type, value: coupon.value, label: describe(coupon), nextOrder: Boolean(coupon.requiresPriorOrder), expiresAt: coupon.expiresAt || '' });
// Rupees taken off by a coupon. Applies to priced items after the bundle saving; a gift coupon changes no price.
const discountFor = (coupon, base) => coupon?.type === 'percent' ? Math.min(base, Math.round(base * coupon.value / 100)) : 0;

async function adjustUse(cfg, code, by) {
  const [value] = await S.redis(cfg, [['HGET', COUPONS, code]]);
  const coupon = parse(value);
  if (!coupon) return;
  coupon.used = Math.max(0, (coupon.used || 0) + by);
  await S.redis(cfg, [['HSET', COUPONS, code, JSON.stringify(coupon)]]);
}

/* ---------- Owner ---------- */
async function ownerView(cfg) {
  const [promo, coupons, plays] = await Promise.all([loadPromo(cfg), allCoupons(cfg), S.redis(cfg, [['HLEN', PLAYS]]).then(r => Number(r[0]) || 0)]);
  return { promo, coupons, plays };
}
async function savePromo(cfg, input) {
  const promo = cleanPromo(input);
  await S.redis(cfg, [['SET', PROMO, JSON.stringify(promo)]]);
  return { promo };
}
async function saveCoupon(cfg, input) {
  const code = S.text(input.code, 24).toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9-]{4,20}$/.test(code)) throw fail(400, 'Use 4 to 20 letters, numbers or hyphens for the code.');
  const type = input.type === 'gift' ? 'gift' : 'percent', value = type === 'percent' ? Math.round(Number(input.value)) : 0;
  if (type === 'percent' && !(value >= 1 && value <= 90)) throw fail(400, 'The discount must be between 1% and 90%.');
  const maxUses = Math.round(Number(input.maxUses || 0));
  if (!(maxUses >= 0 && maxUses <= 100000)) throw fail(400, 'Uses must be 0 (no limit) or a positive number.');
  let expiresAt = '';
  if (input.expires) { if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expires)) throw fail(400, 'Choose a valid expiry date.'); expiresAt = new Date(input.expires + 'T23:59:59+05:30').toISOString(); }
  const [value0, count] = await S.redis(cfg, [['HGET', COUPONS, code], ['HLEN', COUPONS]]);
  const prior = parse(value0);
  if (!prior && Number(count) >= 20000) throw fail(409, 'Delete old coupons before adding more.');
  const email = S.text(input.email, 160).toLowerCase();
  if (email && !S.EMAIL.test(email)) throw fail(400, 'The customer email is not valid.');
  const coupon = { code, type, value, note: S.text(input.note, 120), source: prior?.source || 'owner', email, requiresPriorOrder: input.requiresPriorOrder === true, public: input.public === true && !email, active: input.active !== false, maxUses, used: prior?.used || 0, createdAt: prior?.createdAt || new Date().toISOString(), expiresAt };
  await S.redis(cfg, [['HSET', COUPONS, code, JSON.stringify(coupon)]]);
  return { coupon };
}
async function deleteCoupon(cfg, input) {
  await S.redis(cfg, [['HDEL', COUPONS, S.text(input.code, 24).toUpperCase()]]);
  return { ok: true };
}

module.exports = { publicView, spin, validate, summary, discountFor, adjustUse, ownerView, savePromo, saveCoupon, deleteCoupon, DEFAULT, _test: { pick, cleanPromo } };
