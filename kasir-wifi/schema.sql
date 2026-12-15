-- schema.sql — Kasir RT/RW Net (Owner Edition)
-- InnoDB, utf8mb4_unicode_ci. Import with: mysql -u root -p < schema.sql
-- (config/database.php also auto-creates/seeds this on first run.)

CREATE DATABASE IF NOT EXISTS kasir_rtrwnet
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kasir_rtrwnet;

CREATE TABLE IF NOT EXISTS isp_settings (
    id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
    isp_name VARCHAR(100) NOT NULL DEFAULT 'NAMA ISP ANDA',
    isp_phone VARCHAR(25) NOT NULL DEFAULT '081234567890',
    isp_address VARCHAR(255) NOT NULL DEFAULT 'Alamat Basecamp ISP',
    receipt_footer VARCHAR(255) NOT NULL DEFAULT 'Terima kasih atas pembayaran tepat waktu. Simpan struk ini sebagai bukti pembayaran sah.',
    wa_template TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS packages (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    speed_label VARCHAR(30) NOT NULL,
    price INT UNSIGNED NOT NULL,
    description VARCHAR(120) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(25) NOT NULL,
    address VARCHAR(200) NOT NULL,
    package_id INT UNSIGNED NOT NULL,
    due_day TINYINT UNSIGNED NOT NULL DEFAULT 10,
    payment_status ENUM('Belum Bayar', 'Lunas') NOT NULL DEFAULT 'Belum Bayar',
    last_paid_period CHAR(7) NULL COMMENT 'Format YYYY-MM periode terakhir lunas',
    billing_start_period CHAR(7) NOT NULL COMMENT 'Format YYYY-MM awal mulai ditagih',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_customer_package
        FOREIGN KEY (package_id) REFERENCES packages(id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    receipt_no VARCHAR(30) NOT NULL UNIQUE,
    customer_id INT UNSIGNED NULL,
    customer_name_snap VARCHAR(100) NOT NULL,
    customer_phone_snap VARCHAR(25) NOT NULL,
    customer_address_snap VARCHAR(200) NOT NULL,
    package_code_snap VARCHAR(50) NOT NULL,
    billing_period CHAR(7) NOT NULL COMMENT 'Format YYYY-MM',
    base_amount INT UNSIGNED NOT NULL,
    extra_amount INT UNSIGNED NOT NULL DEFAULT 0,
    total_amount INT UNSIGNED NOT NULL,
    cash_received INT UNSIGNED NOT NULL DEFAULT 0,
    change_amount INT UNSIGNED NOT NULL DEFAULT 0,
    payment_method ENUM('Tunai', 'Transfer Bank', 'QRIS', 'E-Wallet') NOT NULL DEFAULT 'Tunai',
    note VARCHAR(200) NULL,
    paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payment_customer
        FOREIGN KEY (customer_id) REFERENCES customers(id)
        ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO isp_settings (id, isp_name, isp_phone, isp_address, wa_template) VALUES (
    1,
    'RT/RW NET FIBER',
    '081234567890',
    'Basecamp RT/RW Net',
    'Halo Bapak/Ibu *{nama}*,\nKami informasikan tagihan WiFi bulanan periode *{periode}*:\n• Paket: *{paket}*\n• Nominal: *{tagihan}*\n• Jatuh Tempo: Tgl *{tempo}*\n\nMohon segera melakukan pembayaran. Terima kasih!'
) ON DUPLICATE KEY UPDATE id = id;

INSERT INTO packages (code, speed_label, price, description) VALUES
('110 - 50 Mbps', '50 Mbps', 110000, 'Paket Reguler 50 Mbps'),
('110 - 100 Mbps EX', '100 Mbps EX', 110000, 'Paket Promo EX 100 Mbps'),
('125 - 100 Mbps', '100 Mbps', 125000, 'Paket Reguler 100 Mbps'),
('125 - 150 Mbps EX', '150 Mbps EX', 125000, 'Paket Promo EX 150 Mbps'),
('150 - 150 Mbps', '150 Mbps', 150000, 'Paket Reguler 150 Mbps'),
('150 - 200 Mbps EX', '200 Mbps EX', 150000, 'Paket Promo EX 200 Mbps')
ON DUPLICATE KEY UPDATE code = code;
