// Exercises the order, lead and inventory APIs against an in-memory Redis and a fake mail server. No network is used.
const assert = require('node:assert/strict'), { EventEmitter } = require('node:events');
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'; process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'; process.env.CATALOGUE_ADMIN_PASSWORD = 'owner-password-for-tests';
delete process.env.MAIL_APP_PASSWORD;

/* In-memory stand-in for the Upstash REST pipeline endpoint. */
const db = new Map();
const run = ([cmd, key, ...a]) => {
  switch (cmd) {
    case 'INCR': db.set(key, (db.get(key) || 0) + 1); return db.get(key);
    case 'EXPIRE': return 1;
    case 'GET': return db.get(key) ?? null;
    case 'SET': db.set(key, a[0]); return 'OK';
    case 'HSET': { const h = db.get(key) || new Map(); h.set(a[0], a[1]); db.set(key, h); return 1; }
    case 'HGET': return db.get(key)?.get(a[0]) ?? null;
    case 'HMGET': return a.map(f => db.get(key)?.get(f) ?? null);
    case 'HVALS': return [...(db.get(key)?.values() || [])];
    case 'HLEN': return db.get(key)?.size || 0;
    case 'HDEL': return db.get(key)?.delete(a[0]) ? 1 : 0;
    case 'ZADD': { const z = db.get(key) || new Map(); z.set(a[1], Number(a[0])); db.set(key, z); return 1; }
    case 'ZREM': return db.get(key)?.delete(a[0]) ? 1 : 0;
    case 'ZREVRANGE': return [...(db.get(key) || [])].sort((x, y) => y[1] - x[1]).map(x => x[0]).slice(a[0], a[1] + 1);
    case 'LPUSH': { const l = db.get(key) || []; l.unshift(a[0]); db.set(key, l); return l.length; }
    case 'LTRIM': return 'OK';
    default: throw Error('Unsupported test command ' + cmd);
  }
};
global.fetch = async (url, options) => { assert.equal(url, 'https://redis.test/pipeline'); assert.equal(options.headers.Authorization, 'Bearer test-token'); return { ok: true, json: async () => JSON.parse(options.body).map(c => ({ result: run(c) })) }; };

const S = require('../server/store.cjs'), orders = require('../api/orders'), inventory = require('../api/inventory');
const sentMail = []; S.sendMail = async message => { sentMail.push(message); return { ok: true }; };
const call = async (handler, method, { body, headers = {}, query = {} } = {}) => { let status = 200, json; await handler({ method, body, query, headers: { host: 'thepapertheory.in', 'x-forwarded-for': '203.0.113.9', ...headers } }, { setHeader() {}, status(s) { status = s; return this; }, json(v) { json = v; return v; } }); return { status, body: json }; };
const owner = { 'x-catalogue-secret': 'owner-password-for-tests' };
const customer = { name: 'Asha Verma', phone: '+91 98765 43210', email: 'asha@example.com', house: '12 Lake View', street: 'Mall Road', city: 'Shimla', district: 'Shimla', state: 'Himachal Pradesh', pin: '171001', country: 'India' };

(async () => {
  /* Mail: message structure and the SMTP conversation. */
  const message = S.buildMessage({ from: 'thepapertheory.in@gmail.com', name: 'The Paper Theory', to: 'asha@example.com', replyTo: 'x@example.com', subject: 'Order ₹198\r\nBcc: attacker@example.com', html: '<b>Hi</b>', plain: 'Hi', inline: [{ cid: 'payqr', type: 'image/png', filename: 'qr.png', data: Buffer.from('png') }] });
  const headerBlock = message.split('\r\n\r\n')[0];
  assert(!/^Bcc:/mi.test(headerBlock), 'A line break in a subject must not create a new header');
  assert(message.includes('multipart/related') && message.includes('Content-ID: <payqr>') && message.includes('From: "The Paper Theory" <thepapertheory.in@gmail.com>'));
  const replies = ['220 ready', '250-smtp.test\r\n250 AUTH PLAIN', '235 ok', '250 ok', '250 ok', '354 go', '250 queued'], written = [];
  const fakeConnect = () => { const socket = new EventEmitter(); Object.assign(socket, { setEncoding() {}, destroy() {}, write(data) { written.push(data); setImmediate(() => socket.emit('data', replies.shift() + '\r\n')); } }); setImmediate(() => socket.emit('data', replies.shift() + '\r\n')); return socket; };
  await S.smtpSend({ host: 'smtp.test', port: 465, user: 'thepapertheory.in@gmail.com', pass: 'app-password' }, 'asha@example.com', 'Subject: x\r\n\r\n.leading dot\r\nbody', fakeConnect);
  assert.equal(written[1], 'AUTH PLAIN ' + Buffer.from('\u0000thepapertheory.in@gmail.com\u0000app-password').toString('base64') + '\r\n');
  assert(written[3].startsWith('RCPT TO:<asha@example.com>') && written[5].includes('\r\n..leading dot\r\n') && written[5].endsWith('\r\n.\r\n') && written[6] === 'QUIT\r\n');
  await assert.rejects(S.smtpSend({ host: 'smtp.test', port: 465, user: 'u@example.com', pass: 'bad' }, 'a@example.com', 'x', () => { const socket = new EventEmitter(); const r = ['220 ready', '250 ok', '535 bad credentials']; Object.assign(socket, { setEncoding() {}, destroy() {}, write() { setImmediate(() => socket.emit('data', r.shift() + '\r\n')); } }); setImmediate(() => socket.emit('data', r.shift() + '\r\n')); return socket; }), /app password/);

  /* Placing an order: server prices win over whatever the browser claims. */
  let r = await call(orders, 'POST', { body: { action: 'place', customer, items: [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'REG', quantity: 2, unitPrice: 1, name: 'Tampered' }], sessionId: 'session-12345678', source: 'instagram' }, headers: { origin: 'https://thepapertheory.in' } });
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.match(r.body.id, /^TPT-\d{6}-[A-Z0-9]{4}$/); assert.equal(r.body.subtotal, 198); assert.equal(r.body.total, null);
  const id = r.body.id, alert = sentMail.at(-1);
  assert.equal(alert.replyTo, 'asha@example.com'); assert(alert.subject.includes(id) && alert.html.includes('Gym Motivation') && !alert.html.includes('Tampered'));
  const key = alert.html.match(/orders#o=TPT-\d{6}-[A-Z0-9]{4}&amp;k=([a-f0-9]{40})/)[1];
  assert.equal(sentMail.length, 1, 'Nothing is emailed to the customer before the owner confirms');
  r = await call(orders, 'POST', { body: { action: 'place', customer: { ...customer, email: '' }, items: [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'REG', quantity: 1 }] } }); assert.equal(r.status, 400);
  r = await call(orders, 'POST', { body: { action: 'place', customer, items: [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'REG', quantity: 1 }] }, headers: { origin: 'https://evil.example' } }); assert.equal(r.status, 403);
  r = await call(orders, 'POST', { body: { action: 'place', customer, items: [{ type: 'product', productId: 'LIT-001', variantId: [...orders._test.prices().get('LIT-001').variants.keys()][0], quantity: 1 }] } }); assert.equal(r.status, 201); assert.equal(r.body.shipping, 0, 'Free shipping applies automatically at ₹599 or more');
  // The threshold is ₹599: a ₹599 order ships free, a ₹597 order waits for the owner to set shipping.
  const other = { 'x-forwarded-for': '203.0.113.77' };
  r = await call(orders, 'POST', { headers: other, body: { action: 'place', customer, items: [{ type: 'product', productId: 'SUN-001', variantId: 'SUN-5', quantity: 1 }] } }); assert.equal(r.body.subtotal, 599); assert.equal(r.body.shipping, 0);
  r = await call(orders, 'POST', { headers: other, body: { action: 'place', customer, items: [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'HOLO', quantity: 3 }] } }); assert.equal(r.body.subtotal, 597); assert.equal(r.body.shipping, null);
  // A custom request (name stickers) has no price until the owner quotes it at confirmation.
  r = await call(orders, 'POST', { headers: other, body: { action: 'place', customer, items: [{ type: 'custom', name: 'Custom Name Stickers · Birthdays & Return Gifts', option: 'Name & occasion stickers · 3 inches · Regular laminated', quantity: 30, unitPrice: 5 }], note: 'Name: Aarav, turning 5' } });
  assert.equal(r.status, 201); assert.equal(r.body.total, null, 'A quote request has no total yet'); assert.equal(r.body.subtotal, 0, 'A price typed in the browser is ignored for custom requests');
  { const quoteId = r.body.id; const q = await call(orders, 'POST', { headers: owner, body: { action: 'confirm', id: quoteId, shipping: 40, adjustment: 450, adjustmentLabel: 'Custom stickers · 30 pieces' } }); assert.equal(q.status, 200); assert.equal(q.body.order.total, 490, 'The owner quote plus shipping becomes the total'); sentMail.pop(); }

  /* Bundle: every 3 regular ₹99 sheets cost ₹249, worked out on the server. */
  r = await call(orders, 'POST', { body: { action: 'place', customer, items: [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'REG', quantity: 2 }, { type: 'product', productId: 'PACK-HEALTHY-FOOD', variantId: 'REG', quantity: 2 }, { type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'HOLO', quantity: 1 }] } });
  assert.equal(r.status, 201); assert.equal(r.body.subtotal, 595); assert.equal(r.body.discount, 48, 'Four ₹99 sheets make one bundle; the holographic sheet does not count');
  assert(sentMail.at(-1).html.includes('Bundle saving') && sentMail.at(-1).subject.includes('₹547'));
  const bundleId = r.body.id, bundleKey = sentMail.at(-1).html.match(/&amp;k=([a-f0-9]{40})/)[1];
  r = await call(orders, 'POST', { body: { action: 'confirm', id: bundleId, key: bundleKey, shipping: 50 } }); assert.equal(r.body.order.total, 597);
  r = await call(orders, 'POST', { headers: owner, body: { action: 'delete', id: bundleId } }); assert.equal(r.status, 200);
  sentMail.length = 2;

  /* Access control. */
  r = await call(orders, 'GET'); assert.equal(r.status, 401);
  r = await call(orders, 'GET', { headers: { 'x-catalogue-secret': 'wrong' } }); assert.equal(r.status, 401);
  r = await call(orders, 'POST', { body: { action: 'get', id, key: 'f'.repeat(40) } }); assert.equal(r.status, 401);
  r = await call(orders, 'POST', { body: { action: 'delete', id, key } }); assert.equal(r.status, 401, 'The email link cannot delete');
  r = await call(orders, 'POST', { body: { action: 'get', id, key } }); assert.equal(r.status, 200); assert.equal(r.body.order.customer.city, 'Shimla');

  /* Confirm → customer gets details and the payment request, with the saved QR attached. */
  r = await call(orders, 'POST', { headers: owner, body: { action: 'settings', upiId: 'papertheory@okaxis', payeeName: 'The Paper Theory', qr: 'data:image/png;base64,iVBORw0KGgo=' } }); assert.equal(r.status, 200);
  r = await call(orders, 'POST', { headers: owner, body: { action: 'settings', upiId: 'not a upi' } }); assert.equal(r.status, 400);
  r = await call(orders, 'POST', { body: { action: 'paid', id, key } }); assert.equal(r.status, 409, 'An order needs a total before it can be paid');
  r = await call(orders, 'POST', { body: { action: 'confirm', id, key, shipping: 50, ownerNote: 'Ships in 2 days.' } });
  assert.equal(r.status, 200); assert.equal(r.body.order.total, 248); assert.equal(r.body.order.status, 'awaiting_payment'); assert(r.body.mail.ok);
  let m = sentMail.at(-1); assert.equal(m.to, 'asha@example.com'); assert(m.html.includes('₹248') && m.html.includes('papertheory@okaxis') && m.html.includes('cid:payqr') && m.html.includes('Ships in 2 days.')); assert.equal(m.inline[0].cid, 'payqr');
  r = await call(orders, 'POST', { body: { action: 'paid', id, key, reference: 'UPI123' } }); assert.equal(r.body.order.status, 'paid'); assert(sentMail.at(-1).subject.includes('Payment received'));
  assert.equal(JSON.parse(db.get('tpt:events:v1')[0]).revenue, 248, 'Paid orders feed verified revenue into analytics');
  r = await call(orders, 'POST', { body: { action: 'confirm', id, key, shipping: 0 } }); assert.equal(r.status, 409);
  r = await call(orders, 'POST', { body: { action: 'shipped', id, key, courier: 'India Post', tracking: 'EH123' } }); assert.equal(r.body.order.status, 'shipped'); assert(sentMail.at(-1).html.includes('EH123')); assert(sentMail.at(-1).html.includes('https://thepapertheory.in/?product=PACK-GYM-MOTIVATION'), 'The shipped email asks for a review');

  /* Manual orders, visitor emails and the owner list. */
  r = await call(orders, 'POST', { headers: owner, body: { action: 'create', channel: 'Instagram', status: 'paid', date: '2026-11-10', shipping: 40, customer: { name: 'Ravi <script>' }, items: [{ name: 'Anime sticker sheet', option: 'Holographic', quantity: 3, unitPrice: 199 }] } });
  assert.equal(r.status, 201); assert.equal(r.body.order.total, 637); assert.equal(r.body.order.customer.name, 'Ravi script'); assert.equal(r.body.order.origin, 'manual');
  r = await call(orders, 'POST', { body: { action: 'subscribe', email: 'Fan@Example.com', consent: true, source: 'footer' } }); assert.equal(r.status, 201);
  r = await call(orders, 'POST', { body: { action: 'subscribe', email: 'nope', consent: true } }); assert.equal(r.status, 400);
  r = await call(orders, 'GET', { headers: owner }); assert.equal(r.status, 200); assert.equal(r.body.orders.length, 6); assert.equal(r.body.mail.sender, 'thepapertheory.in@gmail.com');
  assert.deepEqual(r.body.leads.map(l => l.email).sort(), ['asha@example.com', 'fan@example.com']); assert.equal(r.body.leads.find(l => l.email === 'asha@example.com').orders, 6);

  /* Inventory: the owner edits and adds sections; each section opens from its private link, with nothing to type, and can send a sales update. */
  r = await call(inventory, 'GET'); assert.equal(r.status, 401);
  r = await call(inventory, 'GET', { headers: owner }); assert.equal(r.status, 200); assert.equal(r.body.places.length, 2);
  const places = [{ id: 'a', name: 'Campus Cafe', contact: 'Meera' }, { id: 'b', name: 'Book Nook', contact: '' }, { id: 's1a2b3c4d', name: 'Sunday stall', contact: '' }];
  r = await call(inventory, 'POST', { headers: owner, body: { action: 'save', rev: r.body.rev, places, items: [{ placeId: 'a', name: 'Gym Motivation sheet', price: 99, quantity: 10, sold: 3, givenOn: '2026-11-01' }, { placeId: 'b', name: 'Eren Light Box', price: 999, quantity: 2, sold: 0, givenOn: '2026-11-05' }, { placeId: 's1a2b3c4d', name: 'Hand-painted bookmark', price: 60, quantity: 12, sold: 0, givenOn: '2026-11-08' }] } });
  assert.equal(r.status, 200); assert.equal(r.body.places.length, 3, 'The owner can add a section'); assert.equal(r.body.items.find(i => i.placeId === 's1a2b3c4d').name, 'Hand-painted bookmark', 'A product that is not on the website can be recorded');
  const keyA = r.body.places[0].key, keyB = r.body.places[1].key; assert.match(keyA, /^[a-f0-9]{32}$/); assert.notEqual(keyA, keyB);
  r = await call(inventory, 'POST', { headers: owner, body: { action: 'save', rev: 0, places, items: [] } }); assert.equal(r.status, 409, 'A stale editor cannot overwrite newer stock');
  r = await call(inventory, 'GET', { query: { place: 'a', k: keyA } }); assert.equal(r.status, 200, 'The private link opens the list with no code'); assert.equal(r.body.items.length, 1); assert.equal(r.body.place.name, 'Campus Cafe');
  r = await call(inventory, 'GET', { query: { place: 'b', k: keyA } }); assert.equal(r.status, 401, 'One section cannot read another');
  r = await call(inventory, 'GET', { query: { place: 'a' } }); assert.equal(r.status, 401, 'The link needs its key');
  r = await call(inventory, 'POST', { body: { action: 'save', rev: 1, places, items: [] } }); assert.equal(r.status, 401, 'A link cannot edit the inventory');
  // A shop reports sales from its link: only its own sold counts change, and the owner is emailed.
  const itemA = r = (await call(inventory, 'GET', { query: { place: 'a', k: keyA } })).body.items[0];
  r = await call(inventory, 'POST', { body: { action: 'report', place: 'a', k: keyA, sales: [{ id: itemA.id, sold: 11 }] } }); assert.equal(r.status, 400, 'Sold cannot exceed what was given');
  r = await call(inventory, 'POST', { body: { action: 'report', place: 'b', k: keyA, sales: [] , message: 'hi' } }); assert.equal(r.status, 401);
  const mailsBefore = sentMail.length;
  r = await call(inventory, 'POST', { body: { action: 'report', place: 'a', k: keyA, sales: [{ id: itemA.id, sold: 7 }], message: 'Please send 10 more <b>sheets</b>' } });
  assert.equal(r.status, 200); assert.equal(r.body.items[0].sold, 7); assert.equal(sentMail.length, mailsBefore + 1);
  assert.match(sentMail.at(-1).subject, /Sales update from Campus Cafe: 4 sold/); assert(sentMail.at(-1).html.includes('3 → <b>7</b>')); assert(!sentMail.at(-1).html.includes('<b>sheets</b>'), 'A shop message is escaped in the email');
  r = await call(inventory, 'GET', { headers: owner }); assert.equal(r.body.items.find(i => i.placeId === 'a').sold, 7); assert.equal(r.body.items.find(i => i.placeId === 'b').sold, 0); assert.equal(r.body.places[0].lastReport.units, 4);
  // Resetting a link switches the old one off; removing a section removes it for good.
  r = await call(inventory, 'POST', { headers: owner, body: { action: 'save', rev: r.body.rev, places: [{ ...places[0], resetLink: true }, places[1]], items: r.body.items.filter(i => i.placeId !== 's1a2b3c4d') } }); assert.equal(r.status, 200); assert.equal(r.body.places.length, 2); assert.notEqual(r.body.places[0].key, keyA);
  r = await call(inventory, 'GET', { query: { place: 'a', k: keyA } }); assert.equal(r.status, 401, 'The old link stops working after a reset');
  r = await call(inventory, 'POST', { headers: owner, body: { action: 'save', rev: 3, places, items: [{ placeId: 'a', name: 'x', price: -5, quantity: 1, givenOn: '2026-11-01' }] } }); assert.equal(r.status, 400);

  /* Coupons and the Play & win game. */
  const promo = require('../server/promo.cjs'), web = n => ({ 'x-forwarded-for': '198.51.100.' + n });
  { // Prizes follow the owner's weights: with the default weights, most spins land on 10% off and every listed prize can come up.
    const counts = {}; for (let i = 0; i < 20000; i++) { const p = promo._test.pick(promo.DEFAULT.prizes); counts[p.id] = (counts[p.id] || 0) + 1; }
    assert.ok(counts.p10 > 11000 && counts.p10 < 13000, '10% off lands about 60% of the time'); assert.ok(promo.DEFAULT.prizes.every(p => counts[p.id] > 0), 'Every prize on the wheel can be won');
  }
  r = await call(orders, 'GET', { query: { promo: '1' } }); assert.equal(r.status, 200); assert.equal(r.body.game.prizes.length, 6); assert.ok(!JSON.stringify(r.body).includes('weight'), 'Chances are never sent to the browser');
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'spin', email: 'not-an-email', consent: true } }); assert.equal(r.status, 400);
  // Make every spin a 20% coupon so the flow can be checked exactly; a prize with chance 0 leaves the wheel.
  r = await call(orders, 'POST', { headers: owner, body: { action: 'promo-save', enabled: true, validDays: 14, prizes: [{ id: 'p20', label: '20% off', type: 'percent', value: 20, weight: 5 }, { id: 'p50', label: '50% off', type: 'percent', value: 50, weight: 0 }] } }); assert.equal(r.status, 200);
  r = await call(orders, 'GET', { query: { promo: '1' } }); assert.deepEqual(r.body.game.prizes.map(p => p.id), ['p20'], 'A prize nobody can win is not shown');
  r = await call(orders, 'POST', { body: { action: 'promo-save', enabled: true, validDays: 14, prizes: [] } }); assert.equal(r.status, 401, 'Only the owner changes the game');
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'spin', email: 'Winner@Example.com', consent: true } }); assert.equal(r.status, 200); assert.match(r.body.code, /^TPT-[A-Z0-9]{6}$/);
  const won = r.body.code;
  r = await call(orders, 'POST', { headers: web(2), body: { action: 'spin', email: 'winner@example.com', consent: true } }); assert.equal(r.body.again, true); assert.equal(r.body.code, won, 'One spin per email: the same prize comes back');
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'coupon', code: won } }); assert.equal(r.body.coupon.value, 20);
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'coupon', code: 'NOPE-1234' } }); assert.equal(r.status, 400);
  const twoSheets = [{ type: 'product', productId: 'PACK-GYM-MOTIVATION', variantId: 'REG', quantity: 2 }];
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'place', customer, items: twoSheets, coupon: won } }); assert.equal(r.status, 400, 'A game coupon only works with the email that won it');
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'place', customer: { ...customer, email: 'winner@example.com' }, items: twoSheets, coupon: won } });
  assert.equal(r.status, 201); assert.equal(r.body.subtotal, 198); assert.equal(r.body.couponDiscount, 40, '20% of ₹198, rounded to the rupee');
  const couponOrder = r.body.id; assert.match(sentMail.at(-1).html, new RegExp('Coupon ' + won));
  r = await call(orders, 'POST', { headers: owner, body: { action: 'confirm', id: couponOrder, shipping: 40 } }); assert.equal(r.body.order.total, 198 - 40 + 40);
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'place', customer: { ...customer, email: 'winner@example.com' }, items: twoSheets, coupon: won } }); assert.equal(r.status, 400, 'A one-time coupon cannot be used twice');
  r = await call(orders, 'POST', { headers: owner, body: { action: 'cancel', id: couponOrder } }); assert.equal(r.status, 200);
  r = await call(orders, 'POST', { headers: web(1), body: { action: 'coupon', code: won } }); assert.equal(r.status, 200, 'Cancelling the order frees the coupon');
  // Owner-made coupons: a public offer and a gift, plus the next-order rule.
  r = await call(orders, 'POST', { headers: owner, body: { action: 'coupon-save', code: 'welcome10', type: 'percent', value: 10, maxUses: 0, public: true, note: 'Welcome offer' } }); assert.equal(r.body.coupon.code, 'WELCOME10');
  r = await call(orders, 'POST', { headers: owner, body: { action: 'coupon-save', code: 'GIFT-ONE', type: 'gift', maxUses: 1 } }); assert.equal(r.status, 200);
  r = await call(orders, 'POST', { headers: owner, body: { action: 'coupon-save', code: 'TOO-BIG', type: 'percent', value: 95 } }); assert.equal(r.status, 400);
  r = await call(orders, 'GET', { query: { promo: '1' } }); assert.deepEqual(r.body.offers.map(o => o.code), ['WELCOME10'], 'Only coupons marked "show on website" are listed');
  r = await call(orders, 'POST', { headers: web(3), body: { action: 'place', customer: { ...customer, email: 'gift@example.com' }, items: twoSheets, coupon: 'gift-one' } }); assert.equal(r.status, 201); assert.equal(r.body.couponDiscount, 0, 'A gift coupon changes no price');
  await promo.saveCoupon(S.config(), { code: 'NEXT10', type: 'percent', value: 10, requiresPriorOrder: true });
  r = await call(orders, 'POST', { headers: web(4), body: { action: 'place', customer: { ...customer, email: 'firsttime@example.com' }, items: twoSheets, coupon: 'NEXT10' } }); assert.equal(r.status, 400, 'A next-order coupon needs an earlier order');
  r = await call(orders, 'POST', { headers: web(4), body: { action: 'place', customer: { ...customer, email: 'gift@example.com' }, items: twoSheets, coupon: 'NEXT10' } }); assert.equal(r.status, 201); assert.equal(r.body.couponDiscount, 20);
  r = await call(orders, 'POST', { headers: owner, body: { action: 'promo' } }); assert.equal(r.body.plays, 1); assert.ok(r.body.coupons.length >= 4);
  r = await call(orders, 'POST', { headers: owner, body: { action: 'coupon-delete', code: 'WELCOME10' } }); r = await call(orders, 'POST', { headers: web(1), body: { action: 'coupon', code: 'WELCOME10' } }); assert.equal(r.status, 400);
  console.log('PASS: coupons and the Play & win game (weights, one spin per email, email-bound codes, next-order and gift rules), mail structure and SMTP dialogue, server-side pricing and bundle saving, owner-confirm-before-customer-email flow, payment QR email, link/owner access limits, manual orders, visitor emails, and inventory sections with private links and emailed sales updates.');
})().catch(e => { console.error(e); process.exitCode = 1; });
