# FocusRoom + Undertone

FocusRoom mencatat sesi belajar dan menampilkan rencana belajar. Desk Studio memakai Undertone untuk memutar audio latar saat sesi berjalan.

## Jalankan proyek

Pasang Node.js 22.12 atau lebih baru. Dari folder repo, jalankan `node website/server.mjs`, lalu buka [FocusRoom](http://127.0.0.1:4327/).

Source kedua aplikasi ada di repo. Koleksi audio dan `undertone/audio/catalog.json` tersimpan lokal. Untuk memakai koleksi yang sama di komputer lain, salin katalog dan file audio secara terpisah. Atur `UNDERTONE_AUDIO_ROOT` ke folder audio sebelum menjalankan server. Timer dan suara latar bawaan tetap tersedia pada clone baru. [Panduan koleksi Undertone](undertone/audio/README.md)

Jalankan `node --test` dari folder repo untuk menguji kedua aplikasi.

## Buka proyek di komputer lain

1. Buka PowerShell. Clone repo privat dengan akun GitHub yang punya akses.

   ```powershell
   git clone https://github.com/solk3lly/focus.git
   cd focus
   ```

2. Buka folder `focus` di editor atau aplikasi Codex yang Anda gunakan.
3. Jalankan `node website/server.mjs`, lalu buka [FocusRoom](http://127.0.0.1:4327/).

Gunakan branch terpisah untuk tiap pekerjaan dan tinjau perubahan sebelum menggabungkannya.
