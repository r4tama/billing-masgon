/* ============================================================
   Kasir WiFi — app.js
   Modal logic, client-side filter/search, cash change calc,
   native <canvas> thermal receipt renderer + PNG download.
   ============================================================ */

(function () {
  'use strict';

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  function formatRupiah(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    return 'Rp' + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  window.formatRupiah = formatRupiah;

  /* ---------------- Modal open/close ---------------- */
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }
  window.openModal = openModal;
  window.closeModal = closeModal;

  $$('.modal-overlay').forEach((ov) => {
    ov.addEventListener('click', (e) => {
      if (e.target === ov) ov.classList.remove('open');
    });
  });

  /* ---------------- Search & filter (client-side) ---------------- */
  const searchInput = $('#searchInput');
  const packageFilter = $('#packageFilter');
  const statusPills = $$('.status-pill');
  let activeStatus = 'semua';

  function applyFilters() {
    const q = (searchInput && searchInput.value || '').toLowerCase().trim();
    const pkg = packageFilter && packageFilter.value || '';
    $$('.customer-card').forEach((card) => {
      const name = (card.dataset.name || '').toLowerCase();
      const addr = (card.dataset.address || '').toLowerCase();
      const phone = (card.dataset.phone || '').toLowerCase();
      const cardPkg = card.dataset.packageId || '';
      const cardStatus = card.dataset.status || '';
      const overdueMonths = Number(card.dataset.overdue || 0);

      let matchQ = !q || name.includes(q) || addr.includes(q) || phone.includes(q);
      let matchPkg = !pkg || cardPkg === pkg;
      let matchStatus = true;
      if (activeStatus === 'belum') matchStatus = cardStatus === 'Belum Bayar';
      else if (activeStatus === 'tunggak') matchStatus = cardStatus === 'Belum Bayar' && overdueMonths >= 2;
      else if (activeStatus === 'lunas') matchStatus = cardStatus === 'Lunas';

      card.style.display = (matchQ && matchPkg && matchStatus) ? '' : 'none';
    });
  }

  if (searchInput) searchInput.addEventListener('input', applyFilters);
  if (packageFilter) packageFilter.addEventListener('change', applyFilters);
  statusPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      statusPills.forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      activeStatus = pill.dataset.status;
      applyFilters();
    });
  });

  /* ---------------- Customer modal (create/edit/delete) ---------------- */
  const customerForm = $('#customerForm');
  if (customerForm) {
    window.openCustomerModal = function (mode, data) {
      customerForm.reset();
      $('#cf_action').value = mode === 'edit' ? 'update' : 'create';
      $('#cf_id').value = data && data.id ? data.id : '';
      $('#customerModalTitle').textContent = mode === 'edit' ? 'Edit Pelanggan' : 'Tambah Pelanggan';
      if (data) {
        $('#cf_name').value = data.name || '';
        $('#cf_phone').value = data.phone || '';
        $('#cf_address').value = data.address || '';
        $('#cf_package_id').value = data.packageId || '';
        $('#cf_due_day').value = data.dueDay || 10;
        $('#cf_payment_status').value = data.status || 'Belum Bayar';
        $('#cf_is_active').checked = data.isActive !== false;
      } else {
        $('#cf_is_active').checked = true;
      }
      openModal('customerModal');
    };

    customerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(customerForm);
      fd.set('is_active', $('#cf_is_active').checked ? '1' : '0');
      const res = await fetch('api/customer_save.php', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok) {
        location.reload();
      } else {
        alert(json.error || 'Gagal menyimpan pelanggan.');
      }
    });
  }

  window.deleteCustomer = async function (id, name) {
    if (!confirm('Hapus pelanggan "' + name + '"? Tindakan ini tidak bisa dibatalkan.')) return;
    const fd = new FormData();
    fd.set('action', 'delete');
    fd.set('id', id);
    fd.set('csrf_token', window.CSRF_TOKEN || '');
    const res = await fetch('api/customer_save.php', { method: 'POST', body: fd });
    const json = await res.json();
    if (json.ok) location.reload();
    else alert(json.error || 'Gagal menghapus pelanggan.');
  };

  /* ---------------- Payment modal ---------------- */
  const payForm = $('#payForm');
  let payBaseAmount = 0;

  window.openPayModal = function (customer) {
    if (!payForm) return;
    payForm.reset();
    $('#pay_customer_id').value = customer.id;
    $('#payCustomerName').textContent = customer.name;
    $('#payCustomerAddr').textContent = customer.address;
    $('#payPackageInfo').textContent = customer.packageCode + ' • Periode ' + customer.period;
    payBaseAmount = Number(customer.price) || 0;
    $('#pay_extra_amount').value = 0;
    updatePayTotal();
    togglePayCashPanel();
    openModal('payModal');
  };

  function updatePayTotal() {
    const extra = Number($('#pay_extra_amount').value) || 0;
    const total = payBaseAmount + extra;
    $('#payTotalDisplay').textContent = formatRupiah(total);
    updateChange();
  }
  function updateChange() {
    const method = $('#pay_payment_method').value;
    const total = payBaseAmount + (Number($('#pay_extra_amount').value) || 0);
    const cash = Number($('#pay_cash_received').value) || 0;
    const changeEl = $('#payChangeDisplay');
    if (method === 'Tunai') {
      const change = Math.max(0, cash - total);
      changeEl.textContent = 'Kembalian: ' + formatRupiah(change);
      changeEl.style.display = '';
    } else {
      changeEl.style.display = 'none';
    }
  }
  function togglePayCashPanel() {
    const method = $('#pay_payment_method').value;
    const panel = $('#payCashPanel');
    if (panel) panel.style.display = method === 'Tunai' ? '' : 'none';
    updateChange();
  }

  if (payForm) {
    $('#pay_extra_amount').addEventListener('input', updatePayTotal);
    $('#pay_cash_received').addEventListener('input', updateChange);
    $('#pay_payment_method').addEventListener('change', togglePayCashPanel);
    $$('.quickcash button').forEach((b) => {
      b.addEventListener('click', () => {
        const total = payBaseAmount + (Number($('#pay_extra_amount').value) || 0);
        const v = b.dataset.cash === 'exact' ? total : Number(b.dataset.cash);
        $('#pay_cash_received').value = v;
        updateChange();
      });
    });

    payForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(payForm);
      const res = await fetch('api/pay_process.php', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok) {
        closeModal('payModal');
        showReceipt(json.receipt);
      } else {
        alert(json.error || 'Gagal memproses pembayaran.');
      }
    });
  }

  /* ---------------- Receipt: native canvas renderer ---------------- */
  function wrapText(ctx, text, maxWidth) {
    const words = String(text).split(' ');
    const lines = [];
    let line = '';
    words.forEach((w) => {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else {
        line = test;
      }
    });
    if (line) lines.push(line);
    return lines;
  }

  function drawReceipt(canvas, r, scale) {
    const W = 320;
    const padX = 16;
    const lineH = 18;
    const ctx = canvas.getContext('2d');

    // Pre-measure height by drawing on a throwaway pass.
    const rows = [];
    rows.push({ t: 'center-bold', v: r.isp_name });
    rows.push({ t: 'center', v: r.isp_address });
    rows.push({ t: 'center', v: 'WA: ' + r.isp_phone });
    rows.push({ t: 'dashed' });
    rows.push({ t: 'row', l: 'No. Nota', v: r.receipt_no });
    rows.push({ t: 'row', l: 'Tanggal', v: r.paid_at });
    rows.push({ t: 'dashed' });
    rows.push({ t: 'row', l: 'Pelanggan', v: r.customer_name });
    rows.push({ t: 'wrap', l: 'Alamat', v: r.customer_address });
    rows.push({ t: 'row', l: 'Periode', v: r.billing_period });
    rows.push({ t: 'row', l: 'Paket', v: r.package_code });
    rows.push({ t: 'row', l: 'Kecepatan', v: r.speed_label });
    rows.push({ t: 'dashed' });
    rows.push({ t: 'row', l: 'Tarif Paket', v: formatRupiah(r.base_amount) });
    if (r.extra_amount > 0) rows.push({ t: 'row', l: 'Biaya Tambahan', v: formatRupiah(r.extra_amount) });
    rows.push({ t: 'row-bold', l: 'TOTAL BAYAR', v: formatRupiah(r.total_amount) });
    rows.push({ t: 'row', l: 'Metode', v: r.payment_method });
    if (r.payment_method === 'Tunai') {
      rows.push({ t: 'row', l: 'Uang Diterima', v: formatRupiah(r.cash_received) });
      rows.push({ t: 'row', l: 'Kembalian', v: formatRupiah(r.change_amount) });
    }
    if (r.note) rows.push({ t: 'wrap', l: 'Catatan', v: r.note });
    rows.push({ t: 'stamp', v: '[ LUNAS ]' });
    rows.push({ t: 'dashed' });
    rows.push({ t: 'foot', v: r.receipt_footer });

    // Measure total height
    ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
    let h = 24;
    rows.forEach((row) => {
      if (row.t === 'dashed') { h += 14; return; }
      if (row.t === 'wrap') {
        const lines = wrapText(ctx, row.v, W - padX * 2 - 90);
        h += lineH * Math.max(1, lines.length);
        return;
      }
      if (row.t === 'stamp') { h += 36; return; }
      h += lineH;
    });
    h += 20;

    canvas.width = W * scale;
    canvas.height = h * scale;
    canvas.style.width = W + 'px';
    canvas.style.height = h + 'px';
    ctx.scale(scale, scale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, h);
    ctx.fillStyle = '#111827';
    ctx.textBaseline = 'alphabetic';

    let y = 24;
    function dashedLine(yy) {
      ctx.save();
      ctx.strokeStyle = '#71717A';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padX, yy);
      ctx.lineTo(W - padX, yy);
      ctx.stroke();
      ctx.restore();
    }

    rows.forEach((row) => {
      if (row.t === 'dashed') { dashedLine(y); y += 14; return; }
      if (row.t === 'center-bold' || row.t === 'center') {
        ctx.font = (row.t === 'center-bold' ? 'bold ' : '') + '12px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(row.v, W / 2, y);
        ctx.textAlign = 'left';
        y += lineH;
        return;
      }
      if (row.t === 'row' || row.t === 'row-bold') {
        ctx.font = (row.t === 'row-bold' ? 'bold ' : '') + '12px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(row.l, padX, y);
        ctx.textAlign = 'right';
        ctx.fillText(row.v, W - padX, y);
        ctx.textAlign = 'left';
        y += lineH;
        return;
      }
      if (row.t === 'wrap') {
        ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(row.l, padX, y);
        const lines = wrapText(ctx, row.v, W - padX * 2 - 90);
        lines.forEach((ln, i) => {
          ctx.textAlign = 'right';
          ctx.fillText(ln, W - padX, y + i * lineH);
          ctx.textAlign = 'left';
        });
        y += lineH * Math.max(1, lines.length);
        return;
      }
      if (row.t === 'stamp') {
        ctx.save();
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 3;
        ctx.strokeRect(padX, y - 16, W - padX * 2, 26);
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 1;
        ctx.strokeRect(padX + 3, y - 13, W - padX * 2 - 6, 20);
        ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(row.v, W / 2, y + 2);
        ctx.textAlign = 'left';
        ctx.restore();
        y += 36;
        return;
      }
      if (row.t === 'foot') {
        ctx.font = '10.5px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillStyle = '#3f3f46';
        const lines = wrapText(ctx, row.v, W - padX * 2);
        lines.forEach((ln, i) => {
          ctx.textAlign = 'center';
          ctx.fillText(ln, W / 2, y + i * 14);
          ctx.textAlign = 'left';
        });
        ctx.fillStyle = '#111827';
        y += 14 * lines.length;
        return;
      }
    });
  }

  function showReceipt(receipt) {
    const canvas = document.getElementById('receiptCanvas');
    if (!canvas) return;
    drawReceipt(canvas, receipt, 1);
    window.__lastReceipt = receipt;

    $('#waReceiptBtn').onclick = function () {
      const text = encodeURIComponent(
        'Struk Pembayaran ' + receipt.receipt_no + '\n' +
        receipt.isp_name + '\n' +
        'Pelanggan: ' + receipt.customer_name + '\n' +
        'Periode: ' + receipt.billing_period + '\n' +
        'Paket: ' + receipt.package_code + '\n' +
        'Total: ' + formatRupiah(receipt.total_amount) + '\n' +
        'Status: LUNAS'
      );
      const phoneDigits = String(receipt.customer_phone || '').replace(/\D/g, '');
      const normalized = phoneDigits.startsWith('0') ? '62' + phoneDigits.slice(1) : phoneDigits;
      window.open('https://wa.me/' + normalized + '?text=' + text, '_blank');
    };

    $('#printReceiptBtn').onclick = function () { window.print(); };

    openModal('receiptModal');
  }
  window.showReceiptFromHistory = function (receipt) { showReceipt(receipt); };

  const downloadBtn = document.getElementById('downloadReceiptBtn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', function () {
      const r = window.__lastReceipt;
      if (!r) return;
      const exportCanvas = document.createElement('canvas');
      drawReceipt(exportCanvas, r, 3); // scale: 3 for crisp mobile PNG export
      exportCanvas.toBlob(function (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName = String(r.customer_name).replace(/[^a-zA-Z0-9]+/g, '_');
        a.href = url;
        a.download = 'Struk_' + safeName + '_' + r.billing_period + '.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, 'image/png');
    });
  }

  /* ---------------- WA reminder from customer card ---------------- */
  window.sendWaReminder = function (customer, template) {
    const msg = template
      .replace('{nama}', customer.name)
      .replace('{periode}', customer.period)
      .replace('{paket}', customer.packageCode)
      .replace('{tagihan}', formatRupiah(customer.price))
      .replace('{tempo}', String(customer.dueDay));
    const phoneDigits = String(customer.phone || '').replace(/\D/g, '');
    const normalized = phoneDigits.startsWith('0') ? '62' + phoneDigits.slice(1) : phoneDigits;
    window.open('https://wa.me/' + normalized + '?text=' + encodeURIComponent(msg), '_blank');
  };

  /* ---------------- Package modal (pengaturan.php) ---------------- */
  const packageForm = $('#packageForm');
  if (packageForm) {
    window.openPackageModal = function (mode, data) {
      packageForm.reset();
      $('#pf_action').value = mode === 'edit' ? 'update' : 'create';
      $('#pf_id').value = data && data.id ? data.id : '';
      $('#packageModalTitle').textContent = mode === 'edit' ? 'Edit Paket' : 'Tambah Paket';
      if (data) {
        $('#pf_code').value = data.code || '';
        $('#pf_speed_label').value = data.speedLabel || '';
        $('#pf_price').value = data.price || '';
        $('#pf_description').value = data.description || '';
      }
      openModal('packageModal');
    };
    packageForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(packageForm);
      const res = await fetch('api/package_save.php', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok) location.reload();
      else alert(json.error || 'Gagal menyimpan paket.');
    });
  }
  window.deletePackage = async function (id, code) {
    if (!confirm('Hapus paket "' + code + '"?')) return;
    const fd = new FormData();
    fd.set('action', 'delete');
    fd.set('id', id);
    fd.set('csrf_token', window.CSRF_TOKEN || '');
    const res = await fetch('api/package_save.php', { method: 'POST', body: fd });
    const json = await res.json();
    if (json.ok) location.reload();
    else alert(json.error || 'Gagal menghapus paket.');
  };

  /* ---------------- Profile form (pengaturan.php) ---------------- */
  const profileForm = $('#profileForm');
  if (profileForm) {
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(profileForm);
      const res = await fetch('api/settings_save.php', { method: 'POST', body: fd });
      const json = await res.json();
      alert(json.ok ? 'Profil tersimpan.' : (json.error || 'Gagal menyimpan profil.'));
    });
  }

  /* ---------------- Restore backup (pengaturan.php) ---------------- */
  const restoreInput = $('#restoreFileInput');
  if (restoreInput) {
    restoreInput.addEventListener('change', async function () {
      const file = this.files[0];
      if (!file) return;
      if (!confirm('Restore akan MENGHAPUS seluruh data saat ini dan menggantinya dari file backup. Lanjutkan?')) {
        this.value = '';
        return;
      }
      const text = await file.text();
      const fd = new FormData();
      fd.set('action', 'restore_backup');
      fd.set('backup_json', text);
      fd.set('csrf_token', window.CSRF_TOKEN || '');
      const res = await fetch('api/settings_save.php', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.ok) {
        alert('Restore berhasil.');
        location.reload();
      } else {
        alert(json.error || 'Gagal restore backup.');
      }
    });
  }
})();
