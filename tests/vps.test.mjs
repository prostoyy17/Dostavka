import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openStore } from '../server/vps/store.mjs';
import { startDelivery } from '../server/vps/delivery.mjs';

test('web and iOS share a durable receipt, validated prices and stock', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mayr-orders-'));
  const origin = 'https://market.example';
  const token = crypto.randomUUID();
  const jpg = new Blob([Uint8Array.of(255, 216, 255, 217)], { type: 'image/jpeg' });
  let api, child;
  async function launch() {
    child = spawn(
      process.execPath,
      [
        '--import',
        'data:text/javascript,globalThis.fetch=async()=>Response.json({ok:true})',
        'server/vps/app.mjs',
      ],
      {
        env: {
          ...process.env,
          PORT: '0',
          STORE_ORIGIN: origin,
          DB_PATH: join(dir, 'orders.sqlite'),
          CHAT_IDS: '1,2',
          TELEGRAM_BOT_TOKEN: 'test',
        },
      },
    );
    const [line] = await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => {
        throw Error('API exited');
      }),
    ]);
    api = 'http://127.0.0.1:' + line.toString().trim().split(' ').at(-1);
  }
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
  }
  t.after(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  await launch();
  assert.equal((await fetch(api + '/health')).status, 200);
  const reserve = (key, native = false) =>
    fetch(api + (native ? '/ios' : '') + '/order-number', {
      method: 'POST',
      headers: native ? { 'X-Mayr-Client': 'ios' } : { Origin: origin },
      body: key,
    }).then((r) => r.json());
  const { number } = await reserve(token);
  assert.match(number, /^\d{7}$/);
  assert.equal((await reserve(token, true)).number, number);
  function order(key, num, qty, price, details = 'Тестовый заказ') {
    const form = new FormData();
    form.set('intent', key);
    form.set('number', num);
    form.set('details', details);
    form.set(
      'draft',
      JSON.stringify({
        items: [{ id: 'p2', qty, price }],
        tip: 0,
        pickup: false,
        total: qty * price + (qty * price >= 3000 ? 0 : 200),
      }),
    );
    form.append('photo', jpg, 'card.jpg');
    return fetch(api + '/ios/orders', {
      method: 'POST',
      headers: { 'X-Mayr-Client': 'ios' },
      body: form,
    });
  }
  assert.equal((await order(token, number, 1, 176)).status, 409);
  const first = await order(token, number, 1, 175);
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { accepted: true, number });
  assert.equal((await order(token, number, 1, 175, 'Другое содержимое')).status, 409);
  await stop();
  await launch();
  assert.equal((await reserve(token)).number, number);
  assert.equal((await order(token, number, 1, 175)).status, 200);
  const another = crypto.randomUUID(),
    second = await reserve(another);
  assert.notEqual(second.number, number);
  assert.equal((await order(another, second.number, 19, 175)).status, 409);
  await stop();
  const store = openStore(join(dir, 'orders.sqlite'));
  try {
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM orders').get().n, 1);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM deliveries').get().n, 2);
  } finally {
    store.db.close();
  }
});

test('recipient acknowledgements, rate limits and uncertain delivery survive independently', async () => {
  const store = openStore(':memory:');
  const key = crypto.randomUUID(),
    num = store.reserve(key);
  store.accept(
    key,
    num,
    'Тест',
    [Buffer.from([255, 216, 255])],
    ['1', '2'],
    'signature',
    { items: [] },
    new Map(),
  );
  const calls = [];
  const worker = startDelivery(store.db, 'test', async (url, { body }) => {
    const chat = body.get('chat_id'),
      method = url.split('/').at(-1);
    calls.push([chat, method]);
    if (chat === '1' && method === 'sendMessage') throw Error('response lost');
    if (chat === '2' && calls.filter(([id]) => id === '2').length === 1)
      return Response.json({ error_code: 429, parameters: { retry_after: 1 } }, { status: 429 });
    return Response.json({ ok: true });
  });
  worker.stop();
  try {
    for (let i = 0; i < 4; i++) await worker.tick();
    const status = (chat) => store.db.prepare('SELECT * FROM deliveries WHERE chat=?').get(chat);
    assert.equal(status('1').status, 'review');
    assert.equal(status('1').step, 1);
    assert.equal(status('2').status, 'pending');
    assert.ok(status('2').due > Date.now());
    store.db.exec("UPDATE deliveries SET due=0 WHERE chat='2'");
    await worker.tick();
    await worker.tick();
    assert.equal(status('2').status, 'done');
    store.db.prepare("UPDATE deliveries SET status='pending',due=0 WHERE chat='1'").run();
    const disconnected = startDelivery(store.db, 'test', async () => {
      throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    });
    disconnected.stop();
    await disconnected.tick();
    assert.equal(status('1').step, 1);
    assert.equal(status('1').status, 'pending');
    assert.ok(status('1').due > Date.now());
    assert.equal(calls.filter(([id, method]) => id === '1' && method === 'sendPhoto').length, 1);
  } finally {
    store.db.close();
  }
});
