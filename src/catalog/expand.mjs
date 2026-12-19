// Preserve stable IDs when a topic is saved alone and later through a roadmap.
export function expandCatalogue(entries) {
  const byId = new Map(entries.map(row => [row.id, row]));
  for (const row of entries) {
    if (row.kind !== 'roadmap' || !row.subjectId || !row.topics?.length) continue;
    if (!byId.has(row.subjectId)) byId.set(row.subjectId, {
      ...row, id: row.subjectId, kind: 'subject', roadmapId: row.id,
    });
    // A return from Focus may load only the saved topic, without its parent roadmap.
    const label = topic => topic && ({id:topic.id,title:topic.title,titleEn:topic.titleEn});
    const topics = new Map(row.topics.map(topic=>[topic.id,topic]));
    for (const [index,topic] of row.topics.entries()) {
      const next = row.topics.find(t=>t.prerequisites?.includes(topic.id)) ?? row.topics[index+1];
      if (!byId.has(topic.id)) byId.set(topic.id, {
        ...topic, kind: 'topic', subjectEn: row.titleEn, roadmapId: row.id,
        nextTopic:label(next),
        requiredTopics:(topic.prerequisites || []).map(id=>label(topics.get(id))).filter(Boolean),
      });
    }
  }
  // Mix the first page so all three filters have examples before pagination.
  const ordered = new Map();
  for (const row of entries) {
    ordered.set(row.id,byId.get(row.id));
    if (row.kind !== 'roadmap') continue;
    for (const id of [row.subjectId,row.topics?.[0]?.id]) {
      if (byId.has(id)) ordered.set(id,byId.get(id));
    }
  }
  for (const [id,row] of byId) ordered.set(id,row);
  return [...ordered.values()];
}
