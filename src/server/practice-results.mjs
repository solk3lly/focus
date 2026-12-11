import {findSubject, subjectKey} from "../shared/model.mjs";
import {practiceMetricNames, validatePracticeResult} from "../shared/practice-result.mjs";
import {createSubject, existingSubject} from "./mutations.mjs";
import {InputError} from "./validation.mjs";

export function savePracticeResult(data, command) {
  let input;
  try { input = validatePracticeResult(command); }
  catch (error) { throw new InputError(error.message); }
  const {id, title, date, durationSeconds, newSubjectName, subjectId} = input;
  const previous = data.practice.find(row => row.id === id);
  if (previous) {
    const result = previous.results[0];
    const sameSubject = subjectId ? result?.subjectId === subjectId :
      result?.enteredSubjectName?.toLowerCase() === subjectKey(newSubjectName);
    const same = previous.verification === "manual" && previous.results.length === 1 &&
      previous.title === title && previous.date === date && previous.durationSeconds === durationSeconds &&
      sameSubject && practiceMetricNames.every(name => (result[name] ?? null) === input[name]);
    if (!same) throw new InputError("This result ID is already in use. Check Result history before retrying.", 409);
    return {status: "unchanged", id, subjectId: result.subjectId};
  }
  const subject = subjectId ? findSubject(data, subjectId) : existingSubject(data, newSubjectName);
  if (subject?.archived) throw new InputError("This subject is archived. Restore it before saving a result.", 409);
  if (subjectId && !subject) throw new InputError("Select an active subject.", 409);
  if (!subject && findSubject(data, `${id}:subject`)) throw new InputError("Subject ID is already in use.", 409);
  const selected = subject ?? createSubject(data, `${id}:subject`, newSubjectName);
  const result = {subjectId: selected.id, ...Object.fromEntries(practiceMetricNames.map(name => [name, input[name]]))};
  if (newSubjectName) result.enteredSubjectName = newSubjectName;
  data.practice.push({id, title, date, durationSeconds, verification: "manual", results: [result]});
  return {status: "saved", id, subjectId: selected.id};
}
