import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY REFERENCES reservations(id), message TEXT NOT NULL, signature TEXT NOT NULL, draft TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS order_lines (id INTEGER REFERENCES orders(id), product TEXT, qty REAL NOT NULL, PRIMARY KEY(id,product));
    CREATE INDEX IF NOT EXISTS reserved_product ON order_lines(product,id);
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER REFERENCES orders(id), seq INTEGER, jpeg BLOB NOT NULL, PRIMARY KEY(id,seq));
    CREATE TABLE IF NOT EXISTS deliveries (
      id INTEGER REFERENCES orders(id), chat TEXT, step INTEGER DEFAULT 0, status TEXT DEFAULT 'pending',
      due INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0, PRIMARY KEY(id,chat));
    CREATE TABLE IF NOT EXISTS trends (key TEXT PRIMARY KEY, body TEXT, etag TEXT);`);
  function transaction(write) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const number = (id) => (id <= 9000000 ? String(999999 + id) : 'V' + id);
  function reserve(token) {
    // Check before insertion, including on retry, so retries do not consume sequence numbers.
    return transaction(() => {
      const row = db.prepare('SELECT id FROM reservations WHERE token=?').get(token);
      return number(
        row?.id ??
          Number(db.prepare('INSERT INTO reservations(token) VALUES(?)').run(token).lastInsertRowid),
      );
    });
  }
  function accept(token, expected, message, files, chats, signature, draft, catalog) {
    return transaction(() => {
      const row = db.prepare('SELECT id FROM reservations WHERE token=?').get(token);
      if (!row || number(row.id) !== expected) return false;
      const existing = db.prepare('SELECT signature FROM orders WHERE id=?').get(row.id);
      if (existing) return existing.signature === signature;
      const since = Date.now() - 86400000;
      for (const { id, qty } of draft.items) {
        const { reserved } = db
          .prepare(
            'SELECT COALESCE(sum(qty),0) AS reserved FROM order_lines l JOIN orders o ON l.id=o.id WHERE product=? AND created>?',
          )
          .get(id, since);
        if (reserved + qty > catalog.get(id).stock.grz + 1e-8) return false;
      }
      db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(
        row.id,
        message,
        signature,
        JSON.stringify(draft),
        Date.now(),
      );
      for (const { id, qty } of draft.items)
        db.prepare('INSERT INTO order_lines VALUES(?,?,?)').run(row.id, id, qty);
      files.forEach((bytes, i) => db.prepare('INSERT INTO photos VALUES(?,?,?)').run(row.id, i, bytes));
      chats.forEach((chat) =>
        db.prepare('INSERT INTO deliveries(id,chat,due) VALUES(?,?,?)').run(row.id, chat, Date.now()),
      );
      return true;
    });
  }
  const bucket = {
    async get(key) {
      const row = db.prepare('SELECT body,etag FROM trends WHERE key=?').get(key);
      return row && { etag: row.etag, json: async () => JSON.parse(row.body) };
    },
    async put(key, body, { onlyIf }) {
      const etag = randomUUID();
      const result = onlyIf.etagMatches
        ? db
            .prepare('UPDATE trends SET body=?,etag=? WHERE key=? AND etag=?')
            .run(body, etag, key, onlyIf.etagMatches)
        : db.prepare('INSERT OR IGNORE INTO trends VALUES(?,?,?)').run(key, body, etag);
      return result.changes ? { etag } : null;
    },
  };
  return { db, bucket, reserve, accept, number };
}
