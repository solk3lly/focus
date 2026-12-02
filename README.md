# Focus

Focus mencatat waktu belajar per mata pelajaran, menyimpan sesi dan rencana belajar, serta memutar audio latar. Timer, Studio, Calendar, Stats, dan Progress memakai satu timer belajar dan satu pemutar audio. Audio tetap berjalan saat Anda berpindah halaman.

## Jalankan proyek

Gunakan Node.js 22.12 atau lebih baru. Jalankan perintah ini dari folder repo.

```sh
node server.mjs
```

Buka [Focus](http://127.0.0.1:4327/). Server hanya mendengarkan pada `127.0.0.1`. Variabel `PORT` menerima bilangan bulat 0 hingga 65535. Nilai 0 memilih port sementara yang ditampilkan saat server mulai.

Focus tidak memerlukan paket npm saat dijalankan. Font, ikon SVG, dan aset browser tersedia di repo. Suara Brown, Pink, dan White noise tetap tersedia tanpa koleksi audio lokal. Browser tidak memutar audio sampai Anda menekan Play atau menerapkan routine yang mengaktifkan audio.

Server membaca `.env` di root repo saat mulai. Variabel lingkungan yang sudah disetel tetap memiliki prioritas. `STUDY_ENV_FILE` dapat menunjuk berkas konfigurasi lain. Skrip impor membaca berkas yang sama menggunakan parser Node.js; token tidak perlu disalin ke terminal atau chat. Berkas `.env` tidak dilacak Git.

## Simpan data belajar

Tanpa konfigurasi GitHub atau berkas lokal, server menyimpan riwayat belajar dalam memori. Riwayat tersebut hilang saat server berhenti. Untuk menyimpan riwayat dan tanda terima impor pada komputer ini, tambahkan `STUDY_LOCAL_PATH=.focus/progress.json` ke `.env`. Gunakan satu proses server untuk berkas itu. Penyimpanan lokal menulis secara atomik dan mempertahankan scope data setelah restart. Folder `.focus/` diabaikan Git; cadangkan folder ini bila pindah komputer.

Pengaturan tampilan, preferensi audio, dan draft timer disimpan di browser bila penyimpanan tersedia. Draft timer mengikuti scope data server dan bukan cadangan riwayat belajar.

Penyimpanan browser mengikuti origin, termasuk host dan port. `localhost` dan `127.0.0.1`, atau dua port berbeda, memiliki penyimpanan terpisah. Focus membaca pengaturan browser lama tanpa menghapus kunci asalnya.

Untuk menyimpan riwayat di GitHub, setel `STUDY_GITHUB_REPO` dengan format `owner/repo` dan `STUDY_GITHUB_TOKEN`. Alias `UTBK_GITHUB_REPO` dan `UTBK_GITHUB_TOKEN` tetap didukung. Variabel `STUDY_*` memiliki prioritas. Server membaca dan memperbarui `data/progress.json` pada branch `main` dengan pemeriksaan versi commit. Token tetap berada di server.

Setel `STUDY_OWNER_TOKEN` untuk akses pengelolaan data GitHub dan `STUDY_IMPORT_TOKEN` untuk impor bukti. Kedua token harus berbeda. Token impor tidak dapat mengarsipkan, memulihkan, atau menghapus mata pelajaran. Arsip dan pemulihan memerlukan konfirmasi sekali pakai. Penghapusan permanen juga memerlukan pengetikan nama mata pelajaran dan centang persetujuan.

## Tambahkan audio

Baca [panduan audio Focus](audio/README.md). Lokasi katalog utama adalah `audio/catalog.json`. Saat katalog terpilih ada, server hanya menyediakan trek dalam katalog. Katalog kosong, rusak, atau tidak terbaca tetap menutup akses ke berkas di luar daftar.

`FOCUS_AUDIO_ROOT` mengatur folder koleksi. `UNDERTONE_AUDIO_ROOT` tetap menjadi fallback. Katalog dan media lokal diabaikan oleh Git. Salin keduanya secara terpisah bila pindah komputer. Jangan menambahkan lokasi privat ke dokumentasi atau commit.

Katalog lama di `undertone/audio/catalog.json` tetap menjadi fallback bila katalog utama belum ada. Migrasi lokal menyalin katalog tanpa menulis ulang path atau mengubah sumbernya. Folder media lama dapat tetap ada walaupun aplikasi lama sudah dihapus.

## Import study progress

The [progress skill](skills/progress/SKILL.md) records study practice and assessments in any subject from original photos or screenshots, including coursework, UTBK/SNBT, AI-graded worksheets, LMS quizzes, and score-only work. Open **Import guide** in Focus to build an English prompt with subject, screenshot label, activity, event date, and scope; copy it into your assistant chat with the original image.

Run the server with `STUDY_IMPORT_TOKEN` and Tesseract when using evidence import. `STUDY_OCR_LANG` defaults to `ind+eng`. Check `tesseract --version` and `tesseract --list-langs`; both `ind` and `eng` must be available.

For a new local configuration, this command creates a private `.env` with a random import token and persistent local storage. It refuses to overwrite an existing `.env`. Then run `node server.mjs`.

```sh
node --input-type=module <<'JS'
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
writeFileSync('.env', `STUDY_IMPORT_TOKEN=${randomBytes(32).toString('hex')}\nSTUDY_LOCAL_PATH=.focus/progress.json\n`, {flag: 'wx', mode: 0o600});
JS
```

Each imported result must match at least one clean assessment metric in its own OCR result block. The assistant asks about missing or unreadable details in one grouped clarification. Confirmed supplements carry visible server-generated provenance; they cannot override clean OCR observations. Unknown values stay `null`, and score-only assessments need no invented answer counts. `total` includes blanks; `completed` means attempted questions excluding blanks. XP, levels, badges, streaks, and drill ratings are ignored.

Eligible user-supplied fields use `supplements`. A printed heading mapped to another course uses `evidenceLabel`; estimated/calculated elapsed time uses `durationApproximate`. Details distinguish OCR, user-reported, and derived values. A different estimate, date, or title cannot force a near-duplicate to save. Identical images remain `duplicate` without amending old records. See the [request schema and status reference](skills/progress/references/import-integrity.md).

The canonical client is `skills/progress/scripts/import_proof.py`; the old skill path has been removed. Its default endpoint remains `http://127.0.0.1:4327/api/import`, with `STUDY_IMPORT_URL` selecting another local port. Server and client share `.env` configuration. No token is needed in the copied prompt or chat. The service returns an upload code, status, created subjects, and local storage confirmation or a GitHub commit link. Raw images, raw OCR text, and tokens are not written as progress data.

A web-only assistant without local access can prepare a draft labeled **not saved; not server-verified**. A local agent must submit the original image; a generated local reference is not a save receipt.

## Buka proyek di komputer lain

Clone repo privat dengan akun GitHub yang memiliki akses, lalu buka folder `focus` di editor Anda.

```sh
git clone https://github.com/solk3lly/focus.git
cd focus
node server.mjs
```

Buka [Focus](http://127.0.0.1:4327/). Konfigurasi ulang variabel server bila diperlukan, lalu pindahkan koleksi audio secara terpisah sesuai panduan audio.
