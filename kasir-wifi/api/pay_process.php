<?php
/**
 * api/pay_process.php
 * POST endpoint: confirm payment lunas, snapshot into payments,
 * update customer status, return receipt data as JSON for the
 * client-side canvas renderer.
 */
declare(strict_types=1);
require __DIR__ . '/../config/database.php';
require __DIR__ . '/../includes/helpers.php';
require __DIR__ . '/../includes/billing_engine.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$token = (string) ($_POST['csrf_token'] ?? '');
if (!csrf_check($token)) {
    json_response(['ok' => false, 'error' => 'Sesi tidak valid, muat ulang halaman.'], 419);
}

$pdo = get_pdo();

$customerId = (int) ($_POST['customer_id'] ?? 0);
$method = (string) ($_POST['payment_method'] ?? 'Tunai');
$allowedMethods = ['Tunai', 'Transfer Bank', 'QRIS', 'E-Wallet'];
if (!in_array($method, $allowedMethods, true)) {
    $method = 'Tunai';
}
$extraAmount = max(0, (int) ($_POST['extra_amount'] ?? 0));
$cashReceived = max(0, (int) ($_POST['cash_received'] ?? 0));
$note = trim((string) ($_POST['note'] ?? ''));

if ($customerId <= 0) {
    json_response(['ok' => false, 'error' => 'Pelanggan tidak valid.'], 422);
}

try {
    $stmt = $pdo->prepare(
        'SELECT c.*, p.code AS package_code, p.speed_label, p.price
         FROM customers c JOIN packages p ON p.id = c.package_id
         WHERE c.id = ? LIMIT 1'
    );
    $stmt->execute([$customerId]);
    $customer = $stmt->fetch();
    if (!$customer) {
        json_response(['ok' => false, 'error' => 'Pelanggan tidak ditemukan.'], 404);
    }

    $billingPeriod = resolve_active_billing_ym((int) $customer['due_day']);
    $baseAmount = (int) $customer['price'];
    $totalAmount = $baseAmount + $extraAmount;
    $changeAmount = $method === 'Tunai' ? max(0, $cashReceived - $totalAmount) : 0;
    $receiptNo = generate_receipt_no($pdo, $billingPeriod);

    $pdo->beginTransaction();

    $insert = $pdo->prepare(
        'INSERT INTO payments
            (receipt_no, customer_id, customer_name_snap, customer_phone_snap, customer_address_snap,
             package_code_snap, billing_period, base_amount, extra_amount, total_amount,
             cash_received, change_amount, payment_method, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insert->execute([
        $receiptNo, $customerId, $customer['name'], $customer['phone'], $customer['address'],
        $customer['package_code'], $billingPeriod, $baseAmount, $extraAmount, $totalAmount,
        $cashReceived, $changeAmount, $method, $note ?: null,
    ]);

    $pdo->prepare(
        "UPDATE customers SET payment_status = 'Lunas', last_paid_period = ? WHERE id = ?"
    )->execute([$billingPeriod, $customerId]);

    $pdo->commit();

    $settings = $pdo->query('SELECT * FROM isp_settings WHERE id = 1')->fetch();

    json_response([
        'ok' => true,
        'receipt' => [
            'receipt_no' => $receiptNo,
            'paid_at' => date('d-m-Y H:i'),
            'isp_name' => $settings['isp_name'],
            'isp_address' => $settings['isp_address'],
            'isp_phone' => $settings['isp_phone'],
            'receipt_footer' => $settings['receipt_footer'],
            'customer_name' => $customer['name'],
            'customer_address' => $customer['address'],
            'customer_phone' => $customer['phone'],
            'billing_period' => $billingPeriod,
            'package_code' => $customer['package_code'],
            'speed_label' => $customer['speed_label'],
            'base_amount' => $baseAmount,
            'extra_amount' => $extraAmount,
            'total_amount' => $totalAmount,
            'cash_received' => $cashReceived,
            'change_amount' => $changeAmount,
            'payment_method' => $method,
            'note' => $note,
        ],
    ]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_response(['ok' => false, 'error' => 'Gagal memproses pembayaran: ' . $e->getMessage()], 500);
}
