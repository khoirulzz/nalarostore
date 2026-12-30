# Audit rilis Nalaro Store, 30 Desember 2026

## Ruang lingkup
Production saat audit: main f09c82c; halaman seller dibuka menggunakan sesi pemilik yang sudah tersedia. Semua navigasi diperiksa tanpa mengubah data toko, produk, pelanggan, pembayaran atau pengiriman. Pengujian perubahan menggunakan akun dan database dummy. Tidak ada pemesanan atau pengiriman uang sungguhan.

## Perubahan
- Seller: menu berkelompok, pemisahan desain/pengaturan, enam tema, inventaris, daftar/filter produk dan pesanan; indikator loading/error yang tidak keliru menampilkan kondisi kosong, perbaikan onboarding toko tambahan, pencegahan jeda toko tanpa konfirmasi, satuan penggunaan media dalam MB, navigasi mobile dan keterbacaan.
- Pembeli: pencarian dan reset filter, pemilihan varian, validasi kontak, penanganan SKU tidak aktif/habis dan metode pengiriman, konteks pratinjau, pemisahan "Pesan sekarang" dari keranjang.
- Admin: jumlah KPI akurat, keadaan loading/error/empty, konfirmasi pembayaran dengan toko dan nominal, peringatan penggantian paket/pilot, pengelolaan akses dan responsif.
- Inventory: 0–4 kelompok varian, kombinasi SKU maksimal 500, stok tiap SKU, validasi backend, kombinasi yang dikecualikan, data lama dipertahankan.
- GET/HEAD /health: query SELECT 1 tanpa informasi rahasia, no-store, HTTP 200 jika dapat dihubungi atau 503 jika gagal. /api/health tetap berfungsi sebagai pemeriksaan skema dan kesiapan. Probe koneksi tidak menjamin kebijakan suspend Aiven terhindari.

## Bukti yang sudah tersedia
- Integrasi inventory dan health, SHA 93f3b667a38fcbbd709024da8590504e1a531ca4, [GitHub Actions](https://github.com/khoirulzz/nalarostore/actions/runs/52731682269): 90 pengujian backend PostgreSQL 17 dan 24 tes Playwright lulus, termasuk alur transaksi dummy, enam tema, varian dan responsif. Ini basis integrasi, bukan bukti semua perubahan berikutnya sudah lulus.
- Pengujian seller lokal: pengaturan/pause cancel, loading/error billing, onboarding toko tambahan, serta 7 halaman pada 360, 768, dan 1440 px. Tidak ada overflow halaman. Screenshot digunakan untuk perapian drawer mobile dan baris persiapan.
- Health-only [PR #21](https://github.com/khoirulzz/nalarostore/pull/21): perubahan ringan tanpa migrasi skema.
- Pada saat audit, production /api/health merespons HTTP 200 dan schema version 7. Migrasi 0008–0010 masih belum diterapkan di production. Pengujian migrasi pada PostgreSQL 17 terpisah sudah lulus.
- Runner cloud mengalami kegagalan DNS langsung ke database maupun domain kontrol; keberhasilan Hyperdrive tidak membuktikan koneksi langsung runner tersedia. Jangan menjalankan DDL lewat endpoint publik.

## Gerbang sebelum production
1. Jalankan CI final atas commit gabungan ini dan pastikan kedua job berhasil. Preview Pages adalah frontend saja, bukan backend staging.
2. Verifikasi akses runner database dengan TLS dan CA yang benar. Ambil backup terenkripsi serta uji restore pada database terpisah. Periksa ledger migrasi dan kesehatan skema production.
3. Terapkan migrasi 0008–0010 melalui runner yang sah setelah persetujuan pemilik. Jangan menghapus data. Bandingkan jumlah produk, varian, stok/reservasi dan cek kesehatan.
4. Deploy Worker dan Pages dalam urutan yang kompatibel, uji kembali /api/health serta /health, login, katalog, pengaturan tema, varian, keranjang dan alur checkout dummy terisolasi. Jangan mengiklankan produk atau menjalankan pembayaran nyata saat pengujian.
5. Verifikasi admin role, pengiriman email transaksi, Google/Firebase, akses pelanggan, dan perangkat nyata sebelum pembukaan untuk toko baru.
