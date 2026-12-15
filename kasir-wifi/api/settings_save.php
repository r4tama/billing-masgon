<?php
/**
 * api/settings_save.php
 * POST endpoint: save ISP profile / receipt footer / WA template,
 * or export/restore a full JSON backup.
 * action: save_profile | export_backup | restore_backup
 */
declare(strict_types=1);
require __DIR__ . '/../config/database.php';
require __DIR__ . '/../includes/helpers.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$pdo = get_pdo();
$action = (string) ($_POST['action'] ?? '');

if ($action === 'export_backup') {
    // Read-only, no CSRF needed for a GET-like export triggered by POST from our own form.
    $backup = [
        'exported_at' => date(DATE_ATOM),
        'isp_settings' => $pdo->query('SELECT * FROM isp_settings')->fetchAll(),
        'packages' => $pdo->query('SELECT * FROM packages')->fetchAll(),
        'customers' => $pdo->query('SELECT * FROM customers')->fetchAll(),
        'payments' => $pdo->query('SELECT * FROM payments')->fetchAll(),
    ];
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="backup_kasir_wifi_' . date('Ymd_His') . '.json"');
    echo json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$token = (string) ($_POST['csrf_token'] ?? '');
if (!csrf_check($token)) {
    json_response(['ok' => false, 'error' => 'Sesi tidak valid, muat ulang halaman.'], 419);
}

try {
    if ($action === 'save_profile') {
        $ispName = trim((string) ($_POST['isp_name'] ?? ''));
        $ispPhone = trim((string) ($_POST['isp_phone'] ?? ''));
        $ispAddress = trim((string) ($_POST['isp_address'] ?? ''));
        $footer = trim((string) ($_POST['receipt_footer'] ?? ''));
        $waTemplate = (string) ($_POST['wa_template'] ?? '');

        if ($ispName === '' || $ispPhone === '' || $ispAddress === '') {
            json_response(['ok' => false, 'error' => 'Nama ISP, No. WA, dan Alamat wajib diisi.'], 422);
        }

        $stmt = $pdo->prepare(
            'UPDATE isp_settings SET isp_name = ?, isp_phone = ?, isp_address = ?, receipt_footer = ?, wa_template = ? WHERE id = 1'
        );
        $stmt->execute([$ispName, $ispPhone, $ispAddress, $footer, $waTemplate]);
        json_response(['ok' => true]);
    }

    if ($action === 'restore_backup') {
        $raw = (string) ($_POST['backup_json'] ?? '');
        $data = json_decode($raw, true);
        if (!is_array($data) || !isset($data['packages'], $data['customers'])) {
            json_response(['ok' => false, 'error' => 'File backup tidak valid.'], 422);
        }

        $pdo->beginTransaction();
        try {
            $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
            $pdo->exec('TRUNCATE TABLE payments');
            $pdo->exec('TRUNCATE TABLE customers');
            $pdo->exec('TRUNCATE TABLE packages');
            $pdo->exec('TRUNCATE TABLE isp_settings');

            foreach ($data['isp_settings'] ?? [] as $row) {
                $pdo->prepare(
                    'INSERT INTO isp_settings (id, isp_name, isp_phone, isp_address, receipt_footer, wa_template) VALUES (?, ?, ?, ?, ?, ?)'
                )->execute([1, $row['isp_name'], $row['isp_phone'], $row['isp_address'], $row['receipt_footer'], $row['wa_template']]);
            }
            foreach ($data['packages'] as $row) {
                $pdo->prepare(
                    'INSERT INTO packages (id, code, speed_label, price, description) VALUES (?, ?, ?, ?, ?)'
                )->execute([$row['id'], $row['code'], $row['speed_label'], $row['price'], $row['description']]);
            }
            foreach ($data['customers'] as $row) {
                $pdo->prepare(
                    'INSERT INTO customers (id, name, phone, address, package_id, due_day, payment_status, last_paid_period, billing_start_period, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $row['id'], $row['name'], $row['phone'], $row['address'], $row['package_id'],
                    $row['due_day'], $row['payment_status'], $row['last_paid_period'],
                    $row['billing_start_period'], $row['is_active'],
                ]);
            }
            foreach ($data['payments'] ?? [] as $row) {
                $pdo->prepare(
                    'INSERT INTO payments (id, receipt_no, customer_id, customer_name_snap, customer_phone_snap, customer_address_snap, package_code_snap, billing_period, base_amount, extra_amount, total_amount, cash_received, change_amount, payment_method, note, paid_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $row['id'], $row['receipt_no'], $row['customer_id'], $row['customer_name_snap'],
                    $row['customer_phone_snap'], $row['customer_address_snap'], $row['package_code_snap'],
                    $row['billing_period'], $row['base_amount'], $row['extra_amount'], $row['total_amount'],
                    $row['cash_received'], $row['change_amount'], $row['payment_method'], $row['note'], $row['paid_at'],
                ]);
            }

            $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
            $pdo->commit();
            json_response(['ok' => true]);
        } catch (Throwable $e) {
            $pdo->rollBack();
            json_response(['ok' => false, 'error' => 'Gagal restore: ' . $e->getMessage()], 500);
        }
    }

    json_response(['ok' => false, 'error' => 'Aksi tidak dikenal.'], 400);
} catch (PDOException $e) {
    json_response(['ok' => false, 'error' => 'Gagal menyimpan data: ' . $e->getMessage()], 500);
}
