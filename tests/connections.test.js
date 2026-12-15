'use strict';
// db.js membaca `window` saat load — sediakan stub agar jalur native bisa diuji
// tanpa device. Setiap file test berjalan di proses Node terpisah.
globalThis.window = {
  Capacitor: { isNativePlatform: () => true, Plugins: { CapacitorSQLite: {} } },
  localStorage: {
    getItem: () => null, setItem: () => {}, removeItem: () => {},
  },
};

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { connectSqlite, makeSqliteConnection } = require('../www/js/db.js');

// Plugin palsu yang merekam semua panggilan bridge native.
function fakePlugin(opts = {}) {
  const calls = { checkConsistency: [], isConnection: [], retrieveConnection: [], createConnection: [], closeConnection: [], open: [], isDBOpen: [], execute: [], run: [], query: [] };
  const plugin = {
    calls,
    checkConnectionsConsistency: async (o) => { calls.checkConsistency.push(o); return { result: true }; },
    isConnection: async (o) => { calls.isConnection.push(o); return { result: !!opts.isConnectionResult }; },
    retrieveConnection: async (o) => { calls.retrieveConnection.push(o); return { retrieved: true }; },
    createConnection: async (o) => {
      calls.createConnection.push(o);
      // native asli: throw "already exists" hanya selama koneksi lama masih
      // terdaftar; setelah closeConnection, create berikutnya berhasil.
      if (opts.createThrows === 'already-exists' && calls.createConnection.length === 1) {
        const err = new Error('CreateConnection: Connection wifibilling already exists');
        throw err;
      }
      return;
    },
    closeConnection: async (o) => { calls.closeConnection.push(o); return; },
    open: async (o) => { calls.open.push(o); return; },
    close: async (o) => { calls.close.push(o); return; },
    isDBOpen: async (o) => { calls.isDBOpen.push(o); return { result: !!opts.isDBOpenResult }; },
    execute: async (o) => { calls.execute.push(o); return { changes: { changes: 0 } }; },
    run: async (o) => { calls.run.push(o); return { changes: { changes: 1 } }; },
    query: async (o) => {
      calls.query.push(o);
      if (String(o.statement).includes('last_insert_rowid')) return { values: [{ id: 5 }] };
      return { values: [] };
    },
  };
  return plugin;
}

test('connectSqlite: fresh -> checkConsistency, isConnection, createConnection, isDBOpen, open, DDL x4', async () => {
  const plugin = fakePlugin();
  const store = await connectSqlite(plugin);
  assert.equal(plugin.calls.checkConsistency.length, 1);
  assert.deepEqual(plugin.calls.checkConsistency[0], { dbNames: [], openModes: [] });
  assert.equal(plugin.calls.isConnection.length, 1);
  assert.equal(plugin.calls.createConnection.length, 1);
  assert.equal(plugin.calls.isDBOpen.length, 1);
  assert.equal(plugin.calls.open.length, 1, 'isDBOpen false -> harus dibuka');
  assert.equal(plugin.calls.execute.filter((c) => String(c.statements).startsWith('CREATE TABLE')).length, 4);
  assert.equal(plugin.calls.closeConnection.length, 0, 'tidak boleh ada closeConnection di alur normal');
});

test('connectSqlite: koneksi sudah ada (isConnection true) -> retrieveConnection, TANPA createConnection', async () => {
  const plugin = fakePlugin({ isConnectionResult: true, isDBOpenResult: true });
  await connectSqlite(plugin);
  assert.equal(plugin.calls.retrieveConnection.length, 1);
  assert.equal(plugin.calls.createConnection.length, 0, 'koneksi ada -> jangan buat ulang');
  assert.equal(plugin.calls.open.length, 0, 'isDBOpen true -> jangan open ulang');
  assert.equal(plugin.calls.closeConnection.length, 0);
});

test('connectSqlite: "already exists" -> closeConnection SEKALI lalu createConnection ulang', async () => {
  const plugin = fakePlugin({ createThrows: 'already-exists' });
  const store = await connectSqlite(plugin);
  assert.equal(plugin.calls.createConnection.length, 2);
  assert.equal(plugin.calls.closeConnection.length, 1, 'pemulihan lintas-halaman: tutup sekali saja');
  assert.ok(store, 'store tetap terbentuk');
});

test('connectSqlite: isConnection/retrieveConnection gagal (native tidak punya) -> fallback create', async () => {
  const plugin = fakePlugin();
  plugin.isConnection = async () => { throw new Error('Method isConnection not implemented'); };
  const store = await connectSqlite(plugin);
  assert.equal(plugin.calls.createConnection.length, 1);
  assert.equal(plugin.calls.closeConnection.length, 0);
});

test('connectSqlite: isConnection TIDAK ADA (undefined -> TypeError sinkron) -> tetap create', async () => {
  const plugin = fakePlugin();
  plugin.isConnection = undefined;
  plugin.retrieveConnection = undefined;
  const store = await connectSqlite(plugin);
  assert.equal(plugin.calls.createConnection.length, 1);
  assert.equal(plugin.calls.closeConnection.length, 0);
  assert.ok(store);
});

test('makeSqliteConnection: bentuk panggilan bridge benar (open/isDBOpen/execute/run/query)', async () => {
  const plugin = fakePlugin({ isDBOpenResult: false });
  const conn = makeSqliteConnection(plugin, 'wifibilling');

  await conn.open();
  assert.deepEqual(plugin.calls.open[0], { database: 'wifibilling', readonly: false });

  await conn.isDBOpen();
  assert.deepEqual(plugin.calls.isDBOpen[0], { database: 'wifibilling', readonly: false });

  await conn.execute('CREATE TABLE x (id INTEGER)');
  assert.deepEqual(plugin.calls.execute[0].statements, 'CREATE TABLE x (id INTEGER)');

  await conn.run('INSERT INTO x (a) VALUES (?)', [7]);
  assert.deepEqual(plugin.calls.run[0].statement, 'INSERT INTO x (a) VALUES (?)');
  assert.deepEqual(plugin.calls.run[0].values, [7]);

  await conn.query('SELECT * FROM x WHERE a = ?', [7]);
  assert.deepEqual(plugin.calls.query[0].values, [7]);
});
