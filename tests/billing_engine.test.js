'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveActiveBillingYm,
  ymDiffMonths,
  computeOverdueMonths,
  computeBillingReset,
  buildWhatsAppTargets,
} = require('../www/js/billing_engine.js');

const D = (s) => new Date(s + 'T12:00:00');

test('resolveActiveBillingYm: day >= due_day -> current month', () => {
  assert.equal(resolveActiveBillingYm(10, D('2026-12-14')), '2026-12');
});

test('resolveActiveBillingYm: day < due_day -> previous month', () => {
  assert.equal(resolveActiveBillingYm(10, D('2026-12-05')), '2026-11');
});

test('resolveActiveBillingYm: due_day 31 clamped to Feb 28 (2026-02-28 >= 28 -> Feb)', () => {
  assert.equal(resolveActiveBillingYm(31, D('2026-02-28')), '2026-02');
});

test('resolveActiveBillingYm: due_day 31 clamped to Feb 28 (2026-02-27 < 28 -> Jan)', () => {
  assert.equal(resolveActiveBillingYm(31, D('2026-02-27')), '2026-01');
});

test('resolveActiveBillingYm: due_day 1 on the 1st -> current month', () => {
  assert.equal(resolveActiveBillingYm(1, D('2026-12-01')), '2026-12');
});

test('resolveActiveBillingYm: crosses year boundary', () => {
  assert.equal(resolveActiveBillingYm(15, D('2026-01-14')), '2025-12');
});

test('ymDiffMonths: same month -> 0', () => {
  assert.equal(ymDiffMonths('2026-02', '2026-02'), 0);
});

test('ymDiffMonths: consecutive months -> 1', () => {
  assert.equal(ymDiffMonths('2026-11', '2026-12'), 1);
});

test('ymDiffMonths: across year -> 2', () => {
  assert.equal(ymDiffMonths('2025-12', '2026-02'), 2);
});

test('computeOverdueMonths: Lunas -> always 0', () => {
  const c = { payment_status: 'Lunas', last_paid_period: '2026-01', billing_start_period: '2026-01', due_day: 10 };
  assert.equal(computeOverdueMonths(c, D('2026-12-14')), 0);
});

test('computeOverdueMonths: unpaid 1 month behind -> 1', () => {
  const c = { payment_status: 'Belum Bayar', last_paid_period: '2026-11', billing_start_period: '2026-11', due_day: 10 };
  assert.equal(computeOverdueMonths(c, D('2026-12-14')), 1);
});

test('computeOverdueMonths: unpaid 2 months behind -> 2', () => {
  const c = { payment_status: 'Belum Bayar', last_paid_period: '2026-10', billing_start_period: '2026-10', due_day: 10 };
  assert.equal(computeOverdueMonths(c, D('2026-12-14')), 2);
});

test('computeOverdueMonths: never paid, started this month -> 0', () => {
  const c = { payment_status: 'Belum Bayar', last_paid_period: null, billing_start_period: '2026-12', due_day: 10 };
  assert.equal(computeOverdueMonths(c, D('2026-12-14')), 0);
});

test('computeOverdueMonths: never paid, started 2 months ago -> 2', () => {
  const c = { payment_status: 'Belum Bayar', last_paid_period: null, billing_start_period: '2026-10', due_day: 10 };
  assert.equal(computeOverdueMonths(c, D('2026-12-14')), 2);
});

test('computeBillingReset: Lunas paid last month, due passed this month -> reset', () => {
  const rows = [{ id: 1, due_day: 10, payment_status: 'Lunas', last_paid_period: '2026-11' }];
  assert.deepEqual(computeBillingReset(rows, D('2026-12-14')), [1]);
});

test('computeBillingReset: Lunas paid current period -> no reset', () => {
  const rows = [{ id: 1, due_day: 10, payment_status: 'Lunas', last_paid_period: '2026-12' }];
  assert.deepEqual(computeBillingReset(rows, D('2026-12-14')), []);
});

test('computeBillingReset: Lunas but new due day not reached yet -> no reset', () => {
  const rows = [{ id: 1, due_day: 10, payment_status: 'Lunas', last_paid_period: '2026-11' }];
  assert.deepEqual(computeBillingReset(rows, D('2026-12-05')), []);
});

test('computeBillingReset: Belum Bayar rows are NEVER reset', () => {
  const rows = [
    { id: 1, due_day: 10, payment_status: 'Belum Bayar', last_paid_period: '2026-09' },
    { id: 2, due_day: 10, payment_status: 'Belum Bayar', last_paid_period: null },
  ];
  assert.deepEqual(computeBillingReset(rows, D('2026-12-14')), []);
});

test('computeBillingReset: empty input -> empty output', () => {
  assert.deepEqual(computeBillingReset([], D('2026-12-14')), []);
});

test('buildWhatsAppTargets: normalisasi 08... -> 628... dan URL wa.me benar', () => {
  const t = buildWhatsAppTargets('081234567890', 'Halo tagihan');
  assert.equal(t.cleanPhone, '6281234567890');
  assert.equal(t.waMeUrl, 'https://wa.me/6281234567890?text=' + encodeURIComponent('Halo tagihan'));
});

test('buildWhatsAppTargets: nomor sudah 62 tidak diubah ganda', () => {
  const t = buildWhatsAppTargets('6281234567890', 'x');
  assert.equal(t.cleanPhone, '6281234567890');
});

test('buildWhatsAppTargets: intent Android menargetkan com.whatsapp.w4b + fallback wa.me', () => {
  const t = buildWhatsAppTargets('081234567890', 'Struk INV-202612-0001');
  assert.ok(t.androidIntentUrl.startsWith('intent://send?phone=6281234567890&text='));
  assert.ok(t.androidIntentUrl.includes('#Intent;scheme=whatsapp;package=com.whatsapp.w4b;'));
  assert.ok(t.androidIntentUrl.endsWith(';end'));
  // fallback = wa.me ter-encode, berisi teks pesan ter-encode
  const fallbackEncoded = t.androidIntentUrl.match(/S\.browser_fallback_url=([^;]+);end/)[1];
  assert.equal(decodeURIComponent(fallbackEncoded), t.waMeUrl);
});

test('buildWhatsAppTargets: pesan dengan spasi/kutip/& ter-encode dengan aman', () => {
  const msg = 'Halo "Budi" & tagihan Rp110.000?';
  const t = buildWhatsAppTargets('0812', msg);
  assert.equal(t.waMeUrl, 'https://wa.me/62812?text=' + encodeURIComponent(msg));
  assert.ok(t.androidIntentUrl.includes(encodeURIComponent(msg)));
  // tidak boleh ada karakter mentah berbahaya di URL
  assert.ok(!t.androidIntentUrl.includes('"'));
});
