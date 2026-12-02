# Evidence import contract

## Local client and endpoint

Start Focus from the repository root using `node server.mjs`. From this skill's folder:

```sh
python3 scripts/import_proof.py /path/to/original.png results.json
python3 scripts/import_proof.py --code A1bc2De3Fg4Hi5jk /path/to/original.png results.json
```

`results.json` is a nonempty JSON array. Use `-` instead of the JSON path to read stdin. Submit one original image per request; never reconstruct an image from extracted text. The script uses `http://127.0.0.1:4327/api/import` by default. `STUDY_IMPORT_URL` can select another local port. Remote destinations and redirects are rejected.

Server and client read the repository's private `.env`, or `STUDY_ENV_FILE`, with existing environment variables taking precedence. The client uses Node.js's environment parser. `STUDY_IMPORT_TOKEN` supplies import authorization and must differ from `STUDY_OWNER_TOKEN`; do not expose either token in chat, prompts, logs, or committed files.

HTTP body: `{"image":"<base64 original bytes>","items":[...],"code":"<optional upload code>"}`, with JSON content type and bearer import authorization. Images must be PNG, JPEG, or WebP, no larger than 8 MB. Include 1 to 20 items. A code is 16 ASCII letters/digits containing uppercase, lowercase, and a digit. Reuse the same code for an internal retry after an unconfirmed response.

## Item fields

| Field | Meaning |
| --- | --- |
| `subject` | Required canonical Focus course/subtest name, 1 to 100 characters; arbitrary study subjects are supported. |
| `correct`, `wrong`, `blank` | Nonnegative integer answer counts; absent/unknown values stay `null`. |
| `total` | All questions, including blanks; never substitute an attempted count. |
| `completed` | Attempted questions, excluding blanks. |
| `score`, `scoreMax` | Assessment score and optional scale. Percentages use `scoreMax: 100`; points are not answer counts. Both are OCR-only. |
| `durationSeconds` | Elapsed session seconds, or a user-confirmed estimate; optional. |
| `date` | Event date `YYYY-MM-DD`; optional. Relative dates are not resolved automatically. |
| `title` | Printed activity title, or an explicitly supplemented user title; otherwise `Practice result`. |
| `evidenceLabel` | Optional printed heading, 1 to 100 characters, anchoring a result mapped to a differently named Focus subject. |
| `supplements` | Unique field names explicitly supplied/confirmed by the user: `subject`, `durationSeconds`, `total`, `completed`, `correct`, `wrong`, `blank`, `date`, `title`. |
| `durationApproximate` | `true` only for a non-null, supplemented estimated/calculated elapsed duration. |

Do not send `provenance` or `derivedFrom` as assertions of verification. The server constructs them after inspecting OCR. `supplements` records agent-reported user confirmation; it is not independent browser-side proof that the user approved each field.

Example: an original screenshot shows `Quiz Chapter 3`, `Correct: 8 / 10`, and a cropped duration. The user has confirmed Mathematics, 2 wrong, 0 blank, approximately 15 minutes, the event date, and the activity title:

```json
[
  {
    "subject": "Mathematics",
    "evidenceLabel": "Quiz Chapter 3",
    "correct": 8,
    "wrong": 2,
    "blank": 0,
    "total": 10,
    "completed": null,
    "durationSeconds": 900,
    "durationApproximate": true,
    "date": "2026-12-01",
    "title": "AI-graded PDF practice",
    "supplements": ["subject", "wrong", "blank", "durationSeconds", "date", "title"]
  }
]
```

Only include those supplements after the required clarification. For a confirmed score-only assessment, leave all answer-count fields `null` and use the printed score/scale as the OCR anchor.

## Verification and arithmetic

The server inspects each field in the corresponding result block:

| OCR state | Unsupplemented value | Explicit supplement |
| --- | --- | --- |
| `observed` | Exact clean OCR match is recorded as `ocr`. | An exact clean match still remains `ocr`. |
| `absent` | A submitted unsupported metric/duration is rejected. | Accepted as `user-reported` if eligible. |
| `ambiguous` | Unreadable/cropped value is rejected. | Accepted as `user-reported` after user clarification. |
| `conflicting` | Reject a contradictory supplied value. | Reject; supplements cannot replace clean OCR observations. |

Every item still requires at least one clean OCR-observed assessment metric in its own block. A wholly unreadable image or gamification-only image fails. Common labels include `Correct` / `Benar`, `Wrong` / `Salah`, `Unanswered` / `Kosong`, `Score` / `Skor` / `Akurasi`. XP/EXP, bonus points for gamification, levels, streaks, badges, and drill ratings cannot anchor an assessment. Existing SainsIn/UTBK aliases remain supported.

OCR-verified elapsed time can be `MM:SS`, `HH:MM:SS`, or human units such as `1 mnt 12 dtk`. A unit duration in a recognized session-summary layout may also verify. Do not substitute remaining/average time, phone clocks, or individual-question durations. A user-confirmed calculation/estimate is `user-reported`, with `durationApproximate: true`.

Counts obey `correct + wrong + blank <= total`, with equality when all four are known. `correct + wrong <= completed` when all three are known; `completed + blank === total` when those values are known. Unknown fields remain `null`. Explicitly submitted, absent supplemental counts may be classified `derived` when closed count equations uniquely determine them from OCR-verified inputs; omitted fields are not auto-filled. Counts are never derived from a points score or rounded accuracy, and `completed` is not automatically synthesized from `correct + wrong`.

Multiple items require distinct OCR-verified subject/heading labels, each with its own metric anchor. Repeated identical subject headings without distinct result labels need separate summary images. Mapping a missing subject without `evidenceLabel` is restricted to an isolated single result; a conflicting known subject heading or a history list fails verification. Dates and titles are associated with the corresponding result block. An unsupplemented date not observed in OCR stays `null`; a supplemented event date cannot contradict a clean event date in that block.

## Storage, provenance, and receipts

The server stores structured version-2 data. Attempt-level provenance covers date, title, and duration. Result-level provenance covers subject and assessment metrics, with optional `evidenceLabel` and `derivedFrom`. The detail view identifies `user-reported`, `derived`, and approximate values. Legacy records without provenance retain their existing meaning. Raw images, raw OCR text, and tokens are not stored as progress data.

An identical image hash returns `duplicate` without amending earlier metadata. Near-duplicate evidence for the same subject can return `review`; a new user-reported date, title, count, or estimated duration is not an OCR-observed distinguishing fact. Do not manipulate supplements to force a second save. Subject creation and result storage happen atomically.

| Status | Meaning and next action |
| --- | --- |
| `saved` | Report code, `createdSubjects`, any `supplementedFields` summary, and local storage confirmation or GitHub commit link. |
| `duplicate` | Already recorded; statistics are not increased. Report the actual code/status. |
| `review` | Near-duplicate or archived subject; request distinguishing evidence or the owner's existing restore flow. Do not archive/restore/delete anything automatically. |
| `needs-evidence` | Invalid input, unsupported/contradictory fields, missing anchors, or unreadable evidence; explain the relevant field and request clarification or clearer evidence. |
| `unconfirmed` | OCR/service/storage could not be confirmed. Report the missing prerequisite and keep the local retry reference; do not claim saved. |

`STUDY_LOCAL_PATH` enables persistent local storage. Optional GitHub storage writes `data/progress.json` on `main` using version-checked commits. Import authorization never grants archive, restore, or delete permissions. Without local shell access, return only a draft labeled “not saved; not server-verified”; a local upload reference is not a service receipt.
