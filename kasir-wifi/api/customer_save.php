<?php
/**
 * api/customer_save.php
 * POST endpoint: add / edit / delete a customer.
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
        $name = trim((string) ($_POST['name'] ?? ''));
        $phone = trim((string) ($_POST['phone'] ?? ''));
        $address = trim((string) ($_POST['address'] ?? ''));
        $packageId = (int) ($_POST['package_id'] ?? 0);
        $dueDay = max(1, min(31, (int) ($_POST['due_day'] ?? 10)));
        $status = ($_POST['payment_status'] ?? 'Belum Bayar') === 'Lunas' ? 'Lunas' : 'Belum Bayar';
        $isActive = !empty($_POST['is_active']) ? 1 : 0;

        if ($name === '' || $phone === '' || $address === '' || $packageId <= 0) {
            json_response(['ok' => false, 'error' => 'Nama, No. WA, Alamat, dan Paket wajib diisi.'], 422);
        }

        if ($action === 'create') {
            $ym = current_ym();
            $stmt = $pdo->prepare(
                'INSERT INTO customers (name, phone, address, package_id, due_day, payment_status, last_paid_period, billing_start_period, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)'
            );
            $lastPaid = $status === 'Lunas' ? $ym : null;
            $stmt->execute([$name, $phone, $address, $packageId, $dueDay, $status, $ym, $isActive]);
            if ($status === 'Lunas') {
                $pdo->prepare('UPDATE customers SET last_paid_period = ? WHERE id = ?')
                    ->execute([$ym, (int) $pdo->lastInsertId()]);
            }
            json_response(['ok' => true, 'id' => (int) $pdo->lastInsertId()]);
        }

        // update
        $id = (int) ($_POST['id'] ?? 0);
        if ($id <= 0) {
            json_response(['ok' => false, 'error' => 'ID pelanggan tidak valid.'], 422);
        }
        $stmt = $pdo->prepare(
            'UPDATE customers SET name = ?, phone = ?, address = ?, package_id = ?, due_day = ?, payment_status = ?, is_active = ? WHERE id = ?'
        );
        $stmt->execute([$name, $phone, $address, $packageId, $dueDay, $status, $isActive, $id]);
        json_response(['ok' => true]);
    }

    if ($action === 'delete') {
        $id = (int) ($_POST['id'] ?? 0);
        if ($id <= 0) {
            json_response(['ok' => false, 'error' => 'ID pelanggan tidak valid.'], 422);
        }
        $pdo->prepare('DELETE FROM customers WHERE id = ?')->execute([$id]);
        json_response(['ok' => true]);
    }

    json_response(['ok' => false, 'error' => 'Aksi tidak dikenal.'], 400);
} catch (PDOException $e) {
    json_response(['ok' => false, 'error' => 'Gagal menyimpan data: ' . $e->getMessage()], 500);
}
