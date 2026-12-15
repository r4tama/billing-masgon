# Product Requirements Document (PRD)
## Aplikasi Kasir RT/RW Net — ISP Owner Edition (Local PHP + MySQL)

| Atribut Dokumen | Detail |
| :--- | :--- |
| **Nama Produk** | Kasir RT/RW Net (Owner Edition) |
| **Versi Dokumen** | v1.0 (MVP Release) |
| **Target Pengguna** | Pemilik ISP / Pengelola RT/RW Net (Single-User, Internal Only) |
| **Lingkungan Eksekusi** | Lokal di Smartphone Pemilik (Android via KSWEB / Termux + Apache/Nginx + PHP 8+ + MySQL/MariaDB) |
| **Arah Desain UI/UX** | **Crisp Utility / Tactile Paper** (Mobile-First, Card-Based, Monospace Numerals, Thermal Paper Receipt, Zero HTML Tables) |

---

## 1. Ringkasan Eksekutif & Tujuan Produk

Aplikasi web lokal yang dirancang khusus untuk pemilik jaringan RT/RW Net guna mencatat pelanggan secara mandiri, mengonfirmasi pembayaran tagihan bulanan secara cepat di lapangan, memantau tunggakan, serta menerbitkan **struk pembayaran bergaya kertas termal autentik yang dapat langsung diunduh sebagai file gambar (`.PNG`)**.

### Prinsip Utama MVP
1. **Zero Friction (Tanpa Login & Tanpa PIN):** Aplikasi berjalan secara lokal di perangkat pribadi pemilik sehingga langsung terbuka ke layar utama kasir tanpa hambatan autentikasi.
2. **Clean Slate saat Instalasi:** Daftar pelanggan dan riwayat transaksi dimulai dalam keadaan **kosong total (0 data)** dengan tampilan *empty state* yang bersih, sementara **6 paket harga & kecepatan** langsung tersedia otomatis di sistem.
3. **Otomasi Siklus Tagihan Cerdas (Opsi B):** Sistem memperbarui status tagihan secara otomatis berdasarkan tanggal jatuh tempo masing-masing pelanggan—khusus bagi pelanggan yang sudah terkonfirmasi lunas pada periode sebelumnya—serta menandai pelanggan yang menunggak $\ge 2$ bulan.
4. **Struk Gambar Siap Kirim (`.PNG`):** Fokus utama output adalah konfirmasi pembayaran lunas dan pengunduhan nota dalam format gambar PNG beresolusi tajam agar mudah dikirim lewat WhatsApp.

---

## 2. Alur Pengguna End-to-End (User Flow)

```mermaid
flowchart TD
    A["Pemilik Membuka Aplikasi di Browser HP\n(http://localhost/kasir-wifi)"] --> B["Engine Siklus Tagihan Berjalan Otomatis"]
    B --> C{"Cek Setiap Pelanggan Aktif"}
    C -- "Sudah Lunas di Siklus Lalu &\nSudah Masuk Jatuh Tempo Baru" --> D["Reset Status -> 'Belum Bayar'\n(Tunggakan = 0 Bulan)"]
    C -- "Belum Lunas di Siklus Sebelumnya" --> E["Pertahankan Status 'Belum Bayar'\nHitung Selisih Bulan Tunggakan"]
    E --> F{"Tunggakan >= 2 Bulan?"}
    F -- "Ya" --> G["Tampilkan Badge Peringatan:\n'MENUNGGAK 2+ BULAN'"]
    F -- "Tidak (1 Bulan)" --> H["Tampilkan Status Standar:\n'BELUM BAYAR'"]

    D & G & H --> I["Halaman Utama: Kasir Tagihan"]
    I --> J{"Apakah Daftar Pelanggan Kosong?"}
    J -- "Ya" --> K["Tampil Clean Empty State\nKlik '+ Tambah Pelanggan'"]
    K --> L["Input Nama, No. WA, Alamat,\nPilih 1 dari 6 Paket & Tgl Jatuh Tempo"]
    L --> M["Simpan ke MySQL -> Muncul Utility Card"]
    J -- "Tidak" --> N["Filter Status / Cari Nama Pelanggan"]
    M & N --> O["Klik Tombol 'Bayar Tagihan' pada Kartu"]
    O --> P["Modal Konfirmasi Pembayaran\n(Metode Bayar, Biaya Tambahan Opsional,\nUang Tunai & Kembalian)"]
    P --> Q["Klik 'Konfirmasi Lunas & Buat Struk'"]
    Q --> R["Simpan ke Tabel 'payments' &\nUpdate 'customers' = 'Lunas'"]
    R --> S["Tampil Modal Struk Kertas Termal"]
    S --> T["Klik 'Download Struk (.PNG)'\nSimpan ke Galeri/Folder Download HP"]
```

---

## 3. Aturan Bisnis & Logika Siklus Tagihan (Core Business Logic)

### 3.1 Paket Layanan Bawaan (Auto-Seeded Packages)
Saat database pertama kali diinisialisasi, tabel `packages` otomatis terisi oleh **6 paket** berikut (dan dapat ditambah, diubah, atau dihapus secara manual di menu Pengaturan):

| Kode Paket | Kecepatan | Tarif Bulanan (IDR) | Keterangan |
| :--- | :--- | :--- | :--- |
| `110 - 50 Mbps` | `50 Mbps` | `110000` | Paket Reguler 50 Mbps |
| `110 - 100 Mbps EX` | `100 Mbps EX` | `110000` | Paket Promo EX 100 Mbps |
| `125 - 100 Mbps` | `100 Mbps` | `125000` | Paket Reguler 100 Mbps |
| `125 - 150 Mbps EX` | `150 Mbps EX` | `125000` | Paket Promo EX 150 Mbps |
| `150 - 150 Mbps` | `150 Mbps` | `150000` | Paket Reguler 150 Mbps |
| `150 - 200 Mbps EX` | `200 Mbps EX` | `150000` | Paket Promo EX 200 Mbps |

### 3.2 Logika Otomatis Per Bulan Berbasis Tanggal Jatuh Tempo (Opsi B)
Setiap pelanggan memiliki tanggal jatuh tempo bulanan `due_day` ($1 \dots 31$) dan catatan `last_paid_period` (`YYYY-MM`).
* **Penentuan Siklus Aktif Pelanggan:**
  * Jika hari ini (`current_day`) $\ge$ `due_day` (atau disesuaikan dengan akhir bulan jika `due_day` > jumlah hari pada bulan berjalan), maka **periode tagihan aktif** pelanggan tersebut adalah **bulan ini** (`current_ym`).
  * Jika hari ini (`current_day`) $<$ `due_day`, maka siklus tagihan baru pelanggan tersebut belum tiba; periode tagihannya masih mengacu pada **bulan lalu** (`prev_ym`).
* **Aturan Reset Otomatis (Hanya untuk yang Sudah Terkonfirmasi Bayar):**
  * Apabila pelanggan berstatus `Lunas` untuk `last_paid_period`, dan kalender telah memasuki atau melewati tanggal jatuh tempo (`due_day`) pada bulan berikutnya (`active_billing_ym > last_paid_period`), sistem **otomatis** mengubah `payment_status` menjadi `Belum Bayar`.
  * Pelanggan yang statusnya masih `Belum Bayar` **tidak** di-reset statusnya; status tetap `Belum Bayar` hingga pemilik mengonfirmasi pembayaran.

### 3.3 Deteksi Peringatan Tunggakan $\ge 2$ Bulan
Sistem menghitung jumlah bulan tertunggak (`overdue_months`) berdasarkan selisih antara periode tagihan aktif pelanggan (`active_billing_ym`) dengan `last_paid_period` (atau bulan mulai berlangganan jika belum pernah bayar sama sekali):
* Jika `payment_status == 'Belum Bayar'` dan selisih siklus $\ge 2$ bulan:
  * Kartu pelanggan menampilkan badge peringatan tegas berwarna merah tua: **`BELUM BAYAR (2 BULAN)`** atau **`BELUM BAYAR (3+ BULAN)`** sesuai jumlah bulan tertunggak.
  * Di dalam kartu ditampilkan rincian estimasi akumulasi tunggakan (`overdue_months × tarif_paket`) sebagai informasi bagi pemilik saat menagih.

### 3.4 Aturan Perhitungan Pembayaran (Tanpa Diskon)
* Fitur **Diskon dihapus sepenuhnya** dari modal pembayaran.
* Komponen perhitungan:
  $$\text{Total Bayar} = \text{Tarif Paket} + \text{Biaya Tambahan (Opsional, Default Rp 0)}$$
* Jika metode pembayaran yang dipilih adalah **Tunai**, tersedia input **Uang Diterima** beserta tombol pecahan cepat (`Uang Pas`, `150rb`, `200rb`) dan kalkulasi otomatis **Kembalian**.

---

## 4. Spesifikasi Halaman & Komponen Antarmuka (Zero HTML Tables)

Aplikasi **dilarang keras menggunakan elemen `<table>`, `<thead>`, `<tbody>`, `<tr>`, atau `<td>`** di seluruh halaman. Semua data disajikan dalam bentuk **Utility Cards** berbatas tegas (*crisp borders*).

### 4.1 Navigasi Utama
* **Mobile Bottom Bar (3 Tab Utama):**
  1. **Kasir** (`index.php`) — Daftar penagihan, filter status, konfirmasi bayar, dan tambah pelanggan.
  2. **Riwayat** (`riwayat.php`) — Arsip transaksi lunas dan cetak/unduh ulang struk PNG.
  3. **Paket & Usaha** (`pengaturan.php`) — Kelola 6 paket harga/kecepatan, profil struk ISP, dan backup/restore data.

### 4.2 Halaman 1: Kasir Tagihan (`index.php`)
1. **Top Utility Header:**
   * Menampilkan Nama ISP (t default: `NAMA ISP ANDA`), bulan berjalan, dan tombol aksi cepat **`+ Pelanggan`**.
2. **Strip Ringkasan Kas (2 Kartu Kontras Tinggi):**
   * **Terkumpul Bulan Ini:** Nominal monospace hijau tua (`#065F46`) + jumlah pelanggan lunas.
   * **Belum Terbayar:** Nominal monospace merah tua (`#9F1239`) + jumlah pelanggan belum bayar.
3. **Kontrol Pencarian & Filter Pil:**
   * Input pencarian instan (nama, alamat/blok, nomor WA).
   * Dropdown filter paket WiFi.
   * Pil filter status: `Semua`, `Belum Bayar`, `Tunggak 2+ Bln`, `Lunas`.
4. **Clean Empty State (Kondisi Awal 0 Pelanggan):**
   * Kotak berbingkai garis putus-putus (`border-dashed`) di tengah layar dengan ikon router minimalis, teks *"Belum ada pelanggan terdaftar"*, dan tombol utama **`+ Tambah Pelanggan Pertama`**.
5. **Daftar Utility Card Pelanggan:**
   * Setiap kartu memuat:
     * **Header Kartu:** Nama Pelanggan (tebal), Alamat/Blok, dan Badge Status (`LUNAS` / `BELUM BAYAR` / `BELUM BAYAR • 2 BULAN`).
     * **Blok Info Paket:** Badge kode paket monospace (misal `110 - 100 Mbps EX`), tanggal jatuh tempo (`Tgl 10`), dan tarif bulanan monospace rata kanan.
     * **Baris Aksi Kartu:**
       * Jika belum lunas: Tombol utama **`Bayar Tagihan`** (hijau emerald solid), tombol sekunder **`WA`** (pengingat tagihan via `wa.me`), tombol ikon **`Edit`**, dan tombol ikon **`Hapus`**.
       * Jika sudah lunas: Tombol utama **`Unduh / Lihat Struk`**, tombol ikon **`Edit`**, dan tombol ikon **`Hapus`**.

### 4.3 Modal Tambah / Edit Pelanggan
* Input field vertikal yang nyaman untuk jari di layar HP:
  1. Nama Lengkap Pelanggan *(wajib)*
  2. Nomor WhatsApp *(wajib)*
  3. Alamat / Blok / Patokan Rumah *(wajib)*
  4. Pilihan Paket WiFi *(dropdown otomatis memuat daftar dari tabel `packages`)*
  5. Tanggal Jatuh Tempo (`1` s/d `31`)
  6. Status Bulan Ini (`Belum Bayar` / `Lunas`)
  7. Status Langganan (`Aktif` / `Nonaktif`)

### 4.4 Modal Konfirmasi Pembayaran
* **Ringkasan Pelanggan:** Nama, alamat, kode paket, dan periode tagihan yang dibayar.
* **Metode Pembayaran:** `Tunai`, `Transfer Bank`, `QRIS`, `E-Wallet`.
* **Biaya Tambahan (Opsional):** Input angka (default `0`, misalnya untuk biaya pasang ulang/materai). *(Input diskon tidak ada)*.
* **Total Tagihan:** Tampilan angka monospace besar dengan kontras tinggi.
* **Panel Tunai (Muncul jika metode = Tunai):** Input uang diterima, tombol `Uang Pas`, dan perhitungan kembalian otomatis.
* **Catatan Kasir (Opsional):** Input teks singkat.
* **CTA Utama:** **`Konfirmasi Lunas & Buat Struk`**.

### 4.5 Modal Struk Kertas Termal & Download Gambar (`.PNG`)
* **Visual Struk Termal:**
  * Lebar kontainer pratinjau `320px` (proporsi kertas termal `80mm`), latar putih murni (`#FFFFFF`), teks hitam pekat (`#111827`), pembatas garis putus-putus (`border-dashed`), dan tipografi *monospace* untuk seluruh rincian angka.
  * Memuat: Nama ISP, Alamat Basecamp, No. WA Admin, Nomor Nota (`INV-YYYYMM-XXXX`), Tanggal & Waktu Bayar, Nama Pelanggan, Alamat, Periode Tagihan, Paket & Kecepatan, Total Bayar, Metode Pembayaran, Status **`LUNAS`**, dan Catatan Kaki.
* **Tombol Aksi Struk:**
  1. **`Download Gambar Struk (.PNG)`** *(Tombol Utama)* — Menggunakan pustaka lokal `html2canvas.min.js` (`scale: 3`, latar `#FFFFFF`) untuk merender elemen struk menjadi file gambar `Struk_[NamaPelanggan]_[Periode].png` dan otomatis mengunduhnya ke penyimpanan HP.
  2. **`Kirim Teks ke WhatsApp`** — Membuka `https://wa.me/{nomor}?text={ringkasan_struk}`.
  3. **`Print / Simpan PDF`** — Memicu `@media print` untuk printer thermal Bluetooth atau PDF.

### 4.6 Halaman 2: Riwayat Pembayaran (`riwayat.php`)
* Filter berdasarkan pencarian nama/nomor nota, periode bulan, dan metode pembayaran.
* Banner ringkasan total pemasukan dari daftar yang terfilter.
* Daftar kartu transaksi lunas yang masing-masing dilengkapi tombol **`Buka Struk PNG`** untuk melihat atau mengunduh ulang gambar struk.

### 4.7 Halaman 3: Paket & Pengaturan Usaha (`pengaturan.php`)
* **Daftar Paket WiFi:** Menampilkan kartu-kartu paket (diawali 6 paket bawaan) dengan tombol `+ Tambah Paket`, `Edit`, dan `Hapus` (dengan proteksi: paket yang masih dipakai pelanggan aktif tidak bisa dihapus sebelum pelanggan dipindahkan).
* **Profil Usaha & Struk:** Form edit Nama ISP, No. WA Admin, Alamat Basecamp, Catatan Kaki Struk, dan Template Pesan Pengingat WA.
* **Utilitas Database:** Tombol **Export Backup JSON** dan **Restore Backup JSON** untuk keamanan data saat berganti perangkat.

---

## 5. Rancangan Skema Database MySQL (`kasir_rtrwnet`)

Menggunakan engine `InnoDB` dengan charset `utf8mb4_unicode_ci`.

```sql
CREATE DATABASE IF NOT EXISTS kasir_rtrwnet
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kasir_rtrwnet;

-- 1. Tabel Pengaturan Profil ISP
CREATE TABLE isp_settings (
    id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
    isp_name VARCHAR(100) NOT NULL DEFAULT 'NAMA ISP ANDA',
    isp_phone VARCHAR(25) NOT NULL DEFAULT '081234567890',
    isp_address VARCHAR(255) NOT NULL DEFAULT 'Alamat Basecamp ISP',
    receipt_footer VARCHAR(255) NOT NULL DEFAULT 'Terima kasih atas pembayaran tepat waktu. Simpan struk ini sebagai bukti pembayaran sah.',
    wa_template TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Tabel Paket WiFi (Auto-Seeded 6 Paket)
CREATE TABLE packages (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    speed_label VARCHAR(30) NOT NULL,
    price INT UNSIGNED NOT NULL,
    description VARCHAR(120) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 3. Tabel Pelanggan (Kosong Saat Awal)
CREATE TABLE customers (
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
) ENGINE=InnoDB;

-- 4. Tabel Riwayat Pembayaran & Arsip Struk (Kosong Saat Awal)
CREATE TABLE payments (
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
) ENGINE=InnoDB;

-- Initial Seed: Profil ISP Default
INSERT INTO isp_settings (id, isp_name, isp_phone, isp_address, wa_template) VALUES (
    1,
    'RT/RW NET FIBER',
    '081234567890',
    'Basecamp RT/RW Net',
    'Halo Bapak/Ibu *{nama}*,\nKami informasikan tagihan WiFi bulanan periode *{periode}*:\n• Paket: *{paket}*\n• Nominal: *{tagihan}*\n• Jatuh Tempo: Tgl *{tempo}*\n\nMohon segera melakukan pembayaran. Terima kasih!'
);

-- Initial Seed: 6 Paket Harga & Kecepatan
INSERT INTO packages (code, speed_label, price, description) VALUES
('110 - 50 Mbps', '50 Mbps', 110000, 'Paket Reguler 50 Mbps'),
('110 - 100 Mbps EX', '100 Mbps EX', 110000, 'Paket Promo EX 100 Mbps'),
('125 - 100 Mbps', '100 Mbps', 125000, 'Paket Reguler 100 Mbps'),
('125 - 150 Mbps EX', '150 Mbps EX', 125000, 'Paket Promo EX 150 Mbps'),
('150 - 150 Mbps', '150 Mbps', 150000, 'Paket Reguler 150 Mbps'),
('150 - 200 Mbps EX', '200 Mbps EX', 150000, 'Paket Promo EX 200 Mbps');
```

---

## 6. Spesifikasi Sistem Desain UI/UX (Anti-AI Slop)

Untuk mencegah tampilan generik khas *template* AI (seperti gradasi ungu-biru berlebihan, bayangan lembut mengambang yang tidak fungsional, dan kepadatan informasi rendah), implementasi antarmuka wajib mematuhi aturan desain berikut:

### 6.1 Identitas Visual: *Crisp Utility / Tactile Paper*
* **Palet Warna Kontras Tinggi:**
  * **Latar Belakang Aplikasi:** `#F4F4F5` (*Zinc-100* — netral dingin menyerupai meja kerja).
  * **Permukaan Kartu & Kertas Struk:** `#FFFFFF` (*Pure White*) dengan border tegas `1px solid #E4E4E7` (*Zinc-200*).
  * **Teks Utama & Judul:** `#09090B` (*Zinc-950* — hitam pekat untuk keterbacaan maksimal di bawah sinar matahari saat menagih di luar ruangan).
  * **Teks Sekunder:** `#52525B` (*Zinc-600*).
  * **Aksen Aksi Utama (Konfirmasi Bayar):** `#047857` (*Emerald-700* solid, tanpa gradasi).
  * **Status Lunas:** Latar `#ECFDF5`, Teks `#065F46`, Border `#A7F3D0`.
  * **Status Belum Bayar (1 Bulan):** Latar `#FFF1F2`, Teks `#9F1239`, Border `#FECDD3`.
  * **Status Tunggakan $\ge 2$ Bulan:** Latar `#9F1239` (*Rose-800* solid), Teks `#FFFFFF` tebal dengan ikon peringatan agar langsung mencolok saat memindai daftar.

### 6.2 Tipografi & Tata Letak
* **Pasangan Font (Self-Hosted / Offline-Ready):**
  * **UI & Label:** `Plus Jakarta Sans` atau sistem sans-serif bersih (`-apple-system, BlinkMacSystemFont, sans-serif`).
  * **Angka, Nominal Rupiah, Kode Paket & Struk:** `JetBrains Mono` atau `Courier Prime` (`font-variant-numeric: tabular-nums`) agar seluruh digit harga sejajar vertikal dengan presisi tinggi.
* **Struktur Kartu Pelanggan (Pengganti Tabel):**
  * Menggunakan tata letak **2-baris terstruktur** di dalam setiap kartu:
    * **Baris 1 (Identitas):** Nama & alamat di sisi kiri; Badge status pil di sisi kanan.
    * **Baris 2 (Finansial & Aksi):** Kotak abu-abu tipis (`#FAFAFA`) berisi kode paket + jatuh tempo di kiri dan nominal besar monospace di kanan, diikuti tombol aksi berlebar penuh (`min-height: 44px`) untuk kenyamanan ibu jari.
* **Struk Kertas Termal Autentik:**
  * Menggunakan garis pemisah horizontal `1px dashed #71717A`, tata letak rata kiri-kanan klasik mesin kasir, cap teks **`[ LUNAS ]`** berbingkai ganda di bagian bawah rincian, dan efek gerigi kertas halus di tepi bawah pratinjau.

---

## 7. Struktur Folder Proyek PHP Native (Siap Jalan Offline di HP)

Seluruh aset JS/CSS (seperti Tailwind CSS *standalone/compiled* dan `html2canvas.min.js`) disimpan secara lokal di dalam folder proyek agar aplikasi berjalan **100% offline** tanpa bergantung pada CDN internet:

```text
kasir-wifi/
├── assets/
│   ├── css/
│   │   └── app.css               # Styling Crisp Utility & aturan @media print
│   └── js/
│       ├── html2canvas.min.js    # Pustaka lokal untuk render struk ke file .PNG
│       └── app.js                # Logika modal, kalkulator kembalian & download PNG
├── config/
│   └── database.php              # Koneksi PDO MySQL + Auto-Installer/Seeder 6 Paket
├── includes/
│   ├── billing_engine.php        # Logika reset otomatis Opsi B & hitung tunggakan >= 2 bulan
│   └── helpers.php               # Format Rupiah, format nomor WA (62...), sanitasi output
├── api/
│   ├── pay_process.php           # Endpoint POST konfirmasi lunas & simpan struk
│   ├── customer_save.php         # Endpoint POST tambah/edit/hapus pelanggan
│   ├── package_save.php          # Endpoint POST tambah/edit/hapus paket
│   └── settings_save.php         # Endpoint POST simpan profil ISP & backup JSON
├── index.php                     # Halaman Utama: Kasir Tagihan (Card View + Empty State)
├── riwayat.php                   # Halaman Riwayat Transaksi & Cetak Ulang Struk PNG
└── pengaturan.php                # Halaman Kelola 6 Paket, Profil Usaha & Backup/Restore
```

---

## 8. Kriteria Penerimaan MVP (Acceptance Criteria)

1. Saat aplikasi pertama kali dibuka pada database baru, tabel `customers` dan `payments` berjumlah **0 baris** (menampilkan *clean empty state*), sedangkan tabel `packages` otomatis terisi **6 paket** sesuai daftar.
2. Pelanggan yang sudah terkonfirmasi `Lunas` otomatis kembali menjadi `Belum Bayar` hanya ketika kalender telah mencapai atau melewati `due_day` pada bulan berikutnya.
3. Pelanggan yang belum membayar hingga melewati 2 siklus jatuh tempo otomatis menampilkan label peringatan **`BELUM BAYAR (2 BULAN)`** (atau lebih) beserta total akumulasi tagihannya.
4. Tidak ada opsi atau input diskon pada formulir pembayaran.
5. Menekan tombol **Download Struk (.PNG)** pada modal struk berhasil mengunduh file gambar `.png` yang tajam, terbaca jelas, dan memuat seluruh detail transaksi secara lengkap.
6. Seluruh tampilan halaman menggunakan komponen kartu (*cards*) tanpa satu pun elemen `<table>` HTML, dan dapat dioperasikan sepenuhnya tanpa koneksi internet di browser HP.
```

Dokumen **PRD lengkap** sudah siap di atas dan mencakup alur pengguna, aturan bisnis otomatis berbasis tanggal jatuh tempo (Opsi B), deteksi tunggakan $\ge 2$ bulan, penghapusan fitur diskon, skema database MySQL 4 tabel beserta *auto-seeding* 6 paket, serta spesifikasi desain *Crisp Utility / Tactile Paper* yang siap langsung dipakai untuk menghasilkan kode PHP + MySQL-nya. Jika Anda sudah siap melanjutkan ke tahap pembuatan kode aplikasinya, beri tahu saya!