# Panduan Tesseract OCR offline

Gunakan panduan ini untuk membaca bukti hasil belajar saat situs dokumentasi tidak dapat dibuka. [Manual CLI resmi Tesseract 5.5.4](tesseract-5.5.4/tesseract.1.asc) tersedia dalam format AsciiDoc yang bisa dibaca sebagai teks. Manual asli diambil tanpa perubahan dari commit `7e548e6eff172f38f97664afe7f7ce40db36c8d6` dan disertai [lisensi Apache 2.0](tesseract-5.5.4/LICENSE). [Sumber manual](https://github.com/tesseract-ocr/tesseract/blob/7e548e6eff172f38f97664afe7f7ce40db36c8d6/doc/tesseract.1.asc)

## Periksa mesin dan data bahasa

```sh
tesseract --version
tesseract --list-langs
```

Gunakan `ind` untuk bahasa Indonesia dan `eng` untuk bahasa Inggris. Periksa bahwa `ind` dan `eng` tersedia di lingkungan OCR sebelum menjalankan `-l ind+eng`. Jika model berada di lokasi khusus, arahkan `--tessdata-dir` ke direktori yang memuat berkas `.traineddata`. Keluarga `tessdata_fast` dan `tessdata_best` memakai mesin LSTM (`--oem 1`). [Data bahasa resmi](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Data-Files.md) · [Daftar kode bahasa](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Data-Files-in-different-versions.md)

## Baca screenshot dan cocokkan posisinya

```sh
tesseract "$evidence_path" stdout --oem 1 -l ind+eng --psm 11 tsv
```

Tetapkan `evidence_path` dari lampiran yang sudah diterima. `stdout` mengirim hasil ke keluaran proses. Mode `11` mencari teks yang tersebar. Urutan baris keluarannya dapat berbeda dari urutan visual. Keluaran TSV memuat teks, koordinat `left`, `top`, `width`, `height`, dan nilai `conf`. Pakai koordinat untuk mencocokkan angka dengan label pada kartu yang sama. Gunakan `conf` untuk menentukan bagian yang perlu ditinjau ulang. [Penggunaan CLI dan TSV](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Command-Line-Usage.md#tsv-output)

## Baca ulang angka atau durasi yang meragukan

Fokuskan pembacaan pada area kecil yang memuat label dan angka. Mode `6` membaca satu blok teks dan mode `7` membaca satu baris. Membesarkan potongan kecil, menambah sedikit margin, atau memperbaiki kontras dapat membantu. Pertahankan gambar asli untuk mencocokkan posisi dan membedakan durasi dari jam ponsel. Jika digit masih meragukan, tahan angka tersebut. [Segmentasi dan kualitas gambar](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/ImproveQuality.md#page-segmentation-method)

Rangkuman panduan web di atas diekstrak dari dokumentasi resmi `tessdoc` pada commit `b2d57fcf3dcce5cb53743562c35a9aaeeb57d918`. Salinan ini berisi dokumentasi. Eksekusi OCR memerlukan Tesseract dan data bahasanya di lingkungan yang menjalankan OCR.
