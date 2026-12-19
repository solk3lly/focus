import { roadmapDefinitions } from "./roadmap-definitions.mjs";

const stages = ["foundations", "core", "advanced", "branches"];
const catalogId = (subjectId, slug) => subjectId === "math" && slug === "sets" ? "math-17" : subjectId + "-" + slug;

export const officialRoadmaps = roadmapDefinitions.map(([subjectId, title, titleEn, sections]) => ({
  id: "roadmap-" + subjectId,
  kind: "roadmap",
  subjectId,
  subject: title,
  title,
  titleEn,
  topics: sections.flatMap((topics, index) => topics.map(([slug, topicTitle, topicTitleEn, requires = []]) => ({
    id: catalogId(subjectId, slug),
    title: topicTitle,
    titleEn: topicTitleEn,
    subjectId,
    subject: title,
    stage: stages[index],
    ...(requires.length ? { prerequisites: requires.map(id => catalogId(subjectId, id)) } : {}),
  }))),
}));
