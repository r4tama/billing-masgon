<?php
/**
 * api/package_save.php
 * POST endpoint: add / edit / delete a WiFi package.
 * action: create | update | delete
 */
declare(strict_types=1);
require __DIR__ . '/../config/database.php';
require __DIR__ . '/../includes/helpers.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$token = (string) ($_POST['csrf_token'] ?? '');
if (!csrf_check($token)) {
    json_response(['ok' => false, 'error' => 'Sesi tidak valid, muat ulang halaman.'], 419);
}

$pdo = get_pdo();
$action = (string) ($_POST['action'] ?? '');

try {
    if ($action === 'create' || $action === 'update') {
        $code = trim((string) ($_POST['code'] ?? ''));
        $speedLabel = trim((string) ($_POST['speed_label'] ?? ''));
        $price = (int) ($_POST['price'] ?? 0);
        $description = trim((string) ($_POST['description'] ?? ''));

        if ($code === '' || $speedLabel === '' || $price <= 0) {
            json_response(['ok' => false, 'error' => 'Kode, Kecepatan, dan Harga wajib diisi.'], 422);
        }

        if ($action === 'create') {
            $stmt = $pdo->prepare(
                'INSERT INTO packages (code, speed_label, price, description) VALUES (?, ?, ?, ?)'
            );
            $stmt->execute([$code, $speedLabel, $price, $description ?: null]);
            json_response(['ok' => true, 'id' => (int) $pdo->lastInsertId()]);
        }

        $id = (int) ($_POST['id'] ?? 0);
        if ($id <= 0) {
            json_response(['ok' => false, 'error' => 'ID paket tidak valid.'], 422);
        }
        $stmt = $pdo->prepare(
            'UPDATE packages SET code = ?, speed_label = ?, price = ?, description = ? WHERE id = ?'
        );
        $stmt->execute([$code, $speedLabel, $price, $description ?: null, $id]);
        json_response(['ok' => true]);
    }

    if ($action === 'delete') {
        $id = (int) ($_POST['id'] ?? 0);
        if ($id <= 0) {
            json_response(['ok' => false, 'error' => 'ID paket tidak valid.'], 422);
        }
        $stmt = $pdo->prepare('SELECT COUNT(*) AS c FROM customers WHERE package_id = ? AND is_active = 1');
        $stmt->execute([$id]);
        if ((int) $stmt->fetch()['c'] > 0) {
            json_response(['ok' => false, 'error' => 'Paket masih dipakai pelanggan aktif. Pindahkan pelanggan dahulu.'], 409);
        }
        $pdo->prepare('DELETE FROM packages WHERE id = ?')->execute([$id]);
        json_response(['ok' => true]);
    }

    json_response(['ok' => false, 'error' => 'Aksi tidak dikenal.'], 400);
} catch (PDOException $e) {
    json_response(['ok' => false, 'error' => 'Gagal menyimpan data: ' . $e->getMessage()], 500);
}
