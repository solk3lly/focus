import {validCivilDate} from './i18n.mjs';

export function todayLocal(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function scheduleReview(data, topicId, due) {
  if (!data.topics.some(t => t.id === topicId) || (due && !validCivilDate(due))) throw Error('Invalid review');
  const reviews = data.reviews ??= [];
  const old = reviews.find(r => r.topicId === topicId);
  if (!due) {
    data.reviews = reviews.filter(r => r.topicId !== topicId);
    return;
  }
  const review = old ?? {topicId, interval:0};
  review.due = due;
  if (!old) reviews.push(review);
  return review;
}

export function gradeReview(data, topicId, grade, today = todayLocal(), options = {}) {
  const prior = data.reviews?.find(r => r.topicId === topicId)?.interval || 1;
  const mult = options?.reviewMultipliers ?? {};
  const maxInterval = Math.max(30, Math.min(365, Math.trunc(Number(options?.maxReviewIntervalDays) || 365)));
  const again = Math.max(1, Math.min(14, Number(mult.again) || 1));
  const hard = Math.max(1.0, Math.min(10, Number(mult.hard) || 1.25));
  const good = Math.max(1.1, Math.min(10, Number(mult.good) || 2));
  const easy = Math.max(1.2, Math.min(10, Number(mult.easy) || 3));
  const days = {
    again: Math.ceil(again),
    hard: Math.ceil(prior * hard),
    good: Math.max(3, Math.ceil(prior * good)),
    easy: Math.max(7, Math.ceil(prior * easy)),
  };
  if (!Object.hasOwn(days,grade) || !validCivilDate(today)) throw Error('Invalid review');
  const interval = Math.min(maxInterval, days[grade]);
  const due = new Date(Date.parse(today) + interval*86400000).toISOString().slice(0,10);
  Object.assign(scheduleReview(data,topicId,due), {interval,grade,last:today});
}

export function reviewGroups(data, today = todayLocal()) {
  const groups = {overdue:[],due:[],upcoming:[],recent:[]};
  const topics = new Map(data.topics.filter(t=>!t.archived).map(t=>[t.id,t]));
  const schedule = new Map((data.reviews || []).map(r=>[r.topicId,r]));
  for (const m of data.mastery) {
    if (m.level === 'reviewing' && !schedule.has(m.topicId)) schedule.set(m.topicId,{topicId:m.topicId,due:today});
  }
  for (const r of [...schedule.values()].sort((a,b)=>a.due.localeCompare(b.due))) {
    const topic = topics.get(r.topicId);
    if (!topic) continue;
    groups[r.due < today ? 'overdue' : r.due === today ? 'due' : 'upcoming'].push({...r,topic});
    if (r.last) groups.recent.push({...r,topic});
  }
  groups.recent.sort((a,b)=>b.last.localeCompare(a.last));
  return groups;
}
