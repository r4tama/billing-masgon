<?php
/**
 * includes/helpers.php
 * Formatting, sanitization, and CSRF helpers.
 */
declare(strict_types=1);

function format_rupiah(int $amount): string
{
    return 'Rp' . number_format($amount, 0, ',', '.');
}

function format_wa_number(string $phone): string
{
    $digits = preg_replace('/\D/', '', $phone) ?? '';
    if (str_starts_with($digits, '0')) {
        $digits = '62' . substr($digits, 1);
    } elseif (!str_starts_with($digits, '62')) {
        $digits = '62' . $digits;
    }
    return $digits;
}

function h(?string $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function current_ym(): string
{
    return date('Y-m');
}

function csrf_token(): string
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_start();
    }
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_check(string $token): bool
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_start();
    }
    return !empty($_SESSION['csrf_token']) && hash_equals($_SESSION['csrf_token'], $token);
}

function json_response(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function generate_receipt_no(PDO $pdo, string $ym): string
{
    $ymCompact = str_replace('-', '', $ym); // YYYYMM
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) AS c FROM payments WHERE receipt_no LIKE ?"
    );
    $stmt->execute(["INV-{$ymCompact}-%"]);
    $seq = ((int) $stmt->fetch()['c']) + 1;
    return sprintf('INV-%s-%04d', $ymCompact, $seq);
}
