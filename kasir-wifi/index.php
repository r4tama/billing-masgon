<?php
/**
 * index.php — Halaman Utama: Kasir Tagihan
 */
declare(strict_types=1);
require __DIR__ . '/config/database.php';
require __DIR__ . '/includes/helpers.php';
require __DIR__ . '/includes/billing_engine.php';

$pdo = get_pdo();
run_billing_cycle($pdo);

$today = new DateTimeImmutable('today');
$ym = current_ym();

$packages = $pdo->query('SELECT * FROM packages ORDER BY price ASC')->fetchAll();

$customers = $pdo->query(
    "SELECT c.*, p.code AS package_code, p.speed_label, p.price
     FROM customers c JOIN packages p ON p.id = c.package_id
     WHERE c.is_active = 1
     ORDER BY c.payment_status ASC, c.name ASC"
)->fetchAll();

$collectedTotal = 0;
$collectedCount = 0;
$unpaidTotal = 0;
$unpaidCount = 0;

foreach ($customers as &$c) {
    $c['overdue_months'] = compute_overdue_months($c, $today);
    if ($c['payment_status'] === 'Lunas' && $c['last_paid_period'] === $ym) {
        $collectedTotal += (int) $c['price'];
        $collectedCount++;
    }
    if ($c['payment_status'] === 'Belum Bayar') {
        $unpaidTotal += (int) $c['price'] * max(1, $c['overdue_months']);
        $unpaidCount++;
    }
}
unset($c);

$settings = $pdo->query('SELECT * FROM isp_settings WHERE id = 1')->fetch();
$token = csrf_token();
?>
<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Kasir — <?= h($settings['isp_name']) ?></title>
<link rel="stylesheet" href="assets/css/app.css">
</head>
<body>

<div class="topbar">
  <div>
    <h1><?= h($settings['isp_name']) ?></h1>
    <div class="sub">Bulan berjalan: <?= h($today->format('F Y')) ?></div>
  </div>
  <button class="btn-add" onclick="openCustomerModal('create')">+ Pelanggan</button>
</div>

<div class="page">

  <div class="summary-grid">
    <div class="summary-card paid">
      <div class="label">Terkumpul Bulan Ini</div>
      <div class="value mono"><?= h(format_rupiah($collectedTotal)) ?></div>
      <div class="count"><?= $collectedCount ?> pelanggan lunas</div>
    </div>
    <div class="summary-card unpaid">
      <div class="label">Belum Terbayar</div>
      <div class="value mono"><?= h(format_rupiah($unpaidTotal)) ?></div>
      <div class="count"><?= $unpaidCount ?> pelanggan belum bayar</div>
    </div>
  </div>

  <?php if (count($customers) > 0): ?>
  <input id="searchInput" class="search-input" type="text" placeholder="Cari nama, alamat, atau No. WA...">

  <div class="filter-row">
    <select id="packageFilter">
      <option value="">Semua Paket</option>
      <?php foreach ($packages as $pkg): ?>
        <option value="<?= (int) $pkg['id'] ?>"><?= h($pkg['code']) ?></option>
      <?php endforeach; ?>
    </select>
    <button class="pill active status-pill" data-status="semua">Semua</button>
    <button class="pill status-pill" data-status="belum">Belum Bayar</button>
    <button class="pill status-pill" data-status="tunggak">Tunggak 2+ Bln</button>
    <button class="pill status-pill" data-status="lunas">Lunas</button>
  </div>
  <?php endif; ?>

  <?php if (count($customers) === 0): ?>
    <div class="empty-state">
      <div class="icon">&#128246;</div>
      <p>Belum ada pelanggan terdaftar.</p>
      <button class="btn-add" onclick="openCustomerModal('create')">+ Tambah Pelanggan Pertama</button>
    </div>
  <?php else: ?>
    <?php foreach ($customers as $c):
      $isPaid = $c['payment_status'] === 'Lunas';
      $overdue = (int) $c['overdue_months'];
      $cJson = htmlspecialchars(json_encode([
          'id' => (int) $c['id'],
          'name' => $c['name'],
          'address' => $c['address'],
          'phone' => $c['phone'],
          'packageId' => (int) $c['package_id'],
          'packageCode' => $c['package_code'],
          'price' => (int) $c['price'],
          'dueDay' => (int) $c['due_day'],
          'status' => $c['payment_status'],
          'isActive' => (bool) $c['is_active'],
          'period' => resolve_active_billing_ym((int) $c['due_day'], $today),
      ], JSON_UNESCAPED_UNICODE), ENT_QUOTES, 'UTF-8');
    ?>
    <div class="card customer-card"
         data-name="<?= h($c['name']) ?>"
         data-address="<?= h($c['address']) ?>"
         data-phone="<?= h($c['phone']) ?>"
         data-package-id="<?= (int) $c['package_id'] ?>"
         data-status="<?= h($c['payment_status']) ?>"
         data-overdue="<?= $overdue ?>">
      <div class="card-row1">
        <div>
          <div class="card-name"><?= h($c['name']) ?></div>
          <div class="card-sub"><?= h($c['address']) ?></div>
        </div>
        <?php if ($isPaid): ?>
          <span class="badge paid">LUNAS</span>
        <?php elseif ($overdue >= 2): ?>
          <span class="badge overdue">BELUM BAYAR &bull; <?= $overdue ?> BULAN</span>
        <?php else: ?>
          <span class="badge unpaid">BELUM BAYAR</span>
        <?php endif; ?>
      </div>

      <div class="card-finrow">
        <div class="pkg"><span class="code mono"><?= h($c['package_code']) ?></span> &bull; Tgl <?= (int) $c['due_day'] ?></div>
        <div class="amount mono"><?= h(format_rupiah((int) $c['price'])) ?></div>
      </div>

      <?php if (!$isPaid && $overdue >= 2): ?>
        <div class="overdue-note">Estimasi tunggakan: <span class="mono"><?= h(format_rupiah((int) $c['price'] * $overdue)) ?></span> (<?= $overdue ?> bulan)</div>
      <?php endif; ?>

      <div class="card-actions">
        <?php if ($isPaid): ?>
          <button class="btn primary" onclick="alert('Buka Riwayat untuk melihat struk pelanggan ini.')">Lihat Struk di Riwayat</button>
        <?php else: ?>
          <button class="btn primary" onclick='openPayModal(<?= $cJson ?>)'>Bayar Tagihan</button>
          <button class="btn icon" title="Ingatkan via WA" onclick='sendWaReminder(<?= $cJson ?>, <?= json_encode($settings["wa_template"], JSON_UNESCAPED_UNICODE) ?>)'>&#128172;</button>
        <?php endif; ?>
        <button class="btn icon" title="Edit" onclick='openCustomerModal("edit", <?= $cJson ?>)'>&#9998;</button>
        <button class="btn icon danger" title="Hapus" onclick="deleteCustomer(<?= (int) $c['id'] ?>, '<?= h(addslashes($c['name'])) ?>')">&#128465;</button>
      </div>
    </div>
    <?php endforeach; ?>
  <?php endif; ?>

</div>

<nav class="bottom-nav">
  <a href="index.php" class="active"><span class="ic">&#128179;</span>Kasir</a>
  <a href="riwayat.php"><span class="ic">&#128220;</span>Riwayat</a>
  <a href="pengaturan.php"><span class="ic">&#9881;</span>Paket &amp; Usaha</a>
</nav>

<!-- Customer Add/Edit Modal -->
<div class="modal-overlay" id="customerModal">
  <div class="modal-sheet">
    <h2 class="modal-title" id="customerModalTitle">Tambah Pelanggan</h2>
    <form id="customerForm">
      <input type="hidden" id="cf_action" name="action" value="create">
      <input type="hidden" id="cf_id" name="id" value="">
      <input type="hidden" name="csrf_token" value="<?= h($token) ?>">
      <div class="field">
        <label>Nama Lengkap Pelanggan</label>
        <input id="cf_name" name="name" type="text" required>
      </div>
      <div class="field">
        <label>Nomor WhatsApp</label>
        <input id="cf_phone" name="phone" type="text" inputmode="numeric" required>
      </div>
      <div class="field">
        <label>Alamat / Blok / Patokan Rumah</label>
        <input id="cf_address" name="address" type="text" required>
      </div>
      <div class="field">
        <label>Paket WiFi</label>
        <select id="cf_package_id" name="package_id" required>
          <option value="">Pilih Paket</option>
          <?php foreach ($packages as $pkg): ?>
            <option value="<?= (int) $pkg['id'] ?>"><?= h($pkg['code']) ?> — <?= h(format_rupiah((int) $pkg['price'])) ?></option>
          <?php endforeach; ?>
        </select>
      </div>
      <div class="field">
        <label>Tanggal Jatuh Tempo (1–31)</label>
        <input id="cf_due_day" name="due_day" type="number" min="1" max="31" value="10" required>
      </div>
      <div class="field">
        <label>Status Bulan Ini</label>
        <select id="cf_payment_status" name="payment_status">
          <option value="Belum Bayar">Belum Bayar</option>
          <option value="Lunas">Lunas</option>
        </select>
      </div>
      <div class="field">
        <label><input id="cf_is_active" type="checkbox" checked style="width:auto;display:inline-block;margin-right:6px;"> Pelanggan Aktif</label>
      </div>
      <button type="submit" class="btn primary" style="width:100%;">Simpan Pelanggan</button>
    </form>
  </div>
</div>

<!-- Payment Confirmation Modal -->
<div class="modal-overlay" id="payModal">
  <div class="modal-sheet">
    <h2 class="modal-title">Konfirmasi Pembayaran</h2>
    <div class="field">
      <div class="card-name" id="payCustomerName"></div>
      <div class="card-sub" id="payCustomerAddr"></div>
      <div class="card-sub mono" id="payPackageInfo"></div>
    </div>
    <form id="payForm">
      <input type="hidden" id="pay_customer_id" name="customer_id" value="">
      <input type="hidden" name="csrf_token" value="<?= h($token) ?>">
      <div class="field">
        <label>Metode Pembayaran</label>
        <select id="pay_payment_method" name="payment_method">
          <option value="Tunai">Tunai</option>
          <option value="Transfer Bank">Transfer Bank</option>
          <option value="QRIS">QRIS</option>
          <option value="E-Wallet">E-Wallet</option>
        </select>
      </div>
      <div class="field">
        <label>Biaya Tambahan (Opsional)</label>
        <input id="pay_extra_amount" name="extra_amount" type="number" min="0" value="0">
      </div>
      <div class="totalbox">
        <span class="lbl">Total Tagihan</span>
        <span class="val mono" id="payTotalDisplay">Rp0</span>
      </div>
      <div id="payCashPanel" class="field">
        <label>Uang Diterima</label>
        <input id="pay_cash_received" name="cash_received" type="number" min="0" value="0">
        <div class="quickcash">
          <button type="button" data-cash="exact">Uang Pas</button>
          <button type="button" data-cash="150000">150rb</button>
          <button type="button" data-cash="200000">200rb</button>
        </div>
        <div class="changebox mono" id="payChangeDisplay">Kembalian: Rp0</div>
      </div>
      <div class="field">
        <label>Catatan Kasir (Opsional)</label>
        <input name="note" type="text">
      </div>
      <button type="submit" class="btn primary" style="width:100%;">Konfirmasi Lunas &amp; Buat Struk</button>
    </form>
  </div>
</div>

<!-- Receipt Modal -->
<div class="modal-overlay" id="receiptModal">
  <div class="modal-sheet">
    <h2 class="modal-title">Struk Pembayaran</h2>
    <div class="receipt-wrap" id="printArea">
      <canvas id="receiptCanvas" class="receipt" width="320" height="400"></canvas>
    </div>
    <div class="receipt-actions">
      <button class="btn primary" id="downloadReceiptBtn" style="width:100%;">Download Gambar Struk (.PNG)</button>
      <button class="btn" id="waReceiptBtn" style="width:100%;">Kirim Teks ke WhatsApp</button>
      <button class="btn" id="printReceiptBtn" style="width:100%;">Print / Simpan PDF</button>
      <button class="btn" style="width:100%;" onclick="closeModal('receiptModal'); location.reload();">Selesai</button>
    </div>
  </div>
</div>

<script>window.CSRF_TOKEN = <?= json_encode($token) ?>;</script>
<script src="assets/js/app.js"></script>
</body>
</html>
