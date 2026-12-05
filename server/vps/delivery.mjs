// Only retry transport failures known to happen before Telegram could receive the request.
const beforeConnection = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

// Persist the album and each subsequent text acknowledgement separately per recipient.
export function startDelivery(db, token, send = fetch) {
  db.exec("UPDATE deliveries SET status='review' WHERE status='sending'");
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const job = db
        .prepare("SELECT * FROM deliveries WHERE status='pending' AND due<=? ORDER BY due,id LIMIT 1")
        .get(Date.now());
      if (!job) return;
      const chunks = db
        .prepare('SELECT message FROM orders WHERE id=?')
        .get(job.id)
        .message.match(/[\s\S]{1,3900}/gu);
      const form = new FormData();
      form.set('chat_id', job.chat);
      let method = 'sendMessage';
      if (job.step === 0) {
        const photos = db.prepare('SELECT jpeg FROM photos WHERE id=? ORDER BY seq').all(job.id);
        method = photos.length === 1 ? 'sendPhoto' : 'sendMediaGroup';
        if (photos.length > 1)
          form.set(
            'media',
            JSON.stringify(photos.map((_, i) => ({ type: 'photo', media: 'attach://p' + i }))),
          );
        photos.forEach(({ jpeg }, i) =>
          form.set(
            photos.length === 1 ? 'photo' : 'p' + i,
            new Blob([jpeg], { type: 'image/jpeg' }),
            'photo.jpg',
          ),
        );
      } else {
        form.set('text', chunks[job.step - 1]);
        form.set('link_preview_options', JSON.stringify({ is_disabled: true }));
      }
      db.prepare("UPDATE deliveries SET status='sending' WHERE id=? AND chat=?").run(job.id, job.chat);
      let status = 'review',
        delay = 0,
        step = job.step;
      try {
        const response = await send('https://api.telegram.org/bot' + token + '/' + method, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(30000),
        });
        const result = await response.json();
        if (response.ok && result.ok === true) {
          step++;
          status = step > chunks.length ? 'done' : 'pending';
        } else if (result.error_code === 429) {
          status = 'pending';
          delay = Math.max(1, Number(result.parameters?.retry_after) || 60) * 1000;
        }
      } catch (error) {
        // Once connected, losing the reply can mean Telegram already delivered this step.
        if (beforeConnection.has(error?.cause?.code)) {
          status = 'pending';
          delay = Math.min(300, 2 ** Math.min(job.attempts + 1, 9)) * 1000;
        }
      }
      db.prepare(
        'UPDATE deliveries SET status=?,step=?,due=?,attempts=attempts+1 WHERE id=? AND chat=?',
      ).run(status, step, Date.now() + delay, job.id, job.chat);
      if (status === 'review')
        console.error('Telegram acknowledgement needs review for internal order', job.id, 'step', step);
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(
    () => tick().catch(() => console.error('Delivery database unavailable')),
    500,
  );
  timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}
