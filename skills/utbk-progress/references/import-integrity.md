# Pemeriksaan bukti dan format impor

## Kirim satu gambar per permintaan

Jalankan skrip dari folder skill menggunakan token impor (`STUDY_IMPORT_TOKEN`) yang terpisah dari token pemilik website (`STUDY_OWNER_TOKEN`). Token impor hanya dapat mengirim bukti progres dan mengekspansi mata pelajaran baru dari bukti sah; token impor tidak memiliki izin menghapus, mengarsipkan, atau mengaktifkan mata pelajaran.

```sh
python3 scripts/import_proof.py /path/to/evidence.png - <<'JSON'
[
  {"subject":"Penalaran Umum","correct":8,"wrong":2,"total":10,"date":"2026-11-24"}
]
JSON
```

Untuk retry internal terhadap kiriman yang sebelumnya berstatus **Belum terkonfirmasi**, kirim ulang dengan kode 16 karakter yang sama:

```sh
python3 scripts/import_proof.py --code A1bc2De3Fg4Hi5jk /path/to/evidence.png results.json
```

Secara bawaan skrip mengirim ke `http://127.0.0.1:4327/api/import`. Setel `STUDY_IMPORT_URL` bila port lokal berbeda. Antarmuka HTTP menerima JSON `{"image":"<base64 file asli>","items":[...],"code":"<opsional 16 karakter>"}` dengan header `Authorization: Bearer <token impor>`. Format gambar yang didukung adalah PNG, JPEG, atau WebP dengan batas 8 MB. Sertakan 1 hingga 20 hasil yang terlihat pada gambar tersebut.

Setiap hasil wajib memiliki `subject` berisi nama subtes UTBK dari [daftar skill](../SKILL.md) sepanjang 1–100 karakter. Sertakan minimal satu metrik terukur dari `correct`, `wrong`, `blank`, `total`, `completed`, atau `score`. Kunci `scoreMax`, `durationSeconds`, `title`, dan `date` (`YYYY-MM-DD`) bersifat opsional. Untuk persentase seperti `80%`, kirim `score: 80` dan `scoreMax: 100`. Layanan mencocokkan tanggal pada OCR dalam format ISO (`2026-11-24`), DMY (`24/11/2026`), maupun nama bulan Indonesia/Inggris (`24 Nov 2026`). Durasi harus memiliki label durasi/waktu pengerjaan yang terbaca.

## Status respons layanan

| Status | Arti dan tindakan |
| --- | --- |
| `saved` | Hasil dan mata pelajaran baru (`createdSubjects`, bila ada) telah disimpan. Laporkan kode unggahan, mata pelajaran baru yang ditambahkan, serta tautan commit bila tersedia. |
| `duplicate` | Hash SHA-256 gambar cocok dengan bukti yang sudah tercatat. Laporkan kode unggahan baru dan status **Sudah tercatat** tanpa menambah statistik. |
| `review` | Mata pelajaran sedang diarsipkan (butuh pengaktifan kembali oleh pemilik dengan persetujuan di website) atau hasil sangat mirip dengan catatan lama. Minta tindakan pemilik atau bukti pembeda tanpa mengubah data. |
| `needs-evidence` | Layanan belum bisa mencocokkan nama mata pelajaran, angka capaian, atau format file. Jelaskan bagian yang perlu diperjelas. |
| `unconfirmed` | OCR atau penyimpanan belum bisa dikonfirmasi. Laporkan kode dan statusnya; gunakan `--code` yang sama bila mengulang secara internal. |

Layanan menghitung SHA-256 atas byte file asli, membaca ulang teks dengan Tesseract, memverifikasi kesesuaian nama mata pelajaran dan angka metrik, lalu menulis data terstruktur ke GitHub `main` memakai `expectedHeadOid` (CAS). Gambar mentah, teks OCR mentah, dan token tidak pernah masuk ke GitHub. [NIST Secure Hash Standard](https://csrc.nist.gov/pubs/fips/180-4/upd1/final) · [GitHub createCommitOnBranch](https://docs.github.com/en/graphql/reference/commits#createcommitonbranch)
