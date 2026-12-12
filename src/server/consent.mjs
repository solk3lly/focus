import {randomUUID} from "node:crypto";
import {findSubject} from "../shared/model.mjs";
import {InputError} from "./validation.mjs";

const consentActions = ["subject-archive", "subject-restore", "subject-delete"];

function prune(tokens, now) {
  for (const [key, value] of tokens) if (value.expires < now) tokens.delete(key);
  if (tokens.size >= 250) tokens.delete(tokens.keys().next().value);
}

export function createConsent(store) {
  const tokens = new Map();
  return {
    async issue(command) {
      if (!consentActions.includes(command.action)) throw new InputError("Invalid confirmation action.");
      const {snapshot} = await (store.readSnapshot ? store.readSnapshot() : store.read());
      const subject = findSubject(snapshot, command.id);
      if (!subject) throw new InputError("Subject not found.", 404);
      const token = randomUUID();
      const {id, name} = subject;
      const now = Date.now();
      const expires = now + 5 * 60 * 1000;
      prune(tokens, now);
      tokens.set(token, {id, name, action: command.action, expires});
      return {token, name, action: command.action};
    },
    consume(token) {
      const consent = tokens.get(token);
      tokens.delete(token);
      return consent?.expires >= Date.now() ? consent : null;
    },
  };
}
