/* ============================================================
   Wifi Billing — db.js
   Port 1:1 dari schema.sql + config/database.php + api/*.php
   - 4 tabel: isp_settings, packages, customers, payments
   - Auto-seed: 6 paket + 1 baris profil ISP; customers/payments 0 baris
   - Store interface (semua method async-compatible; LocalStore sinkron,
     SqliteStore async — business layer pakai `await` sehingga keduanya jalan):
       all(table), get(table, id), count(table),
       insert(table, row), update(table, id, patch), remove(table, id),
       wipe(), replaceAll(data)
   Berjalan di browser (window.KasirDB) dan Node (module.exports).
   ============================================================ */
(function (root) {
  'use strict';

  // Pastikan billing_engine tersedia: di browser dimuat lewat <script> urutan
  // pertama; di Node (test) dimuat eksplisit agar engine.* selalu ada.
  if (typeof module !== 'undefined' && module.exports && !root.KasirEngine) {
    root.KasirEngine = require('./billing_engine.js');
  }

  var engine = root.KasirEngine || {};

  // ---------- Seed (persis schema.sql / PRD) ----------
  var SEED_PACKAGES = [
    { code: '110 - 50 Mbps', speedLabel: '50 Mbps', price: 110000, description: 'Paket Reguler 50 Mbps' },
    { code: '110 - 100 Mbps EX', speedLabel: '100 Mbps EX', price: 110000, description: 'Paket Promo EX 100 Mbps' },
    { code: '125 - 100 Mbps', speedLabel: '100 Mbps', price: 125000, description: 'Paket Reguler 100 Mbps' },
    { code: '125 - 150 Mbps EX', speedLabel: '150 Mbps EX', price: 125000, description: 'Paket Promo EX 150 Mbps' },
    { code: '150 - 150 Mbps', speedLabel: '150 Mbps', price: 150000, description: 'Paket Reguler 150 Mbps' },
    { code: '150 - 200 Mbps EX', speedLabel: '200 Mbps EX', price: 150000, description: 'Paket Promo EX 200 Mbps' },
  ];

  var SEED_SETTINGS = {
    id: 1,
    isp_name: 'RT/RW NET FIBER',
    isp_phone: '081234567890',
    isp_address: 'Basecamp RT/RW Net',
    receipt_footer: 'Terima kasih atas pembayaran tepat waktu. Simpan struk ini sebagai bukti pembayaran sah.',
    wa_template:
      'Halo Bapak/Ibu *{nama}*,\nKami informasikan tagihan WiFi bulanan periode *{periode}*:\n' +
      '• Paket: *{paket}*\n• Nominal: *{tagihan}*\n• Jatuh Tempo: Tgl *{tempo}*\n\n' +
      'Mohon segera melakukan pembayaran. Terima kasih!',
  };

  var DDL = {
    isp_settings:
      'CREATE TABLE IF NOT EXISTS isp_settings (' +
      'id INTEGER PRIMARY KEY DEFAULT 1, ' +
      "isp_name TEXT NOT NULL DEFAULT 'NAMA ISP ANDA', " +
      "isp_phone TEXT NOT NULL DEFAULT '081234567890', " +
      "isp_address TEXT NOT NULL DEFAULT 'Alamat Basecamp ISP', " +
      'receipt_footer TEXT NOT NULL, wa_template TEXT NOT NULL, updated_at TEXT)' ,
    packages:
      'CREATE TABLE IF NOT EXISTS packages (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, speed_label TEXT NOT NULL, ' +
      'price INTEGER NOT NULL, description TEXT, created_at TEXT)',
    customers:
      'CREATE TABLE IF NOT EXISTS customers (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, ' +
      'package_id INTEGER NOT NULL, due_day INTEGER NOT NULL DEFAULT 10, ' +
      "payment_status TEXT NOT NULL DEFAULT 'Belum Bayar', last_paid_period TEXT, billing_start_period TEXT NOT NULL, " +
      'is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, ' +
      'FOREIGN KEY (package_id) REFERENCES packages(id))',
    payments:
      'CREATE TABLE IF NOT EXISTS payments (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_no TEXT NOT NULL UNIQUE, customer_id INTEGER, ' +
      'customer_name_snap TEXT NOT NULL, customer_phone_snap TEXT NOT NULL, customer_address_snap TEXT NOT NULL, ' +
      'package_code_snap TEXT NOT NULL, billing_period TEXT NOT NULL, base_amount INTEGER NOT NULL, ' +
      'extra_amount INTEGER NOT NULL DEFAULT 0, total_amount INTEGER NOT NULL, cash_received INTEGER NOT NULL DEFAULT 0, ' +
      'change_amount INTEGER NOT NULL DEFAULT 0, payment_method TEXT NOT NULL DEFAULT \'Tunai\', ' +
      'note TEXT, paid_at TEXT)',
  };

  function iso(now) {
    return (now || new Date()).toISOString();
  }
  function stamp(now) {
    var d = now || new Date();
    var p = function (x) { return String(x).padStart(2, '0'); };
    return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // ============================================================
  // LocalStore — fallback localStorage (browser desktop / dev / tests)
  // ============================================================
  var STORE_KEY = 'wifibilling_db_v1';

  function LocalStore(storage) {
    this.storage = storage;
    this.key = STORE_KEY;
  }
  LocalStore.prototype._read = function () {
    try {
      var data = JSON.parse(this.storage.getItem(this.key));
      return (data && typeof data === 'object') ? data : {};
    } catch (e) {
      return {};
    }
  };
  LocalStore.prototype._write = function (data) {
    this.storage.setItem(this.key, JSON.stringify(data));
  };
  LocalStore.prototype.all = async function (table) {
    var rows = this._read()[table];
    return Array.isArray(rows) ? rows.map(function (r) { return Object.assign({}, r); }) : [];
  };
  LocalStore.prototype.get = async function (table, id) {
    var rows = this._read()[table];
    if (!Array.isArray(rows)) return null;
    var hit = rows.filter(function (r) { return Number(r.id) === Number(id); })[0];
    return hit ? Object.assign({}, hit) : null;
  };
  LocalStore.prototype.count = async function (table) {
    var rows = this._read()[table];
    return Array.isArray(rows) ? rows.length : 0;
  };
  LocalStore.prototype.insert = async function (table, row) {
    var data = this._read();
    if (!Array.isArray(data[table])) data[table] = [];
    var id = row.id !== undefined && row.id !== null
      ? Number(row.id)
      : data[table].reduce(function (m, x) { return Math.max(m, Number(x.id) || 0); }, 0) + 1;
    var rec = Object.assign({}, row, { id: id });
    if (data[table].some(function (x) { return Number(x.id) === id; })) {
      throw new Error('Duplicate id ' + id + ' in ' + table);
    }
    data[table].push(rec);
    this._write(data);
    return id;
  };
  LocalStore.prototype.update = async function (table, id, patch) {
    var data = this._read();
    var rows = data[table] || [];
    for (var i = 0; i < rows.length; i++) {
      if (Number(rows[i].id) === Number(id)) {
        rows[i] = Object.assign({}, rows[i], patch);
        this._write(data);
        return true;
      }
    }
    return false;
  };
  LocalStore.prototype.remove = async function (table, id) {
    var data = this._read();
    var rows = data[table] || [];
    for (var i = 0; i < rows.length; i++) {
      if (Number(rows[i].id) === Number(id)) {
        rows.splice(i, 1);
        this._write(data);
        return true;
      }
    }
    return false;
  };
  LocalStore.prototype.wipe = async function () {
    this._write({ isp_settings: [], packages: [], customers: [], payments: [] });
  };
  LocalStore.prototype.replaceAll = async function (data) {
    var clean = {
      isp_settings: Array.isArray(data.isp_settings) ? data.isp_settings : [],
      packages: Array.isArray(data.packages) ? data.packages : [],
      customers: Array.isArray(data.customers) ? data.customers : [],
      payments: Array.isArray(data.payments) ? data.payments : [],
    };
    this._write(clean);
  };
  LocalStore.prototype.raw = async function () {
    return this._read();
  };

  // ============================================================
  // SqliteStore — adapter @capacitor-community/sqlite (Android native)
  // ============================================================
  function SqliteStore(conn) {
    this.conn = conn;
  }
  SqliteStore.prototype._ensureSchema = async function () {
    for (var t in DDL) {
      if (Object.prototype.hasOwnProperty.call(DDL, t)) {
        // execute() TIDAK menerima nilai berparameter — DDL polos saja.
        await this.conn.execute(DDL[t]);
      }
    }
  };
  SqliteStore.prototype.all = async function (table) {
    var r = await this.conn.query('SELECT * FROM ' + table, []);
    return (r && r.values) || [];
  };
  SqliteStore.prototype.get = async function (table, id) {
    var r = await this.conn.query('SELECT * FROM ' + table + ' WHERE id = ?', [id]);
    return (r && r.values && r.values[0]) || null;
  };
  SqliteStore.prototype.count = async function (table) {
    var r = await this.conn.query('SELECT COUNT(*) AS c FROM ' + table, []);
    return (r && r.values && r.values[0]) ? Number(r.values[0].c) : 0;
  };
  SqliteStore.prototype.insert = async function (table, row) {
    var keys = Object.keys(row);
    var cols = keys.join(', ');
    var placeholders = keys.map(function () { return '?'; }).join(', ');
    // run() (bukan execute) — satu-satunya cara bind values pada write.
    await this.conn.run('INSERT INTO ' + table + ' (' + cols + ') VALUES (' + placeholders + ')',
      keys.map(function (k) { return row[k]; }));
    var r = await this.conn.query('SELECT last_insert_rowid() AS id', []);
    return Number((r.values && r.values[0] && r.values[0].id) || 0);
  };
  SqliteStore.prototype.update = async function (table, id, patch) {
    var keys = Object.keys(patch);
    if (keys.length === 0) return true;
    var set = keys.map(function (k) { return k + ' = ?'; }).join(', ');
    await this.conn.run('UPDATE ' + table + ' SET ' + set + ' WHERE id = ?',
      keys.map(function (k) { return patch[k]; }).concat([id]));
    return true;
  };
  SqliteStore.prototype.remove = async function (table, id) {
    await this.conn.run('DELETE FROM ' + table + ' WHERE id = ?', [id]);
    return true;
  };
  SqliteStore.prototype.wipe = async function () {
    await this.conn.execute('DELETE FROM payments');
    await this.conn.execute('DELETE FROM customers');
    await this.conn.execute('DELETE FROM packages');
    await this.conn.execute('DELETE FROM isp_settings');
  };
  SqliteStore.prototype.replaceAll = async function (data) {
    await this.wipe();
    var tables = ['isp_settings', 'packages', 'customers', 'payments'];
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i];
      var rows = Array.isArray(data[t]) ? data[t] : [];
      for (var j = 0; j < rows.length; j++) {
        await this.insert(t, rows[j]);
      }
    }
  };
  SqliteStore.prototype.raw = async function () {
    var out = {};
    var tables = ['isp_settings', 'packages', 'customers', 'payments'];
    for (var i = 0; i < tables.length; i++) {
      out[tables[i]] = await this.all(tables[i]);
    }
    return out;
  };

  // ============================================================
  // Business layer (shared) — port 1:1 dari config/database.php + api/*.php
  // ============================================================

  function seedIfEmpty(store, now) {
    var d = now || new Date();
    return Promise.resolve()
      .then(function () { return store.count('packages'); })
      .then(function (n) {
        if (n === 0) {
          var chain = Promise.resolve();
          SEED_PACKAGES.forEach(function (p) {
            chain = chain.then(function () {
              // Simpan dalam bentuk snake_case PERSIS kolom SQLite (schema.sql):
              // speedLabel -> speed_label. LocalStore (JSON) dan SqliteStore
              // (SQL) sama-sama memakai bentuk ini.
              return store.insert('packages', {
                code: p.code,
                speed_label: p.speedLabel,
                price: p.price,
                description: p.description,
                created_at: iso(d),
              });
            });
          });
          return chain;
        }
      })
      .then(function () { return store.count('isp_settings'); })
      .then(function (n) {
        if (n === 0) {
          return store.insert('isp_settings', Object.assign({}, SEED_SETTINGS, { updated_at: iso(d) }));
        }
      });
    // customers & payments sengaja TIDAK di-seed (harus 0 baris).
  }

  function saveCustomer(store, data, now) {
    var d = now || new Date();
    var ym = engine.currentYm ? engine.currentYm(d) : (d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
    var lastPaid = data.status === 'Lunas' ? ym : null;
    return store.insert('customers', {
      name: String(data.name || '').trim(),
      phone: String(data.phone || '').trim(),
      address: String(data.address || '').trim(),
      package_id: Number(data.packageId) || 0,
      due_day: Math.max(1, Math.min(31, Number(data.dueDay) || 10)),
      payment_status: data.status === 'Lunas' ? 'Lunas' : 'Belum Bayar',
      last_paid_period: lastPaid,
      billing_start_period: ym,
      is_active: data.isActive ? 1 : 0,
      created_at: iso(d),
    });
  }

  function updateCustomer(store, id, data) {
    var patch = {
      name: String(data.name || '').trim(),
      phone: String(data.phone || '').trim(),
      address: String(data.address || '').trim(),
      package_id: Number(data.packageId) || 0,
      due_day: Math.max(1, Math.min(31, Number(data.dueDay) || 10)),
      payment_status: data.status === 'Lunas' ? 'Lunas' : 'Belum Bayar',
      is_active: data.isActive ? 1 : 0,
    };
    return store.update('customers', Number(id), patch);
  }

  function deleteCustomer(store, id) {
    var pid = Number(id);
    return Promise.resolve()
      .then(function () { return store.all('payments'); })
      .then(function (payments) {
        var chain = Promise.resolve();
        payments.forEach(function (p) {
          if (Number(p.customer_id) === pid) {
            chain = chain.then(function () { return store.update('payments', p.id, { customer_id: null }); });
          }
        });
        return chain;
      })
      .then(function () { return store.remove('customers', pid); });
  }

  function savePackage(store, data) {
    var row = {
      code: String(data.code || '').trim(),
      speed_label: String(data.speedLabel || '').trim(),
      price: Number(data.price) || 0,
      description: String(data.description || '').trim() || null,
    };
    if (!row.code || !row.speed_label || row.price <= 0) {
      return Promise.reject(new Error('Kode, Kecepatan, dan Harga wajib diisi.'));
    }
    return store.insert('packages', Object.assign({}, row, { created_at: iso() }));
  }

  function updatePackage(store, id, data) {
    var row = {
      code: String(data.code || '').trim(),
      speed_label: String(data.speedLabel || '').trim(),
      price: Number(data.price) || 0,
      description: String(data.description || '').trim() || null,
    };
    if (!row.code || !row.speed_label || row.price <= 0) {
      return Promise.reject(new Error('Kode, Kecepatan, dan Harga wajib diisi.'));
    }
    return store.update('packages', Number(id), row);
  }

  function deletePackage(store, id) {
    var pid = Number(id);
    return store.all('customers')
      .then(function (customers) {
        var used = customers.some(function (c) { return Number(c.package_id) === pid && Number(c.is_active) === 1; });
        if (used) {
          throw new Error('Paket masih dipakai pelanggan aktif. Pindahkan pelanggan dahulu.');
        }
        return store.remove('packages', pid);
      });
  }

  function saveSettings(store, data) {
    return store.update('isp_settings', 1, {
      isp_name: String(data.isp_name || '').trim(),
      isp_phone: String(data.isp_phone || '').trim(),
      isp_address: String(data.isp_address || '').trim(),
      receipt_footer: String(data.receipt_footer || '').trim(),
      wa_template: String(data.wa_template || ''),
      updated_at: iso(),
    });
  }

  /** Port api/pay_process.php — simpan snapshot ke payments + update pelanggan Lunas. */
  function recordPayment(store, data, now) {
    var d = now || new Date();
    return Promise.resolve()
      .then(function () { return store.get('customers', Number(data.customerId)); })
      .then(function (customer) {
        if (!customer) throw new Error('Pelanggan tidak ditemukan.');
        return store.get('packages', Number(customer.package_id))
          .then(function (pkg) {
            if (!pkg) throw new Error('Paket pelanggan tidak ditemukan.');
            var billingPeriod = engine.resolveActiveBillingYm
              ? engine.resolveActiveBillingYm(Number(customer.due_day) || 10, d)
              : engine.currentYm(d);
            var base = Number(pkg.price) || 0;
            var extra = Math.max(0, Number(data.extraAmount) || 0);
            var total = base + extra;
            var cash = Math.max(0, Number(data.cashReceived) || 0);
            var change = data.method === 'Tunai' ? Math.max(0, cash - total) : 0;
            var method = ['Tunai', 'Transfer Bank', 'QRIS', 'E-Wallet'].indexOf(data.method) !== -1 ? data.method : 'Tunai';
            var note = String(data.note || '').trim() || null;

            return store.all('payments')
              .then(function (payments) {
                var prefix = 'INV-' + billingPeriod.replace('-', '') + '-';
                var seq = payments.filter(function (p) { return p.receipt_no && p.receipt_no.indexOf(prefix) === 0; }).length + 1;
                var receiptNo = prefix + String(seq).padStart(4, '0');
                var payment = {
                  receipt_no: receiptNo,
                  customer_id: customer.id,
                  customer_name_snap: customer.name,
                  customer_phone_snap: customer.phone,
                  customer_address_snap: customer.address,
                  package_code_snap: pkg.code,
                  billing_period: billingPeriod,
                  base_amount: base,
                  extra_amount: extra,
                  total_amount: total,
                  cash_received: cash,
                  change_amount: change,
                  payment_method: method,
                  note: note,
                  paid_at: iso(d),
                };
                return store.insert('payments', payment)
                  .then(function () {
                    return store.update('customers', customer.id, {
                      payment_status: 'Lunas',
                      last_paid_period: billingPeriod,
                    });
                  })
                  .then(function () { return store.get('isp_settings', 1); })
                  .then(function (settings) {
                    settings = settings || SEED_SETTINGS;
                    return {
                      ok: true,
                      receipt: {
                        receipt_no: receiptNo,
                        paid_at: stamp(d),
                        isp_name: settings.isp_name,
                        isp_address: settings.isp_address,
                        isp_phone: settings.isp_phone,
                        receipt_footer: settings.receipt_footer,
                        customer_name: customer.name,
                        customer_address: customer.address,
                        customer_phone: customer.phone,
                        billing_period: billingPeriod,
                        package_code: pkg.code,
                        speed_label: pkg.speed_label,
                        base_amount: base,
                        extra_amount: extra,
                        total_amount: total,
                        cash_received: cash,
                        change_amount: change,
                        payment_method: method,
                        note: note || '',
                      },
                    };
                  });
              });
          });
      });
  }

  function exportBackup(store) {
    var out = { exported_at: iso() };
    return Promise.resolve()
      .then(function () { return store.raw(); })
      .then(function (raw) { return Object.assign(out, raw); });
  }

  function restoreBackup(store, data) {
    if (!data || !Array.isArray(data.packages) || !Array.isArray(data.customers)) {
      return Promise.reject(new Error('File backup tidak valid.'));
    }
    return store.replaceAll(data);
  }

  /** Opsi B saat startup/resume: reset Lunas periode lama -> Belum Bayar. */
  function applyBillingReset(store, now) {
    var d = now || new Date();
    return store.all('customers')
      .then(function (customers) {
        var candidates = customers.filter(function (c) {
          return Number(c.is_active) === 1 && c.payment_status === 'Lunas';
        });
        var ids = engine.computeBillingReset
          ? engine.computeBillingReset(candidates, d)
          : [];
        var chain = Promise.resolve();
        ids.forEach(function (id) {
          chain = chain.then(function () { return store.update('customers', id, { payment_status: 'Belum Bayar' }); });
        });
        return chain.then(function () { return ids.length; });
      });
  }

  // ============================================================
  // Public facade — window.KasirDB
  // ============================================================
  function getSqlitePlugin() {
    var plugin = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorSQLite);
    if (!plugin) throw new Error('CapacitorSQLite plugin tidak tersedia.');
    return plugin;
  }

  /**
   * Wrapper koneksi minimal (setara SQLiteDBConnection) tanpa bundler:
   * memanggil bridge native dengan options object. Semua metode ini dipakai
   * oleh SqliteStore (execute/run/query) dan manajer koneksi (open/isDBOpen).
   */
  function makeSqliteConnection(plugin, dbName) {
    return {
      open: function () {
        return plugin.open({ database: dbName, readonly: false });
      },
      close: function () {
        return plugin.close({ database: dbName, readonly: false });
      },
      isDBOpen: function () {
        return plugin.isDBOpen({ database: dbName, readonly: false });
      },
      execute: function (statements) {
        return plugin.execute({
          database: dbName,
          statements: statements,
          transaction: true,
          readonly: false,
          isSQL92: true,
        });
      },
      run: function (statement, values) {
        return plugin.run({
          database: dbName,
          statement: statement,
          values: values || [],
          transaction: true,
          readonly: false,
          returnMode: 'no',
          isSQL92: true,
        });
      },
      query: function (statement, values) {
        return plugin.query({
          database: dbName,
          statement: statement,
          values: values || [],
          readonly: false,
          isSQL92: true,
        });
      },
    };
  }

  /**
   * Manajer koneksi SQLite native — POLA SINGLETON + PENGUNCI PROMISE.
   *
   * Guard:
   * 1. `nativeConnPromise` (promise lock): hanya SATU inisialisasi per muatan
   *    halaman; pemanggilan paralel dari komponen mana pun (Kasir, Riwayat,
   *    Paket & Usaha) menunggu promise yang sama, tanpa race condition.
   * 2. `checkConnectionsConsistency()`: sinkronkan kondisi JS <=> native.
   *    (Di sini informasional: plugin native v8 TIDAK menyediakan
   *    isConnection/retrieveConnection lintas-halaman — hanya ada di wrapper
   *    JS yang dict-nya di-reset tiap navigasi halaman.)
   * 3. `isConnection()` -> `retrieveConnection()`: dipakai bila koneksi sudah
   *    terdaftar (guard dalam satu muatan halaman); graceful degradation
   *    (catch -> null) karena native tidak mengimplementasikannya.
   * 4. Fallback satu-satunya pemulihan lintas-halaman: bila createConnection
   *    memunculkan "Connection wifibilling already exists" (koneksi native
   *    dari halaman sebelumnya masih terdaftar), tutup SEKALI lalu buat ulang.
   *    Ini CONDITIONAL (hanya saat konflik), BUKAN closeConnection di tiap
   *    pergantian tab — koneksi tetap dipakai bersama secara global.
   * 5. `isDBOpen()` dicek sebelum `open()` agar tidak membuka ulang koneksi
   *    yang sudah terbuka.
   */
  function connectSqlite(pluginOverride) {
    var plugin = pluginOverride || getSqlitePlugin();
    var dbName = 'wifibilling';
    var createOpts = {
      database: dbName,
      encrypted: false,
      mode: 'no-encryption',
      version: 1,
      readonly: false,
    };

    return Promise.resolve()
      .then(function () {
        if (typeof plugin.checkConnectionsConsistency === 'function') {
          return plugin.checkConnectionsConsistency({ dbNames: [], openModes: [] })
            .catch(function () { return { result: false }; });
        }
        return { result: false };
      })
      .then(function () {
        // isConnection/retrieveConnection TIDAK ada di bridge native plugin v8 —
        // hanya di wrapper JS. Guard typeof + graceful degradation ke create.
        if (typeof plugin.isConnection === 'function') {
          return plugin.isConnection({ database: dbName, readonly: false })
            .catch(function () { return { result: false }; });
        }
        return { result: false };
      })
      .then(function (res) {
        if (res && res.result && typeof plugin.retrieveConnection === 'function') {
          return plugin.retrieveConnection({ database: dbName, readonly: false })
            .catch(function () { return null; });
        }
        return null;
      })
      .then(function (existing) {
        if (existing) return existing;
        return plugin.createConnection(createOpts)
          .catch(function (err) {
            var msg = String((err && (err.message || err)) || '');
            if (/already exists/i.test(msg)) {
              return plugin.closeConnection({ database: dbName, readonly: false })
                .catch(function () {})
                .then(function () {
                  return plugin.createConnection(createOpts);
                });
            }
            throw err;
          });
      })
      .then(function () {
        return makeSqliteConnection(plugin, dbName);
      })
      .then(function (conn) {
        return conn.isDBOpen().then(function (r) {
          if (r && r.result) return conn;
          return conn.open().then(function () { return conn; });
        });
      })
      .then(function (conn) {
        var store = new SqliteStore(conn);
        return store._ensureSchema().then(function () { return store; });
      });
  }

  var sqliteConnPromise = null;
  var localStore = null;

  function isNative() {
    return typeof window !== 'undefined' && !!window.Capacitor && !!window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  }

  function initDatabase() {
    if (isNative()) {
      if (!sqliteConnPromise) {
        sqliteConnPromise = connectSqlite();
      }
      return sqliteConnPromise;
    }
    if (!localStore) {
      localStore = new LocalStore(root.localStorage);
    }
    return Promise.resolve(localStore);
  }

  function ready(now) {
    return initDatabase()
      .then(function (store) { return seedIfEmpty(store, now).then(function () { return store; }); })
      .then(function (store) { return applyBillingReset(store, now).then(function () { return store; }); });
  }

  function api(store) { // helper: resolve store then pass to fn
    return function (fn) {
      return function () {
        var args = Array.prototype.slice.call(arguments);
        return initDatabase().then(function (st) { return fn.apply(null, [st].concat(args)); });
      };
    };
  }

  var KasirDB = {
    SEED_PACKAGES: SEED_PACKAGES,
    SEED_SETTINGS: SEED_SETTINGS,
    isNative: isNative,
    ready: ready,
    getSettings: function () { return initDatabase().then(function (s) { return s.get('isp_settings', 1); }); },
    saveSettings: function (data) { return initDatabase().then(function (s) { return saveSettings(s, data); }); },
    getPackages: function () { return initDatabase().then(function (s) { return s.all('packages'); }); },
    savePackage: function (data) { return initDatabase().then(function (s) { return savePackage(s, data); }); },
    updatePackage: function (id, data) { return initDatabase().then(function (s) { return updatePackage(s, id, data); }); },
    deletePackage: function (id) { return initDatabase().then(function (s) { return deletePackage(s, id); }); },
    getCustomers: function () { return initDatabase().then(function (s) { return s.all('customers'); }); },
    saveCustomer: function (data) { return initDatabase().then(function (s) { return saveCustomer(s, data); }); },
    updateCustomer: function (id, data) { return initDatabase().then(function (s) { return updateCustomer(s, id, data); }); },
    deleteCustomer: function (id) { return initDatabase().then(function (s) { return deleteCustomer(s, id); }); },
    getPayments: function () { return initDatabase().then(function (s) { return s.all('payments'); }); },
    recordPayment: function (data) { return initDatabase().then(function (s) { return recordPayment(s, data); }); },
    exportBackup: function () { return initDatabase().then(function (s) { return exportBackup(s); }); },
    restoreBackup: function (data) { return initDatabase().then(function (s) { return restoreBackup(s, data); }); },
    applyBillingReset: function () { return initDatabase().then(function (s) { return applyBillingReset(s); }); },
    // expose for low-level use / tests
    _store: function () { return initDatabase(); },
    LocalStore: LocalStore,
    SqliteStore: SqliteStore,
  };

  root.KasirDB = KasirDB;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      LocalStore: LocalStore,
      SqliteStore: SqliteStore,
      SEED_PACKAGES: SEED_PACKAGES,
      SEED_SETTINGS: SEED_SETTINGS,
      seedIfEmpty: seedIfEmpty,
      saveCustomer: saveCustomer,
      updateCustomer: updateCustomer,
      deleteCustomer: deleteCustomer,
      savePackage: savePackage,
      updatePackage: updatePackage,
      deletePackage: deletePackage,
      saveSettings: saveSettings,
      recordPayment: recordPayment,
      exportBackup: exportBackup,
      restoreBackup: restoreBackup,
      applyBillingReset: applyBillingReset,
      makeSqliteConnection: makeSqliteConnection,
      connectSqlite: connectSqlite,
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
