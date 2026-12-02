import {randomUUID} from "node:crypto";
import {applyEvidence} from "./evidence-records.mjs";
import {isUploadCode, readProof, uploadCode, verifyProof} from "./proof.mjs";
import {InputError} from "./validation.mjs";
import {hasToken, json, payload} from "./http.mjs";

function evidenceStatus(error) {
  if (error.status === 409) return "review";
  if ((error.status ?? 500) >= 500) return "unconfirmed";
  return "needs-evidence";
}

function resolveCode(supplied) {
  if (supplied == null) return uploadCode();
  if (!isUploadCode(supplied)) {
    throw new InputError("Upload code must be 16 characters containing uppercase letters, lowercase letters, and digits.");
  }
  return supplied;
}

export function createImporter(store, token, ocr) {
  let busy = false;
  return async (req, res) => {
    if (!hasToken(req, token)) throw new InputError("AI import authorization is required.", 401);
    if (busy) throw new InputError("OCR is currently processing another image. Please try again.", 429);
    busy = true;
    let code = uploadCode();
    try {
      const body = await payload(req, 12 * 1024 * 1024);
      code = resolveCode(body.code);
      const proof = readProof(body.image);
      const {snapshot} = await store.read();
      const existing = snapshot.evidence.find(entry => entry.hash === proof.hash);
      if (existing) return json(res, 200, {status: "duplicate", code, ids: existing.ids, createdSubjects: []});
      const items = verifyProof(await ocr(proof.bytes), body.items, {knownSubjects: snapshot.subjects.map(subject => subject.name)});
      const batch = randomUUID();
      const result = await store.update(
        data => applyEvidence(data, {hash: proof.hash, code}, items, batch),
        "Record study progress from evidence",
      );
      return json(res, 200, {...result.result, code, commit: result.commit, source: store.source});
    } catch (error) {
      const status = evidenceStatus(error);
      const message = error instanceof InputError ? error.message : "Could not confirm evidence import.";
      return json(res, error.status ?? 502, {status, code, error: message});
    } finally {
      busy = false;
    }
  };
}
