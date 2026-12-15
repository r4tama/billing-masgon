'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  LocalStore,
  SEED_PACKAGES,
  seedIfEmpty,
  saveCustomer,
  recordPayment,
  deletePackage,
  exportBackup,
  restoreBackup,
  applyBillingReset,
} = require('../www/js/db.js');

// Fake storage: Map-backed, localStorage-compatible.
function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
const NOW = new Date('2026-12-14T12:00:00');

test('SEED_PACKAGES: exactly 6 tiers with exact codes/speeds/prices', () => {
  assert.equal(SEED_PACKAGES.length, 6);
  assert.deepEqual(SEED_PACKAGES.map((p) => p.code), [
    '110 - 50 Mbps',
    '110 - 100 Mbps EX',
    '125 - 100 Mbps',
    '125 - 150 Mbps EX',
    '150 - 150 Mbps',
    '150 - 200 Mbps EX',
  ]);
  assert.equal(SEED_PACKAGES[0].price, 110000);
  assert.equal(SEED_PACKAGES[2].price, 125000);
  assert.equal(SEED_PACKAGES[4].price, 150000);
  assert.equal(SEED_PACKAGES[0].speedLabel, '50 Mbps');
});

test('seedIfEmpty: fresh store -> 6 packages, 1 settings, 0 customers, 0 payments', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  assert.equal((await s.all('packages')).length, 6);
  assert.equal((await s.all('customers')).length, 0);
  assert.equal((await s.all('payments')).length, 0);
  const st = await s.get('isp_settings', 1);
  assert.equal(st.isp_name, 'RT/RW NET FIBER');
  assert.ok(st.wa_template.includes('{nama}'));
});

test('seedIfEmpty: idempotent on second run', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  await seedIfEmpty(s, NOW);
  assert.equal((await s.all('packages')).length, 6);
  assert.equal((await s.all('isp_settings')).length, 1);
});

test('seedIfEmpty: baris paket disimpan snake_case sesuai kolom SQLite (speed_label, bukan speedLabel)', async () => {
  const inserts = [];
  const spyStore = {
    count: async () => 0,
    insert: async (table, row) => { inserts.push({ table, row }); return 1; },
  };
  await seedIfEmpty(spyStore, NOW);
  const pkg = inserts.find((i) => i.table === 'packages').row;
  assert.equal(pkg.speed_label, '50 Mbps');
  assert.equal(pkg.speedLabel, undefined);
  assert.equal(pkg.code, '110 - 50 Mbps');
  assert.ok('created_at' in pkg);
  const st = inserts.find((i) => i.table === 'isp_settings').row;
  assert.equal(st.isp_name, 'RT/RW NET FIBER');
  assert.equal(st.wa_template.includes('{nama}'), true);
});

test('saveCustomer create Belum Bayar: billing_start = now ym, last_paid null, id 1', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const id = await saveCustomer(s, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  assert.equal(id, 1);
  const c = await s.get('customers', id);
  assert.equal(c.name, 'Budi');
  assert.equal(c.billing_start_period, '2026-12');
  assert.equal(c.last_paid_period, null);
  assert.equal(c.payment_status, 'Belum Bayar');
});

test('saveCustomer create Lunas: last_paid = now ym', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const id = await saveCustomer(s, { name: 'Ani', phone: '0812', address: 'Jl. B', packageId: 2, dueDay: 5, status: 'Lunas', isActive: 1 }, NOW);
  const c = await s.get('customers', id);
  assert.equal(c.payment_status, 'Lunas');
  assert.equal(c.last_paid_period, '2026-12');
});

test('recordPayment: snapshot + Lunas + receipt INV-202612-0001 + change math', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const cid = await saveCustomer(s, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  const result = await recordPayment(s, { customerId: cid, method: 'Tunai', extraAmount: 0, cashReceived: 200000, note: '' }, NOW);
  const receipt = result.receipt;
  assert.equal(receipt.receipt_no, 'INV-202612-0001');
  assert.equal(receipt.total_amount, 110000);
  assert.equal(receipt.change_amount, 90000);
  assert.equal(receipt.base_amount, 110000);
  assert.equal(receipt.customer_name, 'Budi');
  const pay = (await s.all('payments'))[0];
  assert.equal(pay.customer_name_snap, 'Budi');
  assert.equal(pay.customer_address_snap, 'Jl. A');
  assert.equal(pay.package_code_snap, '110 - 50 Mbps');
  const c = await s.get('customers', cid);
  assert.equal(c.payment_status, 'Lunas');
  assert.equal(c.last_paid_period, '2026-12');
  assert.equal((await s.all('payments')).length, 1);
});

test('recordPayment: non-Tunai change is 0; extra amount adds to total', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const cid = await saveCustomer(s, { name: 'Ani', phone: '0812', address: 'Jl. B', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  const result = await recordPayment(s, { customerId: cid, method: 'QRIS', extraAmount: 5000, cashReceived: 0, note: 'biaya admin' }, NOW);
  assert.equal(result.receipt.total_amount, 115000);
  assert.equal(result.receipt.change_amount, 0);
});

test('recordPayment: receipt numbers increment per period', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const c1 = await saveCustomer(s, { name: 'A', phone: '1', address: 'x', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  const c2 = await saveCustomer(s, { name: 'B', phone: '2', address: 'y', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  await recordPayment(s, { customerId: c1, method: 'Tunai', extraAmount: 0, cashReceived: 110000, note: '' }, NOW);
  const r2 = await recordPayment(s, { customerId: c2, method: 'Tunai', extraAmount: 0, cashReceived: 110000, note: '' }, NOW);
  assert.equal(r2.receipt.receipt_no, 'INV-202612-0002');
});

test('deletePackage: blocked when an active customer uses it', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  await saveCustomer(s, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  await assert.rejects(() => deletePackage(s, 1), /masih dipakai/);
});

test('deletePackage: allowed when no active customer uses it', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  await saveCustomer(s, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 0 }, NOW);
  await deletePackage(s, 1);
  assert.equal(await s.get('packages', 1), null);
});

test('exportBackup/restoreBackup: roundtrip preserves all 4 tables', async () => {
  const s1 = new LocalStore(fakeStorage());
  await seedIfEmpty(s1, NOW);
  const cid = await saveCustomer(s1, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, NOW);
  await recordPayment(s1, { customerId: cid, method: 'Tunai', extraAmount: 0, cashReceived: 110000, note: '' }, NOW);
  const backup = await exportBackup(s1);
  const tables1 = { ...backup };
  delete tables1.exported_at;

  const s2 = new LocalStore(fakeStorage());
  await restoreBackup(s2, backup, NOW);
  const after = await exportBackup(s2);
  const tables2 = { ...after };
  delete tables2.exported_at;
  assert.deepEqual(tables2, tables1);
  assert.equal((await s2.all('customers')).length, 1);
  assert.equal((await s2.all('payments')).length, 1);
});

test('applyBillingReset: Lunas from prior period reset, Belum Bayar never touched', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const paidLastMonth = await saveCustomer(s, { name: 'A', phone: '1', address: 'x', packageId: 1, dueDay: 10, status: 'Lunas', isActive: 1 }, new Date('2026-11-20T12:00:00'));
  const unpaidOld = await saveCustomer(s, { name: 'B', phone: '2', address: 'y', packageId: 1, dueDay: 10, status: 'Belum Bayar', isActive: 1 }, new Date('2026-10-20T12:00:00'));
  const paidNow = await saveCustomer(s, { name: 'C', phone: '3', address: 'z', packageId: 1, dueDay: 10, status: 'Lunas', isActive: 1 }, NOW);

  await applyBillingReset(s, NOW);
  assert.equal((await s.get('customers', paidLastMonth)).payment_status, 'Belum Bayar');
  assert.equal((await s.get('customers', unpaidOld)).payment_status, 'Belum Bayar');
  assert.equal((await s.get('customers', paidNow)).payment_status, 'Lunas');
});

test('saveCustomer Lunas then next cycle reset keeps arrears counting from billing_start', async () => {
  const s = new LocalStore(fakeStorage());
  await seedIfEmpty(s, NOW);
  const cid = await saveCustomer(s, { name: 'Budi', phone: '0811', address: 'Jl. A', packageId: 1, dueDay: 10, status: 'Lunas', isActive: 1 }, new Date('2026-10-20T12:00:00'));
  await applyBillingReset(s, NOW);
  const c = await s.get('customers', cid);
  assert.equal(c.payment_status, 'Belum Bayar');
});
