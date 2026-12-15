'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SqliteStore } = require('../www/js/db.js');

// Fake connection: merekam panggilan ke API plugin @capacitor-community/sqlite.
// execute(statements, transaction, isSQL92) — TIDAK bind values;
// run(statement, values, ...) — bind values (write berparameter);
// query(statement, values) — baca + bind values.
function fakeConn() {
  const calls = { execute: [], run: [], query: [] };
  const conn = {
    calls,
    execute: async (...args) => { calls.execute.push(args); return { changes: { changes: 0, lastId: 1 } }; },
    run: async (...args) => { calls.run.push(args); return { changes: { changes: 1, lastId: 1 } }; },
    query: async (...args) => {
      calls.query.push(args);
      if (String(args[0]).includes('last_insert_rowid')) return { values: [{ id: 7 }] };
      if (String(args[0]).includes('COUNT(*)')) return { values: [{ c: 1 }] };
      return { values: [{ id: 1, name: 'X' }] };
    },
  };
  return conn;
}

test('SqliteStore._ensureSchema: pakai execute tanpa nilai (DDL)', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  await store._ensureSchema();
  assert.equal(conn.calls.execute.length, 4);
  conn.calls.execute.forEach((args) => {
    assert.ok(String(args[0]).startsWith('CREATE TABLE'));
    assert.equal(args.length, 1, 'DDL harus dipanggil tanpa argumen kedua (values)');
  });
  assert.equal(conn.calls.run.length, 0);
});

test('SqliteStore.insert: pakai run() dengan values (bukan execute)', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  const id = await store.insert('customers', { name: 'Budi', phone: '0811' });
  assert.equal(id, 7);
  const runCalls = conn.calls.run;
  assert.equal(runCalls.length, 1);
  assert.ok(runCalls[0][0].startsWith('INSERT INTO customers'));
  assert.deepEqual(runCalls[0][1], ['Budi', '0811']);
  // execute TIDAK boleh dipakai untuk INSERT berparameter
  assert.equal(conn.calls.execute.filter((a) => String(a[0]).startsWith('INSERT')).length, 0);
});

test('SqliteStore.update: pakai run() dengan SET + params', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  await store.update('customers', 3, { name: 'Ani', due_day: 5 });
  const runCalls = conn.calls.run;
  assert.equal(runCalls.length, 1);
  assert.ok(runCalls[0][0].startsWith('UPDATE customers SET'));
  assert.deepEqual(runCalls[0][1], ['Ani', 5, 3]);
});

test('SqliteStore.remove: pakai run() dengan WHERE id = ?', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  await store.remove('packages', 9);
  assert.equal(conn.calls.run.length, 1);
  assert.ok(conn.calls.run[0][0].startsWith('DELETE FROM packages'));
  assert.deepEqual(conn.calls.run[0][1], [9]);
});

test('SqliteStore.wipe: execute DELETE tanpa values, urut payments->customers->packages->isp_settings', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  await store.wipe();
  const dels = conn.calls.execute.filter((a) => String(a[0]).startsWith('DELETE'));
  assert.deepEqual(
    dels.map((a) => a[0]),
    ['DELETE FROM payments', 'DELETE FROM customers', 'DELETE FROM packages', 'DELETE FROM isp_settings']
  );
  dels.forEach((a) => assert.equal(a.length, 1));
});

test('SqliteStore.query: all/get/count memakai query() dengan values', async () => {
  const conn = fakeConn();
  const store = new SqliteStore(conn);
  await store.all('customers');
  await store.get('customers', 2);
  await store.count('payments');
  assert.equal(conn.calls.query.length, 3);
  assert.deepEqual(conn.calls.query[0][0], 'SELECT * FROM customers');
  assert.deepEqual(conn.calls.query[1][1], [2]);
});
