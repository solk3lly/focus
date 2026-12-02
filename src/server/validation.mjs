import {subjectName} from "../shared/model.mjs";

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function text(value, max = 120) {
  const validText = typeof value === "string" && !!value.trim();
  if (!validText || value.length > max) throw new InputError("Please enter valid text.");
  return value.trim();
}

export function checkedName(value) {
  try {
    return subjectName(value);
  } catch (error) {
    throw new InputError(error.message);
  }
}
