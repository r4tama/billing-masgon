<?php
/**
 * includes/billing_engine.php
 * Option B monthly cycle evaluator + >=2-month arrears detection.
 * Safe to run on every page load (idempotent, cheap).
 */
declare(strict_types=1);

/**
 * Resolve the active billing period (YYYY-MM) for a given due_day,
 * relative to "today". If today's day-of-month >= due_day (clamped to
 * the month's last day), the active period is this month; otherwise
 * it's still last month's cycle.
 */
function resolve_active_billing_ym(int $dueDay, ?DateTimeImmutable $today = null): string
{
    $today = $today ?? new DateTimeImmutable('today');
    $daysInMonth = (int) $today->format('t');
    $effectiveDue = min($dueDay, $daysInMonth);
    $currentDay = (int) $today->format('j');

    if ($currentDay >= $effectiveDue) {
        return $today->format('Y-m');
    }
    return $today->modify('first day of last month')->format('Y-m');
}

/** Difference in whole months between two YYYY-MM strings (b - a). */
function ym_diff_months(string $a, string $b): int
{
    [$ay, $am] = array_map('intval', explode('-', $a));
    [$by, $bm] = array_map('intval', explode('-', $b));
    return ($by - $ay) * 12 + ($bm - $am);
}

/**
 * Run the Option B cycle evaluator across all active customers:
 * reset 'Lunas' -> 'Belum Bayar' once the new due cycle has started.
 * Customers already 'Belum Bayar' are never touched here.
 */
function run_billing_cycle(PDO $pdo): void
{
    $today = new DateTimeImmutable('today');
    $rows = $pdo->query(
        "SELECT id, due_day, payment_status, last_paid_period
         FROM customers WHERE is_active = 1 AND payment_status = 'Lunas'"
    )->fetchAll();

    if (!$rows) {
        return;
    }

    $stmt = $pdo->prepare(
        "UPDATE customers SET payment_status = 'Belum Bayar' WHERE id = ?"
    );

    foreach ($rows as $row) {
        $activeYm = resolve_active_billing_ym((int) $row['due_day'], $today);
        $lastPaid = $row['last_paid_period'];
        if ($lastPaid !== null && $activeYm > $lastPaid) {
            $stmt->execute([$row['id']]);
        }
    }
}

/**
 * Overdue months for a 'Belum Bayar' customer: difference between the
 * active billing cycle and the last paid period (or billing start
 * period if never paid). Returns 0 for customers who are 'Lunas'.
 */
function compute_overdue_months(array $customer, ?DateTimeImmutable $today = null): int
{
    if ($customer['payment_status'] !== 'Belum Bayar') {
        return 0;
    }
    $activeYm = resolve_active_billing_ym((int) $customer['due_day'], $today);
    $baseline = $customer['last_paid_period'] ?? $customer['billing_start_period'];
    $diff = ym_diff_months($baseline, $activeYm);
    return max(0, $diff);
}
