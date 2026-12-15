/* ============================================================
   Wifi Billing — billing_engine.js
   Port 1:1 dari includes/billing_engine.php + includes/helpers.php
   - Opsi B: reset bulanan berbasis due_day (hanya yang Lunas)
   - Tunggakan multi-bulan (>= 2 bulan)
   - Format Rupiah & nomor WA
   Berjalan di browser (window.KasirEngine) dan Node (module.exports).
   ============================================================ */
(function (root) {
  'use strict';

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /**
   * Periode tagihan aktif (YYYY-MM) untuk due_day tertentu.
   * Jika hari ini >= due_day (dibatasi akhir bulan), periode = bulan ini;
   * jika belum, periode = bulan lalu.
   * (Port resolve_active_billing_ym)
   */
  function resolveActiveBillingYm(dueDay, today) {
    today = today || new Date();
    const year = today.getFullYear();
    const month = today.getMonth(); // 0-based
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const effectiveDue = Math.min(dueDay, daysInMonth);
    const currentDay = today.getDate();

    if (currentDay >= effectiveDue) {
      return pad2(year) + '-' + pad2(month + 1);
    }
    const prev = new Date(year, month - 1, 1);
    return pad2(prev.getFullYear()) + '-' + pad2(prev.getMonth() + 1);
  }

  /** Selisih bulan utuh antara dua YYYY-MM (b - a). (Port ym_diff_months) */
  function ymDiffMonths(a, b) {
    const ay = parseInt(a.slice(0, 4), 10);
    const am = parseInt(a.slice(5, 7), 10);
    const by = parseInt(b.slice(0, 4), 10);
    const bm = parseInt(b.slice(5, 7), 10);
    return (by - ay) * 12 + (bm - am);
  }

  /**
   * Bulan tunggakan pelanggan 'Belum Bayar':
   * selisih periode aktif dengan last_paid_period (atau billing_start_period jika belum pernah bayar).
   * 'Lunas' -> selalu 0. (Port compute_overdue_months)
   */
  function computeOverdueMonths(customer, today) {
    if (!customer || customer.payment_status !== 'Belum Bayar') {
      return 0;
    }
    const activeYm = resolveActiveBillingYm(Number(customer.due_day) || 10, today);
    const baseline = customer.last_paid_period || customer.billing_start_period;
    if (!baseline) {
      return 0;
    }
    return Math.max(0, ymDiffMonths(baseline, activeYm));
  }

  /**
   * Opsi B — daftar id pelanggan yang harus di-reset ke 'Belum Bayar':
   * hanya yang berstatus 'Lunas' dari periode sebelumnya, dan kalender sudah
   * melewati due_day bulan berikutnya (active_billing_ym > last_paid_period).
   * Pelanggan 'Belum Bayar' TIDAK PERNAH masuk daftar ini. (Port run_billing_cycle — murni)
   */
  function computeBillingReset(rows, today) {
    const out = [];
    if (!Array.isArray(rows)) {
      return out;
    }
    for (const row of rows) {
      if (!row || row.payment_status !== 'Lunas') {
        continue;
      }
      if (!row.last_paid_period) {
        continue;
      }
      const activeYm = resolveActiveBillingYm(Number(row.due_day) || 10, today);
      if (activeYm > row.last_paid_period) {
        out.push(row.id);
      }
    }
    return out;
  }

  /** Format nominal Rupiah tanpa desimal. (Port format_rupiah) */
  function formatRupiah(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    return 'Rp' + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /** Normalisasi nomor HP Indonesia ke format 62... (Port format_wa_number) */
  function formatWaNumber(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('0')) {
      return '62' + digits.slice(1);
    }
    if (!digits.startsWith('62')) {
      return '62' + digits;
    }
    return digits;
  }

  /** Periode berjalan YYYY-MM. (Port current_ym) */
  function currentYm(date) {
    const d = date || new Date();
    return pad2(d.getFullYear()) + '-' + pad2(d.getMonth() + 1);
  }

  /**
   * Helper TERPUSAT untuk membuka WhatsApp (Business di Android).
   * - cleanPhone: nomor ternormalisasi 62... (tanpa 08/format lain)
   * - waMeUrl: tautan web standar (fallback & platform non-Android)
   * - androidIntentUrl: intent:// yang menargetkan PERSIS
   *   com.whatsapp.w4b (WhatsApp Business); bila paket tidak terpasang,
   *   sistem otomatis membuka S.browser_fallback_url (wa.me) di browser.
   */
  function buildWhatsAppTargets(phone, message) {
    const cleanPhone = formatWaNumber(phone);
    const encodedText = encodeURIComponent(String(message == null ? '' : message));
    const waMeUrl = 'https://wa.me/' + cleanPhone + '?text=' + encodedText;
    const androidIntentUrl =
      'intent://send?phone=' + cleanPhone + '&text=' + encodedText +
      '#Intent;scheme=whatsapp;package=com.whatsapp.w4b;' +
      'S.browser_fallback_url=' + encodeURIComponent(waMeUrl) + ';end';
    return { cleanPhone: cleanPhone, waMeUrl: waMeUrl, androidIntentUrl: androidIntentUrl };
  }

  const api = {
    resolveActiveBillingYm,
    ymDiffMonths,
    computeOverdueMonths,
    computeBillingReset,
    formatRupiah,
    formatWaNumber,
    currentYm,
    buildWhatsAppTargets,
  };

  root.KasirEngine = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
