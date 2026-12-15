<?php
/**
 * pengaturan.php — Paket & Pengaturan Usaha
 */
declare(strict_types=1);
require __DIR__ . '/config/database.php';
require __DIR__ . '/includes/helpers.php';

$pdo = get_pdo();
$settings = $pdo->query('SELECT * FROM isp_settings WHERE id = 1')->fetch();
$packages = $pdo->query('SELECT * FROM packages ORDER BY price ASC')->fetchAll();
$token = csrf_token();
?>
<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pengaturan — <?= h($settings['isp_name']) ?></title>
<link rel="stylesheet" href="assets/css/app.css">
</head>
<body>

<div class="topbar">
  <div>
    <h1>Paket &amp; Pengaturan Usaha</h1>
    <div class="sub"><?= count($packages) ?> paket tersedia</div>
  </div>
  <button class="btn-add" onclick="openPackageModal('create')">+ Paket</button>
</div>

<div class="page">

  <h2 style="font-size:14px;margin:4px 0 10px;">Daftar Paket WiFi</h2>
  <?php foreach ($packages as $pkg):
    $pJson = htmlspecialchars(json_encode([
        'id' => (int) $pkg['id'],
        'code' => $pkg['code'],
        'speedLabel' => $pkg['speed_label'],
        'price' => (int) $pkg['price'],
        'description' => $pkg['description'],
    ], JSON_UNESCAPED_UNICODE), ENT_QUOTES, 'UTF-8');
  ?>
  <div class="card">
    <div class="card-row1">
      <div>
        <div class="card-name mono"><?= h($pkg['code']) ?></div>
        <div class="card-sub"><?= h($pkg['description'] ?? '') ?></div>
      </div>
      <div class="amount mono"><?= h(format_rupiah((int) $pkg['price'])) ?></div>
    </div>
    <div class="card-actions">
      <button class="btn" style="flex:1;" onclick='openPackageModal("edit", <?= $pJson ?>)'>Edit</button>
      <button class="btn danger" style="flex:1;" onclick="deletePackage(<?= (int) $pkg['id'] ?>, '<?= h(addslashes($pkg['code'])) ?>')">Hapus</button>
    </div>
  </div>
  <?php endforeach; ?>

  <h2 style="font-size:14px;margin:20px 0 10px;">Profil Usaha &amp; Struk</h2>
  <div class="card">
    <form id="profileForm">
      <input type="hidden" name="action" value="save_profile">
      <input type="hidden" name="csrf_token" value="<?= h($token) ?>">
      <div class="field">
        <label>Nama ISP</label>
        <input name="isp_name" type="text" value="<?= h($settings['isp_name']) ?>" required>
      </div>
      <div class="field">
        <label>No. WA Admin</label>
        <input name="isp_phone" type="text" value="<?= h($settings['isp_phone']) ?>" required>
      </div>
      <div class="field">
        <label>Alamat Basecamp</label>
        <input name="isp_address" type="text" value="<?= h($settings['isp_address']) ?>" required>
      </div>
      <div class="field">
        <label>Catatan Kaki Struk</label>
        <textarea name="receipt_footer"><?= h($settings['receipt_footer']) ?></textarea>
      </div>
      <div class="field">
        <label>Template Pesan Pengingat WA</label>
        <textarea name="wa_template" rows="6"><?= h($settings['wa_template']) ?></textarea>
        <div class="card-sub">Variabel: {nama} {periode} {paket} {tagihan} {tempo}</div>
      </div>
      <button type="submit" class="btn primary" style="width:100%;">Simpan Profil</button>
    </form>
  </div>

  <h2 style="font-size:14px;margin:20px 0 10px;">Utilitas Database</h2>
  <div class="card">
    <form action="api/settings_save.php" method="post" style="margin-bottom:10px;">
      <input type="hidden" name="action" value="export_backup">
      <button type="submit" class="btn primary" style="width:100%;">Export Backup JSON</button>
    </form>
    <label class="btn" style="width:100%;display:flex;">
      Restore Backup JSON
      <input id="restoreFileInput" type="file" accept="application/json" style="display:none;">
    </label>
    <div class="card-sub" style="margin-top:8px;">Restore akan menimpa seluruh data saat ini. Pastikan file backup valid.</div>
  </div>

</div>

<nav class="bottom-nav">
  <a href="index.php"><span class="ic">&#128179;</span>Kasir</a>
  <a href="riwayat.php"><span class="ic">&#128220;</span>Riwayat</a>
  <a href="pengaturan.php" class="active"><span class="ic">&#9881;</span>Paket &amp; Usaha</a>
</nav>

<!-- Package Add/Edit Modal -->
<div class="modal-overlay" id="packageModal">
  <div class="modal-sheet">
    <h2 class="modal-title" id="packageModalTitle">Tambah Paket</h2>
    <form id="packageForm">
      <input type="hidden" id="pf_action" name="action" value="create">
      <input type="hidden" id="pf_id" name="id" value="">
      <input type="hidden" name="csrf_token" value="<?= h($token) ?>">
      <div class="field">
        <label>Kode Paket</label>
        <input id="pf_code" name="code" type="text" placeholder="cth: 110 - 50 Mbps" required>
      </div>
      <div class="field">
        <label>Label Kecepatan</label>
        <input id="pf_speed_label" name="speed_label" type="text" placeholder="cth: 50 Mbps" required>
      </div>
      <div class="field">
        <label>Tarif Bulanan (IDR)</label>
        <input id="pf_price" name="price" type="number" min="1" required>
      </div>
      <div class="field">
        <label>Keterangan (Opsional)</label>
        <input id="pf_description" name="description" type="text">
      </div>
      <button type="submit" class="btn primary" style="width:100%;">Simpan Paket</button>
    </form>
  </div>
</div>

<script>window.CSRF_TOKEN = <?= json_encode($token) ?>;</script>
<script src="assets/js/app.js"></script>
</body>
</html>
