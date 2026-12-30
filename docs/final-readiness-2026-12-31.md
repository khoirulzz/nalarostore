# Pemeriksaan sebelum onboarding toko

Baseline production: 7df8376, skema database 10. Pemeriksaan baca-saja 31 Desember 2026:

- `/health` dan `/api/health` sehat, database terhubung, live checkout aktif.
- `/api/public/plans` mengembalikan daftar kosong. Promosi beranda bukan paket yang dapat dipesan.
- `/api/public/capabilities`: media uploads dan autentikasi tersedia; email notifikasi transaksi belum memiliki binding.
- Firebase project nalarostore (Spark) sudah mengizinkan domain nalaro.store. Template verifikasi dan reset berbahasa Indonesia, pengirim noreply@nalaro.digital, tetapi action handler masih menggunakan nalarostore.firebaseapp.com/__/auth/action. Handler bawaan tidak otomatis berarti pengiriman gagal.
- Tidak ada perubahan konfigurasi Firebase, DNS, billing, database, aktivasi layanan berbayar, pengiriman email sungguhan, atau pesanan nyata dalam audit ini.

## Sebelum menerima merchant berbayar

1. Buka admin katalog paket. Tetapkan harga bulanan/tahunan, batas jumlah produk dan pesanan, kapasitas media, serta publikasi Starter/Growth. Harga promosi Rp69.000/Rp129.000 per bulan belum menyatakan harga billing final. Pastikan nama/kode paket benar dan cek harga aktual di halaman langganan maupun beranda.
2. Tetapkan instruksi pembayaran, penerima/rekening, tenggat invoice, kebijakan perpanjangan, ketentuan program UMKM dan kontak dukungan. Pelanggan tidak boleh diminta membayar ke rekening yang belum dikonfirmasi. Uji dengan faktur contoh di staging, tidak dengan pembayaran nyata.
3. Verifikasi pengiriman Firebase Auth di kotak masuk alamat testing yang dikendalikan pemilik, ikuti tautan pada browser lain, coba tautan kedaluwarsa, reset, masuk kembali, logout dan pemisahan peran. URL action handler kustom `https://nalaro.store/auth/action` dapat dipertimbangkan setelah pengujian seluruh mode aksi email (termasuk pemulihan perubahan alamat akun), dan persetujuan untuk mengubah template global. Jangan mengubah proyek Firebase atau authDomain hanya untuk mengganti tampilan tautan.
4. Email transaksi berbeda dari Firebase Auth. Cloudflare Workers Free saat ini hanya mengizinkan email ke alamat penerima terverifikasi; pengiriman ke alamat pelanggan umum membutuhkan Workers Paid. Alternatif penyedia transaksi harus ditetapkan pemilik. Sebelum mengaktifkan binding, verifikasi domain pengirim, SPF/DKIM/DMARC, kebijakan biaya, dan antrean lama agar tidak mengirim pesan usang sekaligus. Jangan mengubah MX yang sudah digunakan.
5. Uji di Android fisik: instal APK 26.0.1.1 yang sudah ditandatangani; login, tambah draf, putus jaringan, pulihkan koneksi, uji pencarian, stok dan pesanan contoh. Jangan gunakan toko/pesanan sungguhan untuk tes destruktif. Tanda tangan APK baru berbeda dengan rilis lama; cadangkan draf sebelum uninstall jika diperlukan.

Referensi:
- https://firebase.google.com/docs/auth/custom-email-handler
- https://firebase.google.com/docs/auth/web/passing-state-in-email-actions
- https://developers.cloudflare.com/email-service/platform/pricing/
