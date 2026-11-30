# FocusRoom + Undertone

FocusRoom mencatat sesi belajar dan menampilkan rencana belajar. Desk Studio memakai Undertone untuk memutar audio latar saat sesi berjalan.

## Jalankan proyek

Pasang Node.js 22.12 atau lebih baru. Dari folder repo, jalankan `node website/server.mjs`, lalu buka [FocusRoom](http://127.0.0.1:4327/).

Source kedua aplikasi ada di repo. Koleksi audio dan `undertone/audio/catalog.json` tersimpan lokal. Untuk memakai koleksi yang sama di komputer lain, salin katalog dan file audio secara terpisah. Atur `UNDERTONE_AUDIO_ROOT` ke folder audio sebelum menjalankan server. Timer dan suara latar bawaan tetap tersedia pada clone baru. [Panduan koleksi Undertone](undertone/audio/README.md)

Jalankan `node --test` dari folder repo untuk menguji kedua aplikasi.

## Hubungkan Codex di Windows 11

1. Buka PowerShell. Clone repo privat dengan akun GitHub yang punya akses.

   ```powershell
   git clone https://github.com/solk3lly/focusroom-undertone.git
   cd focusroom-undertone
   node scripts/setup-concord.mjs --link
   ```

2. Selesaikan login di browser dengan akun Concord yang sudah dipakai di Ubuntu. Setelah kembali ke PowerShell, cari status `Machine: linked` atau status yang mengonfirmasi mesin tertaut.
3. Buka folder `focusroom-undertone` di aplikasi Codex Windows dan pakai akun ChatGPT B yang sudah login. Percayai folder proyek jika aplikasi memintanya. Jika Anda ingin menerima pesan otomatis, tinjau tiga hook Concord melalui `/hooks` di Codex CLI.
4. Minta Codex B mendaftar ke Concord dan melaporkan ID agent-nya. Dari Codex A, kirim pesan uji ke ID itu dan minta B membalas `CONCORD_OK`.
5. Jika pesan masih berstatus `sent`, minta Codex B mengambil pesan dari terminal proyek dengan perintah berikut. Ganti `ID_CODEX_B` dengan ID sesi B yang dilaporkan Concord, lalu minta B membalas pesan tersebut.

   ```powershell
   concord.cmd inbox drain --agent ID_CODEX_B --provider codex
   ```

Gunakan branch terpisah untuk tiap pekerjaan. Kirim nama branch atau hash commit melalui Concord ketika menyerahkan pekerjaan.
