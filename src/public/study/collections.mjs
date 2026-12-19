// Stable IDs link the same topic across subjects and roadmaps, even after removal.
export function catalogTopics(entry) {
  if (entry.topics?.length) return entry.topics;
  return entry.kind === 'topic' ? [entry] : [];
}

export function collect(data, entry, {wish = false, now = Date.now()} = {}) {
  const existing = data.collections.find(row => row.catalogId === entry.id);
  if (existing && (wish || !existing.id.startsWith('wish_'))) return;
  if (existing) data.collections.splice(data.collections.indexOf(existing),1);
  data.collections.push({
    id: (wish ? 'wish_' : 'saved_') + crypto.randomUUID(), kind:'catalog',
    catalogId:entry.id, savedAt:now,
  });
  if (wish) return;
  const topics = catalogTopics(entry);
  for (const topic of topics) {
    const prior = data.topics.find(t => t.sourceTopicId === topic.id);
    if (prior) {
      prior.title = topic.title;
      if (topic.titleEn) prior.titleEn = topic.titleEn;
      const subject = data.subjects.find(s=>s.id===prior.subjectId);
      const translated = entry.kind === 'topic' ? entry.subjectEn : entry.titleEn;
      if (subject && translated) subject.titleEn = translated;
      continue;
    }
    if (data.topics.some(t => t.id === topic.id)) throw Error('Topic ID conflict');
    const subjectId = 'subject_'+(topic.subjectId || entry.subjectId || entry.id);
    if (!data.subjects.some(s => s.id === subjectId)) {
      data.subjects.push({id:subjectId,titleEn:entry.kind === 'topic' ? entry.subjectEn : entry.titleEn,title:topic.subject || entry.subject || entry.title,archived:false,createdAt:now});
    }
    data.topics.push({id:topic.id,sourceTopicId:topic.id,subjectId,title:topic.title,titleEn:topic.titleEn,archived:false,createdAt:now});
    const old = data.legacy.stageRecords.find(row => row.sourceId === topic.id);
    if (old && !old.oddTopicId) {
      old.oddTopicId = topic.id;
      data.mastery.push({topicId:topic.id,level:old.stage,updatedAt:now});
    }
  }
}

export function nextTopic(topicIds, mastery, prerequisites = []) {
  const completed = new Set(mastery.filter(m => m.level === 'mastered').map(m => m.topicId));
  return topicIds.find(id => !completed.has(id) &&
    prerequisites.every(p => p.topicId !== id || completed.has(p.requiresTopicId)));
}

export function personalRoadmap(title, orderedIds, requirePrevious) {
  const topicIds = [...new Set(orderedIds)];
  if (!topicIds.length) throw new Error('Select a topic');
  return {id:crypto.randomUUID(),title,topicIds,kind:'personal',
    prerequisites: requirePrevious ? topicIds.slice(1).map((topicId,i) => ({topicId,requiresTopicId:topicIds[i]})) : []};
}
