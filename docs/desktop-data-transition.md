# Peralihan data Focus Desktop · 20 Desember 2026

**Keputusan saat ini: pertahankan kedua website.** Pengujian menggunakan akun dan folder sintetis. Penggabungan kode, migrasi data sebenarnya, pengalihan penulisan, rilis dan penghentian layanan masing-masing memerlukan izin. Lihat [laporan pengujian](../TEST_REPORT-2026-12-20-pondasi-akhir.md) dan [kriteria Task 2](superpowers/plans/2026-12-20-focus-desktop-dot-dash.md#tugas-2--pondasi-akhir).

## 1. Inventaris dan cadangan

1. Catat versi aplikasi, revisi ekspor, waktu snapshot, akun, ID workspace dan hitungan dari sumber: catatan aktif, Trash, favorit, versi, folder, tautan dan byte. Kumpulkan seluruh halaman ekspor, semua isi HTML dan semua bagian multipart. Ekspor data prototipe browser secara terpisah. Jangan masukkan kredensial, token atau data pribadi lain yang tidak diperlukan ke snapshot.
2. **Profil:** ekspor JSON melalui Settings. Simpan salinan profil aktif sebelumnya. Saat memulihkan, tinjau pratinjau, kunci yang dilewati, zona waktu, batas hari, pintasan dan status penerapan data belajar. Berikan ulang izin folder dan portal di perangkat tujuan.
3. **Folder:** setelah semua penyimpanan selesai, salin seluruh workspace termasuk `Attachments/`, `.dotdash-trash/`, `Daily Notes/`, `Templates/`, `.archive/` dan `.dotdash-library.json` bila ada. Cadangkan direktori data lokal aplikasi `notes/` secara privat untuk draf, versi, jurnal dan pin terbaru. Metadata lokal terikat jalur dan perangkat. Pada perangkat atau jalur baru, buka ulang folder, tinjau pin dan pasangkan akun secara eksplisit. Biarkan aplikasi membangun ulang indeks RAM.
4. **PostgreSQL:** dari konfigurasi yang disetujui, bandingkan host/socket, port, nama database, identitas klaster dan OID database kedua aplikasi sebelum menyalin. Dengan akses administrator yang sesuai, gunakan `SELECT system_identifier FROM pg_control_system()` dan `SELECT current_database(), oid, current_setting('port') FROM pg_database WHERE datname=current_database()`. Periksa juga lokasi fisik klaster jika berasal dari salinan. Untuk database yang sama, gunakan satu salinan dan hindari impor ulang sesi. Untuk database berbeda, cocokkan akun serta ID transaksi pada salinan terpisah; selesaikan setiap konflik sebelum penggabungan.

Kode web (`src/server/postgres.mjs`) dan desktop (`src-tauri/src/database.rs`, `main.rs`) sama-sama menggunakan `~/.local/share/focus-web`, port `55482`, dan `focus_web` secara default. `HOME` serta `FOCUS_DATABASE` dapat berbeda. Identitas instalasi aktual belum diperiksa. Basis data utama tidak diakses dalam uji ini.

## 2. Konversi offline Dot & Dash

`scripts/migrate-dot-dash.mjs` dijalankan dari checkout dengan dependensi pengembangan `src-tauri/notes-ui` tersedia. Utilitas membaca JSON hasil ekspor yang disediakan pemilik. Ia tidak menghubungi server sumber. Contoh format masukan minimal:

```json
{
  "workspaces": [{
    "owner": "account1", "id": "workspace1", "folders": ["Physics"],
    "counts": {"all": 1, "trash": 0, "fav": 0},
    "notes": [{"id":"n1","title":"Force","folder":"Physics","html":"<p>F = ma</p>","tags":["science"],"pin":true}],
    "versions": [], "parts": {}
  }]
}
```

- Gunakan ID asli. `counts.all` menghitung catatan aktif. Isi `parts` milik setiap workspace adalah peta SHA-256 heksadesimal ke teks UTF-8. Untuk multipart, sertakan `parts: {chunks: [...], bytes: N}` di catatan atau versi dengan urutan dan pengulangan asli. Sertakan `sha256` isi gabungan bila tersedia. Untuk HTML, sertakan `htmlSha`/`html_sha` bila tersedia. Versi memakai `noteId`, `note_id` atau `id` dari ekspor lama. `trash`, `pin` dan `fav` adalah boolean.
- Simpan snapshot dan hasil dalam direktori privat pada disk lokal, tanpa penulis lain. Gunakan direktori staging baru di luar folder pengguna. Jalankan dari akar repositori, dengan variabel jalur yang sudah ditentukan secara eksplisit.

```sh
node scripts/migrate-dot-dash.mjs "$SNAPSHOT"
node scripts/migrate-dot-dash.mjs "$SNAPSHOT" --stage "$STAGE"
node scripts/migrate-dot-dash.mjs "$SNAPSHOT" --verify "$STAGE"
```

Perintah pertama hanya menghitung rencana. Tinjau `paths`, `warnings`, `failures`, `relations`, `directories` dan `files`. Hentikan proses jika ada kegagalan. Jalankan `--stage` hanya setelah disetujui. Bila proses terinterupsi, gunakan `--resume "$STAGE"` dengan snapshot dan versi konverter yang sama. File yang berbeda atau manifest yang berubah harus diperiksa. Jangan hapus atau timpa salinan yang berbeda untuk memaksa hasil lulus.

Konverter menahan catatan di atas 16 MiB karena editor desktop hanya dapat menampilkan pratinjau terbatas untuk ukuran tersebut. Pertahankan sumber asli. Tentukan penanganan dokumen besar secara terpisah dengan pemilik sebelum mencoba kembali.

Arsip asli disimpan per akun/workspace di `.archive/`, termasuk metadata, HTML, teks multipart dan versi. HTML asli dapat berisi konten aktif; perlakukan sebagai data dan periksa dengan penampil teks. Tinjau format yang berubah, tag multipart, tautan literal, target di Trash dan media yang belum tersedia secara lokal. Bandingkan jumlah dan ukuran terhadap inventaris sumber independen. Verifikasi checksum arsip, tujuan tautan dua arah, sampel tabel, rumus, gambar dan versi. Hitungan yang tidak disertakan oleh sumber perlu diperiksa secara terpisah.

Jalankan `--verify` lagi pada salinan hasil pemulihan sebelum membuka atau mengeditnya. File tambahan atau hasil suntingan membuatnya berbeda dari manifest. Simpan staging sebagai arsip privat. Untuk setiap akun, berikan hanya salinan subfolder `<owner>/<workspace>` yang sesuai. Jangan membuka akar staging sebagai satu workspace.

## 3. Pemulihan dan peralihan

- Gunakan `pg_dump -Fc` dari sumber yang sudah diidentifikasi, verifikasi `pg_restore --list`, lalu pulihkan hanya arsip tepercaya ke database kosong terisolasi dengan peran dan ekstensi yang sesuai. Gunakan `pg_restore --single-transaction --exit-on-error` dengan host, port dan target eksplisit. Periksa akun, checksum migrasi, sesi, relasi topik, mastery, durasi harian serta posisi Reader. Simpan dump dan catatan pemeriksaan secara privat.
- Uji otomatis `bash tests/notes-restore.sh "$TESTBIN"` menggunakan executable tes Rust, `HOME` sementara, PostgreSQL lokal khusus uji tanpa TCP dan keyring sementara. Hasil 20 Desember: satu akun terhubung ke sesi `session`, topik `sets`, mastery `practicing`, 60 detik dan Reader `sets/p1` pada 0,5. Hasil sebelum dan sesudah pemulihan identik. Klaster uji sudah dihentikan. Uji migrasi dua akun, pemulihan salinan folder dan profil portabel lulus.
- Rekonsiliasi tambahan dua akun menghasilkan enam catatan termasuk dua di Trash, dua versi, enam relasi, 16 direktori dan 22 file berjumlah 1.624 byte di luar manifest. Staging dan salinan pemulihan lulus tanpa peringatan atau kegagalan. Sampel `Demo.md` menunjuk ke `Demo%202.md` dan dua bagian berulang masing-masing mengarah kembali ke `Demo.md`.
- Sebelum penggabungan, tinjau perubahan lokal beserta file baru, ulangi tes pada build yang akan digunakan dan selesaikan QA desktop tanpa server web. Beri waktu penghentian penulisan yang disepakati. Setelah antrean kosong, ambil backup terakhir, ekspor kembali ke staging baru, rekonsiliasi perubahan sejak snapshot awal, dan ulangi pemulihan serta tes alur lengkap. Pastikan satu penulis aktif untuk setiap sumber.
- **Bila ada selisih:** hentikan peralihan. Pertahankan sumber lama dan semua snapshot. Jika desktop telah menerima perubahan, hentikan dulu penulisannya dan arsipkan perubahan itu untuk rekonsiliasi. Kembalikan versi aplikasi dan profil yang cocok dengan skema, pilih salinan database yang telah divalidasi, lalu aktifkan kembali penulisan lama setelah persetujuan. Jangan menurunkan skema atau memulihkan dump langsung di atas data aktif.

| Keputusan pemilik | Syarat sebelum menyetujui |
|---|---|
| Hentikan Dot & Dash web | Inventaris tiap workspace aktual cocok, setiap peringatan dikaji, versi dan lampiran dapat dipulihkan, editor dan ekspor PDF teruji dalam aplikasi baru. |
| Hentikan Focus-Web | Identitas database telah dikonfirmasi, sesi dan data belajar utuh, login ulang serta Reader berfungsi lewat desktop tanpa server web. |

Pertahankan PostgreSQL lokal untuk Focus dan Odd Subject, cadangan privat serta kanal pembaruan desktop setelah kedua keputusan tersebut.
