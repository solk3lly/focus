import assert from "node:assert/strict";
import test from "node:test";
import {gradeReview} from "../src/public/study/reviews.mjs";
import {renderRoadmapGraph} from "../src/public/views/roadmap-graph.mjs";

test("gradeReview honors custom SRS multipliers and maxReviewIntervalDays", () => {
  const data = {
    topics: [{id: "t1", title: "Algebra", archived: false}],
    reviews: [{topicId: "t1", interval: 100, due: "2026-12-20"}],
  };
  gradeReview(data, "t1", "good", "2026-12-20", {reviewMultipliers: {good: 2.5}, maxReviewIntervalDays: 180});
  assert.equal(data.reviews[0].interval, 180);
  assert.equal(data.reviews[0].due, "2027-06-18");
});

test("renderRoadmapGraph renders escaped SVG nodes and prerequisite edges", () => {
  const svg = renderRoadmapGraph({
    topics: [
      {id: "a", title: "<script>alert(1)</script>"},
      {id: "b", title: "Limits"},
    ],
    prerequisites: {b: ["a"]},
  });
  assert.match(svg, /<svg[^>]*data-roadmap-graph/);
  assert.match(svg, /data-node-id="a"/);
  assert.match(svg, /data-node-id="b"/);
  assert.match(svg, /data-edge="a->b"/);
  assert.doesNotMatch(svg, /<script>/i);
});
