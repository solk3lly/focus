# Offline Tesseract OCR guide

Use this guide to inspect original result images when online documentation is unavailable. The unchanged [Tesseract 5.5.4 CLI manual](tesseract-5.5.4/tesseract.1.asc) is bundled with its [Apache 2.0 license](tesseract-5.5.4/LICENSE), from source commit `7e548e6eff172f38f97664afe7f7ce40db36c8d6` ([original manual](https://github.com/tesseract-ocr/tesseract/blob/7e548e6eff172f38f97664afe7f7ce40db36c8d6/doc/tesseract.1.asc)). The bundled manual is documentation, not an OCR executable.

## Check executable and languages

```sh
tesseract --version
tesseract --list-langs
```

Both `ind` (Indonesian) and `eng` (English) must be available before using `-l ind+eng`. Custom language models can be selected with `--tessdata-dir`; `tessdata_fast` and `tessdata_best` use the LSTM engine (`--oem 1`). See the pinned [language-data guide](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Data-Files.md) and [language codes](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Data-Files-in-different-versions.md).

## Inspect text and layout

Set `evidence_path` to the original attachment already supplied by the user:

```sh
tesseract "$evidence_path" stdout --oem 1 -l ind+eng --psm 11 tsv
```

PSM 11 finds sparse text; output order may differ from visual reading order. TSV includes text, bounding boxes (`left`, `top`, `width`, `height`), and `conf`. Associate each number with the label in the same result card. Confidence alone does not establish correctness. See [CLI and TSV usage](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/Command-Line-Usage.md#tsv-output).

## Resolve unclear fields

Inspect a small region containing the label and value. PSM 6 reads a block; PSM 7 reads one line. Enlarging a small region, adding margin, or adjusting contrast may help inspection. Preserve the original image for the import request and hash; do not replace it with a reconstruction. Distinguish elapsed session time from phone clocks, remaining/average time, and individual-question times. See [segmentation and image quality](https://github.com/tesseract-ocr/tessdoc/blob/b2d57fcf3dcce5cb53743562c35a9aaeeb57d918/ImproveQuality.md#page-segmentation-method).

If an individual field remains unreadable, ask the user in the grouped clarification. The import service may accept an eligible explicit supplement as `user-reported`, but every result still requires a separate clean OCR metric anchor. A wholly unreadable report needs clearer evidence. Do not introduce runtime preprocessing changes merely to inspect one image.
