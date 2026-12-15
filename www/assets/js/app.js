/* ============================================================
   Wifi Billing — app.js (port offline dari assets/js/app.js PHP)
   - Render halaman (Kasir / Riwayat / Pengaturan) dari KasirDB (SQLite/localStorage)
   - Modal, filter/search client-side, kalkulator kembalian
   - Renderer struk thermal canvas + download PNG (bridge Android / fallback blob)
   - Share struk via @capacitor/share (native)
   Zero CDN, zero fetch ke server, zero <table>.
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));
  const fmt = window.KasirEngine.formatRupiah;
  const waNum = window.KasirEngine.formatWaNumber;

  /** Helper terpusat buka WhatsApp (Business di Android, wa.me di platform lain). */
  function openWhatsApp(phone, message) {
    const t = window.KasirEngine.buildWhatsAppTargets(phone, message);
    if (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android') {
      window.location.href = t.androidIntentUrl;
    } else {
      window.open(t.waMeUrl, '_blank');
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    }[c]));
  }
  function escJson(obj) {
    return esc(JSON.stringify(obj));
  }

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

  /* ---------------- Kasir page ---------------- */
  let settingsCache = null;
  let packagesCache = null;

  function customerCardHtml(c) {
    const isPaid = c.payment_status === 'Lunas';
    const overdue = c.overdue;
    const cJson = escJson({
      id: c.id, name: c.name, address: c.address, phone: c.phone,
      packageId: c.package_id, packageCode: c.package_code, price: c.price,
      dueDay: c.due_day, status: c.payment_status, isActive: !!c.is_active,
      period: window.KasirEngine.resolveActiveBillingYm(Number(c.due_day) || 10, new Date()),
    });
    const badge = isPaid
      ? '<span class="badge paid">LUNAS</span>'
      : (overdue >= 2
        ? '<span class="badge overdue">BELUM BAYAR &bull; ' + overdue + ' BULAN</span>'
        : '<span class="badge unpaid">BELUM BAYAR</span>');
    const overdueNote = (!isPaid && overdue >= 2)
      ? '<div class="overdue-note">Estimasi tunggakan: <span class="mono">' + fmt(c.price * overdue) + '</span> (' + overdue + ' bulan)</div>'
      : '';
    const actions = isPaid
      ? '<button class="btn primary" onclick="alert(\'Buka Riwayat untuk melihat struk pelanggan ini.\')">Lihat Struk di Riwayat</button>'
        + '<button class="btn icon" title="Edit" onclick=\'openCustomerModal("edit", ' + cJson + ')\'>&#9998;</button>'
        + '<button class="btn icon danger" title="Hapus" onclick="deleteCustomer(' + c.id + ', ' + escJson(c.name) + ')">&#128465;</button>'
      : '<button class="btn primary" onclick=\'openPayModal(' + cJson + ')\'>Bayar Tagihan</button>'
        + '<button class="btn icon" title="Ingatkan via WA" onclick=\'sendWaReminder(' + cJson + ', ' + escJson((settingsCache && settingsCache.wa_template) || '') + ')\'>&#128172;</button>'
        + '<button class="btn icon" title="Edit" onclick=\'openCustomerModal("edit", ' + cJson + ')\'>&#9998;</button>'
        + '<button class="btn icon danger" title="Hapus" onclick="deleteCustomer(' + c.id + ', ' + escJson(c.name) + ')">&#128465;</button>';

    return '<div class="card customer-card"'
      + ' data-name="' + esc(c.name) + '"'
      + ' data-address="' + esc(c.address) + '"'
      + ' data-phone="' + esc(c.phone) + '"'
      + ' data-package-id="' + Number(c.package_id) + '"'
      + ' data-status="' + esc(c.payment_status) + '"'
      + ' data-overdue="' + overdue + '">'
      + '<div class="card-row1">'
      +   '<div>'
      +     '<div class="card-name">' + esc(c.name) + '</div>'
      +     '<div class="card-sub">' + esc(c.address) + '</div>'
      +   '</div>' + badge
      + '</div>'
      + '<div class="card-finrow">'
      +   '<div class="pkg"><span class="code mono">' + esc(c.package_code) + '</span> &bull; Tgl ' + Number(c.due_day) + '</div>'
      +   '<div class="amount mono">' + fmt(c.price) + '</div>'
      + '</div>'
      + overdueNote
      + '<div class="card-actions">' + actions + '</div>'
      + '</div>';
  }

  async function initIndex() {
    settingsCache = await KasirDB.getSettings();
    packagesCache = await KasirDB.getPackages();
    const customers = await KasirDB.getCustomers();
    const today = new Date();
    const ym = window.KasirEngine.currentYm(today);

    $('#ispName').textContent = (settingsCache && settingsCache.isp_name) || 'Wifi Billing';
    $('#monthLabel').textContent = 'Bulan berjalan: ' + today.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

    const pkgById = {};
    packagesCache.forEach((p) => { pkgById[p.id] = p; });

    const enriched = customers
      .filter((c) => Number(c.is_active) === 1)
      .map((c) => {
        const pkg = pkgById[c.package_id] || {};
        return Object.assign({}, c, {
          package_code: pkg.code || '',
          speed_label: pkg.speed_label || '',
          price: Number(pkg.price) || 0,
          overdue: window.KasirEngine.computeOverdueMonths(c, today),
        });
      });

    let collectedTotal = 0, collectedCount = 0, unpaidTotal = 0, unpaidCount = 0;
    enriched.forEach((c) => {
      if (c.payment_status === 'Lunas' && c.last_paid_period === ym) {
        collectedTotal += c.price; collectedCount++;
      }
      if (c.payment_status === 'Belum Bayar') {
        unpaidTotal += c.price * Math.max(1, c.overdue); unpaidCount++;
      }
    });
    $('#collectedTotal').textContent = fmt(collectedTotal);
    $('#collectedCount').textContent = collectedCount + ' pelanggan lunas';
    $('#unpaidTotal').textContent = fmt(unpaidTotal);
    $('#unpaidCount').textContent = unpaidCount + ' pelanggan belum bayar';

    const pkgOptions = '<option value="">Semua Paket</option>'
      + packagesCache.map((p) => '<option value="' + Number(p.id) + '">' + esc(p.code) + '</option>').join('');
    $('#packageFilter').innerHTML = pkgOptions;
    $('#cf_package_id').innerHTML = '<option value="">Pilih Paket</option>'
      + packagesCache.map((p) => '<option value="' + Number(p.id) + '">' + esc(p.code) + ' — ' + fmt(p.price) + '</option>').join('');

    if (enriched.length === 0) {
      $('#emptyState').style.display = '';
      $('#filterArea').style.display = 'none';
      $('#customerList').innerHTML = '';
    } else {
      $('#emptyState').style.display = 'none';
      $('#filterArea').style.display = '';
      $('#customerList').innerHTML = enriched.map(customerCardHtml).join('');
      applyFilters();
    }
  }

  /* ---------------- Search & filter (client-side) ---------------- */
  let activeStatus = 'semua';
  function applyFilters() {
    const searchInput = $('#searchInput');
    const packageFilter = $('#packageFilter');
    const q = ((searchInput && searchInput.value) || '').toLowerCase().trim();
    const pkg = (packageFilter && packageFilter.value) || '';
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
      const data = {
        name: $('#cf_name').value,
        phone: $('#cf_phone').value,
        address: $('#cf_address').value,
        packageId: Number($('#cf_package_id').value),
        dueDay: Number($('#cf_due_day').value),
        status: $('#cf_payment_status').value,
        isActive: $('#cf_is_active').checked,
      };
      try {
        if ($('#cf_action').value === 'update') {
          await KasirDB.updateCustomer(Number($('#cf_id').value), data);
        } else {
          await KasirDB.saveCustomer(data);
        }
        closeModal('customerModal');
        await initIndex();
      } catch (err) {
        alert(err.message || 'Gagal menyimpan pelanggan.');
      }
    });
  }

  window.deleteCustomer = async function (id, name) {
    if (!confirm('Hapus pelanggan "' + name + '"? Tindakan ini tidak bisa dibatalkan.')) return;
    try {
      await KasirDB.deleteCustomer(id);
      await initIndex();
    } catch (err) {
      alert(err.message || 'Gagal menghapus pelanggan.');
    }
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
    $('#payTotalDisplay').textContent = fmt(payBaseAmount + extra);
    updateChange();
  }
  function updateChange() {
    const method = $('#pay_payment_method').value;
    const total = payBaseAmount + (Number($('#pay_extra_amount').value) || 0);
    const cash = Number($('#pay_cash_received').value) || 0;
    const changeEl = $('#payChangeDisplay');
    if (method === 'Tunai') {
      changeEl.textContent = 'Kembalian: ' + fmt(Math.max(0, cash - total));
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
        $('#pay_cash_received').value = b.dataset.cash === 'exact' ? total : Number(b.dataset.cash);
        updateChange();
      });
    });

    payForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const result = await KasirDB.recordPayment({
          customerId: Number($('#pay_customer_id').value),
          method: $('#pay_payment_method').value,
          extraAmount: Number($('#pay_extra_amount').value) || 0,
          cashReceived: Number($('#pay_cash_received').value) || 0,
          note: $('#payForm input[name=note]').value,
        });
        closeModal('payModal');
        showReceipt(result.receipt);
      } catch (err) {
        alert(err.message || 'Gagal memproses pembayaran.');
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

  function drawReceipt(canvas, r, scale, logoImg) {
    const W = 320;
    const padX = 16;
    const lineH = 18;
    const ctx = canvas.getContext('2d');

    let logoDrawW = 0;
    let logoDrawH = 0;
    if (logoImg && logoImg.naturalWidth && logoImg.naturalHeight) {
      const maxW = 180;
      const maxH = 64;
      const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight, 1);
      logoDrawW = logoImg.naturalWidth * ratio;
      logoDrawH = logoImg.naturalHeight * ratio;
    }
    const logoBoxH = logoDrawH > 0 ? logoDrawH + 12 : 0;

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
    rows.push({ t: 'row', l: 'Tarif Paket', v: fmt(r.base_amount) });
    if (r.extra_amount > 0) rows.push({ t: 'row', l: 'Biaya Tambahan', v: fmt(r.extra_amount) });
    rows.push({ t: 'row-bold', l: 'TOTAL BAYAR', v: fmt(r.total_amount) });
    rows.push({ t: 'row', l: 'Metode', v: r.payment_method });
    if (r.payment_method === 'Tunai') {
      rows.push({ t: 'row', l: 'Uang Diterima', v: fmt(r.cash_received) });
      rows.push({ t: 'row', l: 'Kembalian', v: fmt(r.change_amount) });
    }
    if (r.note) rows.push({ t: 'wrap', l: 'Catatan', v: r.note });
    rows.push({ t: 'stamp', v: '[ LUNAS ]' });
    rows.push({ t: 'dashed' });
    rows.push({ t: 'foot', v: r.receipt_footer });

    ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
    let h = 24 + logoBoxH;
    rows.forEach((row) => {
      if (row.t === 'dashed') { h += 14; return; }
      if (row.t === 'wrap') { h += lineH * Math.max(1, wrapText(ctx, row.v, W - padX * 2 - 90).length); return; }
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
    if (logoDrawW > 0) {
      ctx.drawImage(logoImg, (W - logoDrawW) / 2, y, logoDrawW, logoDrawH);
      y += logoBoxH;
    }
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

  /* ---------------- Logo header struk (dimuat sekali, di-cache) ---------------- */
  const RECEIPT_LOGO_SRC = 'assets/img/logo.png';
  let receiptLogoPromise = null;
  function loadReceiptLogo() {
    if (!receiptLogoPromise) {
      receiptLogoPromise = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = RECEIPT_LOGO_SRC;
      });
    }
    return receiptLogoPromise;
  }

  /* ---------------- PNG save: native bridge / web fallback ---------------- */
  function receiptFileName(r) {
    const safeName = String(r.customer_name || 'struk').replace(/[^a-zA-Z0-9]+/g, '_');
    return 'Struk_' + safeName + '_' + r.billing_period + '.png';
  }
  async function renderReceiptPng(r) {
    const logoImg = await loadReceiptLogo();
    const canvas = document.createElement('canvas');
    drawReceipt(canvas, r, 3, logoImg);
    return canvas;
  }

  async function saveReceiptPng(r) {
    const canvas = await renderReceiptPng(r);
    const name = receiptFileName(r);
    if (window.AndroidReceiptBridge) {
      const ok = window.AndroidReceiptBridge.savePngToGallery(canvas.toDataURL('image/png').split(',')[1], name);
      alert(ok ? 'Struk tersimpan di Galeri → Pictures/WifiBilling' : 'Gagal menyimpan struk ke galeri.');
      return;
    }
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  }

  async function shareReceipt(r) {
    const cap = window.Capacitor && window.Capacitor.Plugins;
    if (cap && cap.Share && cap.Filesystem) {
      try {
        const name = receiptFileName(r);
        const canvas = await renderReceiptPng(r);
        await cap.Filesystem.writeFile({
          path: 'receipts/' + name,
          data: canvas.toDataURL('image/png').split(',')[1],
          directory: 'CACHE',
          recursive: true,
        });
        const uri = await cap.Filesystem.getUri({ path: 'receipts/' + name, directory: 'CACHE' });
        await cap.Share.share({
          title: 'Struk Pembayaran ' + r.receipt_no,
          text: 'Struk ' + r.receipt_no + ' — ' + r.customer_name + ' (' + fmt(r.total_amount) + ')',
          files: [uri.uri],
          dialogTitle: 'Bagikan struk',
        });
      } catch (err) {
        alert('Gagal membagikan struk: ' + (err.message || err));
      }
      return;
    }
    saveReceiptPng(r);
  }

  async function showReceipt(receipt) {
    const canvas = document.getElementById('receiptCanvas');
    if (!canvas) return;
    const logoImg = await loadReceiptLogo();
    drawReceipt(canvas, receipt, 1, logoImg);
    window.__lastReceipt = receipt;

    $('#downloadReceiptBtn').onclick = function () { saveReceiptPng(receipt); };
    $('#shareReceiptBtn').onclick = function () { shareReceipt(receipt); };

    $('#waReceiptBtn').onclick = function () {
      const text =
        'Struk Pembayaran ' + receipt.receipt_no + '\n' +
        receipt.isp_name + '\n' +
        'Pelanggan: ' + receipt.customer_name + '\n' +
        'Periode: ' + receipt.billing_period + '\n' +
        'Paket: ' + receipt.package_code + '\n' +
        'Total: ' + fmt(receipt.total_amount) + '\n' +
        'Status: LUNAS';
      openWhatsApp(receipt.customer_phone, text);
    };

    $('#printReceiptBtn').onclick = function () {
      if (window.AndroidReceiptBridge && typeof window.AndroidReceiptBridge.printReceipt === 'function') {
        try {
          const ok = window.AndroidReceiptBridge.printReceipt();
          if (!ok) alert('Gagal membuka dialog cetak: layanan print tidak tersedia di perangkat ini.');
        } catch (err) {
          alert('Gagal membuka dialog cetak: ' + (err.message || err));
        }
        return;
      }
      try {
        window.print();
      } catch (err) {
        alert('Gagal membuka dialog cetak: ' + (err.message || err));
      }
    };

    openModal('receiptModal');
  }
  window.showReceiptFromHistory = function (receipt) { showReceipt(receipt); };

  /* ---------------- WA reminder from customer card ---------------- */
  window.sendWaReminder = function (customer, template) {
    const msg = template
      .replace('{nama}', customer.name)
      .replace('{periode}', customer.period)
      .replace('{paket}', customer.packageCode)
      .replace('{tagihan}', fmt(customer.price))
      .replace('{tempo}', String(customer.dueDay));
    openWhatsApp(customer.phone, msg);
  };

  /* ---------------- Riwayat page ---------------- */
  function fmtPaidAt(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    const p = (x) => String(x).padStart(2, '0');
    return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function paymentCardHtml(p, settings) {
    const rJson = escJson({
      receipt_no: p.receipt_no,
      paid_at: fmtPaidAt(p.paid_at),
      isp_name: settings.isp_name,
      isp_address: settings.isp_address,
      isp_phone: settings.isp_phone,
      receipt_footer: settings.receipt_footer,
      customer_name: p.customer_name_snap,
      customer_address: p.customer_address_snap,
      customer_phone: p.customer_phone_snap,
      billing_period: p.billing_period,
      package_code: p.package_code_snap,
      speed_label: '',
      base_amount: Number(p.base_amount),
      extra_amount: Number(p.extra_amount),
      total_amount: Number(p.total_amount),
      cash_received: Number(p.cash_received),
      change_amount: Number(p.change_amount),
      payment_method: p.payment_method,
      note: p.note || '',
    });
    return '<div class="card">'
      + '<div class="card-row1">'
      +   '<div>'
      +     '<div class="card-name">' + esc(p.customer_name_snap) + '</div>'
      +     '<div class="card-sub mono">' + esc(p.receipt_no) + ' &bull; ' + esc(fmtPaidAt(p.paid_at)) + '</div>'
      +   '</div>'
      +   '<span class="badge paid">LUNAS</span>'
      + '</div>'
      + '<div class="card-finrow">'
      +   '<div class="pkg"><span class="code mono">' + esc(p.package_code_snap) + '</span> &bull; ' + esc(p.payment_method) + '</div>'
      +   '<div class="amount mono">' + fmt(Number(p.total_amount)) + '</div>'
      + '</div>'
      + '<div class="card-actions">'
      +   '<button class="btn primary" style="width:100%;" onclick=\'showReceiptFromHistory(' + rJson + ')\'>Buka Struk PNG</button>'
      + '</div>'
      + '</div>';
  }

  async function initRiwayat() {
    const settings = (await KasirDB.getSettings()) || {};
    const payments = await KasirDB.getPayments();

    const q = (($('#searchInput').value) || '').trim().toLowerCase();
    const period = $('#periodFilter').value;
    const method = $('#methodFilter').value;

    const periods = Array.from(new Set(payments.map((p) => p.billing_period))).sort().reverse();
    $('#periodFilter').innerHTML = '<option value="">Semua Periode</option>'
      + periods.map((p) => '<option value="' + esc(p) + '"' + (p === period ? ' selected' : '') + '>' + esc(p) + '</option>').join('');

    const filtered = payments.filter((p) => {
      if (q && !(p.customer_name_snap || '').toLowerCase().includes(q) && !(p.receipt_no || '').toLowerCase().includes(q)) return false;
      if (period && p.billing_period !== period) return false;
      if (method && p.payment_method !== method) return false;
      return true;
    });

    $('#countLabel').textContent = filtered.length + ' transaksi ditemukan';
    $('#totalFiltered').textContent = fmt(filtered.reduce((s, p) => s + Number(p.total_amount || 0), 0));
    $('#paymentList').innerHTML = filtered.map((p) => paymentCardHtml(p, settings)).join('');
    $('#emptyState').style.display = filtered.length ? 'none' : '';
  }

  /* ---------------- Pengaturan page ---------------- */
  function packageCardHtml(pkg) {
    const pJson = escJson({
      id: pkg.id, code: pkg.code, speedLabel: pkg.speed_label, price: Number(pkg.price), description: pkg.description,
    });
    return '<div class="card">'
      + '<div class="card-row1">'
      +   '<div>'
      +     '<div class="card-name mono">' + esc(pkg.code) + '</div>'
      +     '<div class="card-sub">' + esc(pkg.description || '') + '</div>'
      +   '</div>'
      +   '<div class="amount mono">' + fmt(Number(pkg.price)) + '</div>'
      + '</div>'
      + '<div class="card-actions">'
      +   '<button class="btn" style="flex:1;" onclick=\'openPackageModal("edit", ' + pJson + ')\'>Edit</button>'
      +   '<button class="btn danger" style="flex:1;" onclick="deletePackage(' + Number(pkg.id) + ', ' + escJson(pkg.code) + ')">Hapus</button>'
      + '</div>'
      + '</div>';
  }

  async function initPengaturan() {
    const settings = (await KasirDB.getSettings()) || {};
    const packages = await KasirDB.getPackages();

    $('#countLabel').textContent = packages.length + ' paket tersedia';
    $('#packageList').innerHTML = packages.map(packageCardHtml).join('');

    $('#pf_isp_name').value = settings.isp_name || '';
    $('#pf_isp_phone').value = settings.isp_phone || '';
    $('#pf_isp_address').value = settings.isp_address || '';
    $('#pf_receipt_footer').value = settings.receipt_footer || '';
    $('#pf_wa_template').value = settings.wa_template || '';
  }

  /* ---------------- Package modal (pengaturan) ---------------- */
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
      const data = {
        code: $('#pf_code').value,
        speedLabel: $('#pf_speed_label').value,
        price: Number($('#pf_price').value),
        description: $('#pf_description').value,
      };
      try {
        if ($('#pf_action').value === 'update') {
          await KasirDB.updatePackage(Number($('#pf_id').value), data);
        } else {
          await KasirDB.savePackage(data);
        }
        closeModal('packageModal');
        await initPengaturan();
      } catch (err) {
        alert(err.message || 'Gagal menyimpan paket.');
      }
    });
  }

  window.deletePackage = async function (id, code) {
    if (!confirm('Hapus paket "' + code + '"?')) return;
    try {
      await KasirDB.deletePackage(id);
      await initPengaturan();
    } catch (err) {
      alert(err.message || 'Gagal menghapus paket.');
    }
  };

  /* ---------------- Profile form + backup/restore (pengaturan) ---------------- */
  const profileForm = $('#profileForm');
  if (profileForm) {
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await KasirDB.saveSettings({
          isp_name: $('#pf_isp_name').value,
          isp_phone: $('#pf_isp_phone').value,
          isp_address: $('#pf_isp_address').value,
          receipt_footer: $('#pf_receipt_footer').value,
          wa_template: $('#pf_wa_template').value,
        });
        alert('Profil tersimpan.');
      } catch (err) {
        alert(err.message || 'Gagal menyimpan profil.');
      }
    });
  }

  const exportBtn = $('#exportBackupBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        const backup = await KasirDB.exportBackup();
        const text = JSON.stringify(backup, null, 2);
        const name = 'backup_kasir_wifi_' + new Date().toISOString().replace(/[-:TZ]/g, '').slice(0, 14) + '.json';
        const cap = window.Capacitor && window.Capacitor.Plugins;
        if (cap && cap.Share && cap.Filesystem) {
          await cap.Filesystem.writeFile({ path: 'backups/' + name, data: text, directory: 'CACHE', encoding: 'utf8', recursive: true });
          const uri = await cap.Filesystem.getUri({ path: 'backups/' + name, directory: 'CACHE' });
          await cap.Share.share({ title: 'Backup Wifi Billing', files: [uri.uri], dialogTitle: 'Simpan / bagikan backup' });
        } else {
          const blob = new Blob([text], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = name;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }
      } catch (err) {
        alert('Gagal export backup: ' + (err.message || err));
      }
    });
  }

  const restoreInput = $('#restoreFileInput');
  if (restoreInput) {
    restoreInput.addEventListener('change', async function () {
      const file = this.files[0];
      if (!file) return;
      if (!confirm('Restore akan MENGHAPUS seluruh data saat ini dan menggantinya dari file backup. Lanjutkan?')) {
        this.value = '';
        return;
      }
      try {
        const data = JSON.parse(await file.text());
        await KasirDB.restoreBackup(data);
        alert('Restore berhasil.');
        await initPengaturan();
      } catch (err) {
        alert(err.message || 'Gagal restore backup.');
      }
      this.value = '';
    });
  }

  /* ---------------- Boot ---------------- */
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await KasirDB.ready();
    } catch (err) {
      const banner = document.createElement('div');
      banner.style.cssText = 'padding:12px;background:#FFF1F2;color:#9F1239;font-size:13px;font-weight:600;';
      banner.textContent = 'Gagal inisialisasi database: ' + (err.message || err);
      document.body.insertBefore(banner, document.body.firstChild);
    }
    const page = document.body.dataset.page;
    try {
      if (page === 'index') await initIndex();
      else if (page === 'riwayat') await initRiwayat();
      else if (page === 'pengaturan') await initPengaturan();
    } catch (err) {
      alert('Gagal memuat data: ' + (err.message || err));
    }

    const searchInput = $('#searchInput');
    const packageFilter = $('#packageFilter');
    const statusPills = $$('.status-pill');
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

    const filterForm = $('#filterForm');
    if (filterForm) filterForm.addEventListener('submit', (e) => { e.preventDefault(); initRiwayat(); });
  });
})();
