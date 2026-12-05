import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync } from 'node:fs';

const path = process.env.DB_PATH || '/var/lib/mayr/orders.sqlite';
if (!existsSync(path)) throw Error('Orders database not found');
const db = new DatabaseSync(path);
const [command, id, chat, step] = process.argv.slice(2);
try {
  if (command === 'backup' && id && !existsSync(id)) {
    await backup(db, id);
  } else if (command === 'status') {
    console.table(db.prepare('SELECT status,count(*) AS jobs FROM deliveries GROUP BY status').all());
    console.table(
      db.prepare("SELECT id,chat,step,attempts FROM deliveries WHERE status='review' ORDER BY id").all(),
    );
  } else if (
    ['retry', 'confirmed'].includes(command) &&
    /^\d+$/.test(id) &&
    /^-?\d+$/.test(chat) &&
    /^\d+$/.test(step)
  ) {
    const order = db.prepare('SELECT message FROM orders WHERE id=?').get(id);
    if (!order) throw Error('Unknown order');
    const next = Number(step) + Number(command === 'confirmed');
    const done = next > Math.ceil(Array.from(order.message).length / 3900);
    const update = db.prepare(
      "UPDATE deliveries SET step=?,status=?,due=0 WHERE id=? AND chat=? AND step=? AND status='review'",
    );
    if (update.run(next, done ? 'done' : 'pending', id, chat, step).changes !== 1)
      throw Error('No matching step awaiting review');
  } else throw Error('Use status, backup NEW_PATH, retry ID CHAT STEP, or confirmed ID CHAT STEP');
} finally {
  db.close();
}
