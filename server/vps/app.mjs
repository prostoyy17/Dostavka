import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { openStore } from './store.mjs';
import { startDelivery } from './delivery.mjs';
import worker from '../checkout/worker.mjs';

const origin = new URL(process.env.STORE_ORIGIN).origin;
const chats = [...new Set((process.env.CHAT_IDS || '').split(',').map((v) => v.trim()))];
if (chats.length !== 2 || chats.some((v) => !/^[-]?\d+$/.test(v)) || !process.env.TELEGRAM_BOT_TOKEN)
  throw Error('Configure bot and two distinct recipients');
const store = openStore(process.env.DB_PATH || '/var/lib/mayr/orders.sqlite');
const context = vm.createContext({ window: {} });
for (const f of ['data/catalog.js', 'data/photos.js', 'js/config.js']) {
  vm.runInContext(readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), context);
}
const catalog = new Map(vm.runInContext('PRODUCTS', context).map((p) => [p.id, p]));
const { freeFrom, deliveryFee } = vm.runInContext('POINTS[0]', context);
const queue = startDelivery(store.db, process.env.TELEGRAM_BOT_TOKEN);
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const clients = new Map();
let activeUploads = 0;
function allowed(ip, trending) {
  const key = (trending ? 'interest:' : 'checkout:') + ip;
  const limit = trending ? 60 : 120;
  const now = Date.now();
  const recent = clients.get(key);
  if (recent?.until > now) return ++recent.count <= limit;
  // Entries are inserted in expiry order. A mobile carrier can share an IP across shoppers.
  for (const [oldKey, value] of clients) {
    if (value.until > now) break;
    clients.delete(oldKey);
  }
  if (clients.size >= 10000) return false;
  clients.set(key, { until: now + 60000, count: 1 });
  return true;
}
function quote(draft) {
  if (
    typeof draft?.pickup !== 'boolean' ||
    (draft.pickup && draft.tip !== 0) ||
    !Array.isArray(draft.items) ||
    !draft.items.length ||
    draft.items.length > 200 ||
    !Number.isSafeInteger(draft.tip) ||
    draft.tip < 0 ||
    draft.tip > 10000
  )
    return null;
  const seen = new Set(),
    rows = [];
  let subtotal = 0;
  for (const item of draft.items) {
    if (!item || typeof item !== 'object') return null;
    const { id, qty, price } = item;
    const p = catalog.get(id);
    if (
      !p ||
      seen.has(id) ||
      price !== p.price ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      qty > p.stock.grz ||
      !(
        Number.isInteger(qty) ||
        (p.kg && (Number.isInteger(qty * 2) || (qty === p.stock.grz && qty < 0.5)))
      )
    )
      return null;
    seen.add(id);
    const sum = Math.round(price * qty);
    subtotal += sum;
    rows.push(
      p.name +
        ' · ' +
        vmStores[p.offers[0][0]].name +
        ' · ' +
        qty +
        (p.kg ? ' кг' : ' шт') +
        ' × ' +
        price +
        ' ₽ = ' +
        sum +
        ' ₽',
    );
  }
  const fee = draft.pickup === true || subtotal >= freeFrom ? 0 : deliveryFee,
    total = subtotal + fee + draft.tip;
  if (total !== draft.total) return null;
  return [
    ...rows,
    'Доставка: ' + fee + ' ₽',
    'Чаевые: ' + draft.tip + ' ₽',
    'Итого: ' + total + ' ₽',
  ].join('\n');
}
const vmStores = vm.runInContext('STORES', context);
const server = createServer(async (req, res) => {
  let uploading = false;
  const reply = (status, obj = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  try {
    const path = req.url.split('?')[0];
    if (req.method === 'GET' && path === '/health') {
      store.db.prepare('SELECT 1').get();
      return reply(200, { ready: true });
    }
    const native = path.startsWith('/ios/');
    if (
      native
        ? req.headers.origin || req.headers['x-mayr-client'] !== 'ios'
        : req.headers.origin !== origin &&
          !(path === '/category-interest' && req.method === 'GET' && !req.headers.origin)
    )
      return reply(403);
    if (
      !['/orders', '/ios/orders', '/order-number', '/ios/order-number', '/category-interest'].includes(
        path,
      )
    )
      return reply(404);
    const trending = path === '/category-interest';
    if (req.method !== 'POST' && !(trending && req.method === 'GET')) return reply(405);
    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
    if (!allowed(ip, trending)) return reply(429);
    const limit = path.endsWith('orders') ? 12000000 : 512;
    if (Number(req.headers['content-length']) > limit) return reply(413);
    if (path.endsWith('orders')) {
      if (activeUploads >= 4)
        return reply(503, { error: 'Сервер занят. Повторите отправку через несколько секунд.' });
      activeUploads++;
      uploading = true;
    }
    let n = 0;
    const chunks = [];
    for await (const part of req) {
      n += part.length;
      if (n > limit) return reply(413);
      chunks.push(part);
    }
    const body = Buffer.concat(chunks);
    if (trending) {
      const request = new Request(origin + path, {
        method: req.method,
        headers: { Origin: origin, 'CF-Connecting-IP': ip },
        body: req.method === 'POST' ? body : undefined,
      });
      const result = await worker.fetch(request, { STORE_ORIGIN: origin, BUCKET: store.bucket });
      res.writeHead(result.status, Object.fromEntries(result.headers));
      return res.end(Buffer.from(await result.arrayBuffer()));
    }
    if (path.endsWith('/order-number')) {
      const key = body.toString();
      if (!UUID.test(key)) return reply(400);
      return reply(200, { number: store.reserve(key) });
    }
    if (!req.headers['content-type']?.startsWith('multipart/form-data;')) return reply(415);
    let form, draft;
    try {
      form = await new Response(body, {
        headers: { 'Content-Type': req.headers['content-type'] },
      }).formData();
      draft = JSON.parse(form.get('draft'));
    } catch {
      return reply(400);
    }
    const key = form.get('intent'),
      number = form.get('number'),
      details = form.get('details');
    if (!UUID.test(key) || typeof details !== 'string' || details.length < 3 || details.length > 5000)
      return reply(400);
    const reservation = store.db
      .prepare('SELECT r.id, o.signature FROM reservations r LEFT JOIN orders o USING(id) WHERE token=?')
      .get(key);
    if (!reservation || store.number(reservation.id) !== number) return reply(409);
    const files = form.getAll('photo');
    if (
      files.length < 1 ||
      files.length > 4 ||
      files.some(
        (f) => typeof f === 'string' || f.type !== 'image/jpeg' || f.size > 8000000 || f.size < 3,
      )
    )
      return reply(400);
    const bytes = await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer())));
    if (bytes.some((b) => b[0] !== 255 || b[1] !== 216 || b[2] !== 255)) return reply(400);
    const hash = createHash('sha256').update(JSON.stringify([details, draft]));
    for (const photo of bytes.slice(1)) hash.update(createHash('sha256').update(photo).digest());
    const signature = hash.digest('hex');
    if (reservation.signature)
      return reservation.signature === signature ? reply(200, { accepted: true, number }) : reply(409);
    const summary = quote(draft);
    if (!summary) return reply(409, { error: 'Проверьте цены, количество и наличие в корзине.' });
    const message = 'ЗАКАЗ №' + number + '\n' + details + '\n\nТОВАРЫ\n' + summary;
    if (!store.accept(key, number, message, bytes, chats, signature, draft, catalog))
      return reply(409, { error: 'Заказ изменился или выбранного количества уже нет в наличии.' });
    return reply(201, { accepted: true, number });
  } catch {
    return reply(500, { error: 'Не удалось сохранить заказ.' });
  } finally {
    if (uploading) activeUploads--;
  }
});
server.requestTimeout = 60000;
server.listen(Number(process.env.PORT || 8080), process.env.BIND_ADDRESS || '127.0.0.1', () =>
  console.log('API listening on', server.address().port),
);
process.on('SIGTERM', () => {
  queue.stop();
  server.close();
});
