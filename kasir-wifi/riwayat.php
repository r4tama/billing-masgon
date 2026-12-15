<?php
/**
 * riwayat.php — Riwayat Pembayaran & Cetak Ulang Struk PNG
 */
declare(strict_types=1);
require __DIR__ . '/config/database.php';
require __DIR__ . '/includes/helpers.php';

$pdo = get_pdo();
$settings = $pdo->query('SELECT * FROM isp_settings WHERE id = 1')->fetch();
$token = csrf_token();

$searchQ = trim((string) ($_GET['q'] ?? ''));
$periodQ = trim((string) ($_GET['period'] ?? ''));
$methodQ = trim((string) ($_GET['method'] ?? ''));

$sql = 'SELECT * FROM payments WHERE 1=1';
$params = [];
if ($searchQ !== '') {
    $sql .= ' AND (customer_name_snap LIKE ? OR receipt_no LIKE ?)';
    $params[] = "%$searchQ%";
    $params[] = "%$searchQ%";
}
if ($periodQ !== '') {
    $sql .= ' AND billing_period = ?';
    $params[] = $periodQ;
}
if ($methodQ !== '') {
    $sql .= ' AND payment_method = ?';
    $params[] = $methodQ;
}
$sql .= ' ORDER BY paid_at DESC';

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$payments = $stmt->fetchAll();

$totalFiltered = array_sum(array_column($payments, 'total_amount'));

$periods = $pdo->query('SELECT DISTINCT billing_period FROM payments ORDER BY billing_period DESC')->fetchAll(PDO::FETCH_COLUMN);
?>
<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Riwayat — <?= h($settings['isp_name']) ?></title>
<link rel="stylesheet" href="assets/css/app.css">
</head>
<body>

<div class="topbar">
  <div>
    <h1>Riwayat Pembayaran</h1>
    <div class="sub"><?= count($payments) ?> transaksi ditemukan</div>
  </div>
</div>

<div class="page">

  <form method="get" class="field" style="margin-bottom:10px;">
    <input class="search-input" type="text" name="q" value="<?= h($searchQ) ?>" placeholder="Cari nama atau No. Nota...">
    <div class="filter-row" style="margin-bottom:0;">
      <select name="period" onchange="this.form.submit()">
        <option value="">Semua Periode</option>
        <?php foreach ($periods as $p): ?>
          <option value="<?= h($p) ?>" <?= $p === $periodQ ? 'selected' : '' ?>><?= h($p) ?></option>
        <?php endforeach; ?>
      </select>
      <select name="method" onchange="this.form.submit()">
        <option value="">Semua Metode</option>
        <?php foreach (['Tunai', 'Transfer Bank', 'QRIS', 'E-Wallet'] as $m): ?>
          <option value="<?= h($m) ?>" <?= $m === $methodQ ? 'selected' : '' ?>><?= h($m) ?></option>
        <?php endforeach; ?>
      </select>
      <button type="submit" class="pill">Cari</button>
    </div>
  </form>

  <div class="summary-card paid" style="margin-bottom:14px;">
    <div class="label">Total Pemasukan (Hasil Filter)</div>
    <div class="value mono"><?= h(format_rupiah((int) $totalFiltered)) ?></div>
  </div>

  <?php if (count($payments) === 0): ?>
    <div class="empty-state">
      <div class="icon">&#128220;</div>
      <p>Belum ada riwayat transaksi untuk filter ini.</p>
    </div>
  <?php else: ?>
    <?php foreach ($payments as $p):
      $rJson = htmlspecialchars(json_encode([
          'receipt_no' => $p['receipt_no'],
          'paid_at' => (new DateTimeImmutable($p['paid_at']))->format('d-m-Y H:i'),
          'isp_name' => $settings['isp_name'],
          'isp_address' => $settings['isp_address'],
          'isp_phone' => $settings['isp_phone'],
          'receipt_footer' => $settings['receipt_footer'],
          'customer_name' => $p['customer_name_snap'],
          'customer_address' => $p['customer_address_snap'],
          'customer_phone' => $p['customer_phone_snap'],
          'billing_period' => $p['billing_period'],
          'package_code' => $p['package_code_snap'],
          'speed_label' => '',
          'base_amount' => (int) $p['base_amount'],
          'extra_amount' => (int) $p['extra_amount'],
          'total_amount' => (int) $p['total_amount'],
          'cash_received' => (int) $p['cash_received'],
          'change_amount' => (int) $p['change_amount'],
          'payment_method' => $p['payment_method'],
          'note' => $p['note'],
      ], JSON_UNESCAPED_UNICODE), ENT_QUOTES, 'UTF-8');
    ?>
    <div class="card">
      <div class="card-row1">
        <div>
          <div class="card-name"><?= h($p['customer_name_snap']) ?></div>
          <div class="card-sub mono"><?= h($p['receipt_no']) ?> &bull; <?= h((new DateTimeImmutable($p['paid_at']))->format('d M Y, H:i')) ?></div>
        </div>
        <span class="badge paid">LUNAS</span>
      </div>
      <div class="card-finrow">
        <div class="pkg"><span class="code mono"><?= h($p['package_code_snap']) ?></span> &bull; <?= h($p['payment_method']) ?></div>
        <div class="amount mono"><?= h(format_rupiah((int) $p['total_amount'])) ?></div>
      </div>
      <div class="card-actions">
        <button class="btn primary" style="width:100%;" onclick='showReceiptFromHistory(<?= $rJson ?>)'>Buka Struk PNG</button>
      </div>
    </div>
    <?php endforeach; ?>
  <?php endif; ?>

</div>

<nav class="bottom-nav">
  <a href="index.php"><span class="ic">&#128179;</span>Kasir</a>
  <a href="riwayat.php" class="active"><span class="ic">&#128220;</span>Riwayat</a>
  <a href="pengaturan.php"><span class="ic">&#9881;</span>Paket &amp; Usaha</a>
</nav>

<!-- Receipt Modal (reused) -->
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
      <button class="btn" style="width:100%;" onclick="closeModal('receiptModal')">Tutup</button>
    </div>
  </div>
</div>

<script>window.CSRF_TOKEN = <?= json_encode($token) ?>;</script>
<script src="assets/js/app.js"></script>
</body>
</html>
