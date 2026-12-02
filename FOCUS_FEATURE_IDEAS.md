# Focus — Feature Ideas and Product Direction

Recorded: December 2, 2026\
Language: English\
Status: Brainstorming proposals; priorities and targets are recommendations, not approved implementation requirements or measured outcomes.

This document records the complete feature brainstorm from the conversation, including the product direction, ten core feature proposals, visual improvements, experimental concepts, release priorities, architectural considerations, and success measures. It draws on the Focus source reviewed during that discussion and the two supplied reference screenshots. Existing-capability observations describe the project at the time of that review.

## 1. Product ambition

Make Focus a study companion that remembers your work, helps choose your next session, and shows evidence of what you are learning.

The ambitious product promise:

> Open Focus. Know what matters next. Start immediately. Return tomorrow with a clearer path.

The opportunity is to connect the existing features into a useful daily experience. The working assumption is that Focus remains primarily a personal study app, supporting different subjects and local use.

### Existing foundations and their larger opportunities

| Existing capability | Bigger opportunity |
| --- | --- |
| Timer, Spark 5, breaks, Studio, audio routines | Sessions that carry a specific task, topic, and continuation point |
| Calendar, tasks, D-Day targets | A realistic schedule connecting planned work with actual work |
| Imported assessment results with provenance | A learning feedback loop that influences future study |
| Manually selected syllabus stages | A map showing both perceived understanding and supporting evidence |
| Focus Arcs and downloadable capsules | Academic campaigns with goals, decisions, and a meaningful history |

The crucial gap identified in the reviewed code: saved sessions capture subject and time, while tasks, syllabus topics, intentions, and assessment results remain largely separate.

Connecting these records is the highest-value architectural improvement. It makes many ambitious features possible without rebuilding the whole application.

Relevant source files:

- [Saved sessions](src/server/sessions.mjs)
- [Tasks and D-Day targets](src/server/planner.mjs)
- [Syllabus stages and Focus Arcs](src/server/catalog-extensions.mjs)
- [Assessment evidence records](src/server/evidence-records.mjs)
- [Session intentions](src/public/core/intention.mjs)

### What the reference screenshots contribute

The screenshots suggest two immediate attractions:

- Rich statistics across months: totals, subject distribution, cumulative time, start/end patterns, and period comparisons.
- A calendar that makes a busy academic life visible through tasks and deadlines.

Borrow that breadth while improving readability, especially when calendar cells contain many completed tasks.

## 2. Three strategic directions

| Direction | Main attraction | Main tradeoff |
| --- | --- | --- |
| Beautiful focus environment | Makes starting and staying pleasant | Limited help with choosing useful work |
| Powerful study dashboard | Makes effort and history visible | Can become something users inspect without acting |
| Adaptive study companion | Connects planning, studying, results, and review | Requires better relationships between records |

**Recommendation:** pursue the adaptive study companion, with the visual quality of the focus environment and analytical depth of the dashboard.

Timeboxing, review scheduling, and visual rewards already have established examples in [Sunsama](https://help.sunsama.com/docs/getting-started/basics/timeboxing-the-basics/), [Anki](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs), and [Forest](https://www.forestapp.cc/).

The product hypothesis is that Focus can distinguish itself through the connection between a person's actual study history, assessment evidence, and next action.

### The proposed study loop

```mermaid
flowchart LR
    A[Choose useful work] --> B[Study with context]
    B --> C[Record what happened]
    C --> D[Check understanding]
    D --> E[Adjust the next session]
    E --> A
```

## 3. Ten core feature proposals

### 3.1. A Today view that recommends your next useful session

Expand the existing Today panel into the main entry point.

Instead of presenting several equally prominent controls, lead with one useful recommendation:

> **Next: Quantitative Reasoning · 25 minutes**\
> Continue probability practice. Three mistakes await review, and your assessment is approaching.\
> **Start session**

Below it, show today's commitments, available time, and a small review queue.

Every recommendation should explain its reason:

- An approaching deadline.
- Unfinished work.
- A scheduled review.
- A user-selected priority.

Let users choose another task easily.

Start with transparent rules. When there is little history, use declared goals and deadlines. Personalization can become more sophisticated as evidence accumulates.

**Value:** reduce the effort of deciding what to do and connect opening Focus directly to starting useful work.

### 3.2. Study sessions that remember where you stopped

Connect a session to its task, syllabus topic, intention, and relevant resource.

At the end, offer a brief, optional capture:

> Completed 8 of 12 problems.\
> Still confused about conditional probability.\
> Next time: start at question 9.

Tomorrow, **Resume** restores that context, including the chosen audio routine.

This builds on the existing intention field, which, in the reviewed implementation, lives in browser session storage rather than the saved study record. See [intention handling](src/public/core/intention.mjs).

This could deliver exceptional value with relatively little interface complexity: Focus becomes a reliable memory of unfinished thinking.

**Value:** reduce the mental cost of returning to difficult or interrupted work.

### 3.3. A calendar showing plans and reality together

Add complementary views:

- **Day:** work through today's schedule.
- **Week:** allocate time around commitments.
- **Month:** see deadlines, workload, and academic patterns.

Show planned blocks with an outline and recorded sessions with a solid fill. Clicking either opens the associated task and study history.

Add:

- Task duration estimates.
- Recurring commitments.
- Task splitting across multiple study blocks.
- Clear workload warnings.

Example warning:

> You planned 5 hours of work inside 3 available hours.

Later, offer rescheduling previews that respect pinned commitments, breaks, and the user's stopping time.

The valuable behavior is making an achievable plan. Automatically filling every free minute would undermine that.

**Value:** help users understand what fits into their day and compare intentions with actual work.

### 3.4. An Evidence Inbox inside Focus

Turn the existing import capability into an approachable product experience.

Drop screenshots into an inbox, inspect extracted results, resolve missing information together, and receive a clear saved or duplicate status.

Each field should visibly distinguish:

- Extracted from the screenshot.
- Supplied by the user.
- Calculated from other values.

Preserve the current verification and duplicate protections in the [evidence pipeline](src/server/evidence-records.mjs).

The important extension is connecting each assessment to its source, assessment type, and optionally its topics. That enables useful comparisons later.

A necessary distinction: matching screenshot text establishes consistency with that source; it does not establish that the source's grading is correct.

**Value:** make assessment capture easier while keeping the origins and limitations of the data visible.

### 3.5. A mistake notebook that brings unresolved problems back

Let users save an individual question, their answer, the correction, and a short explanation of the mistake.

Offer lightweight, user-confirmed categories such as:

- Conceptual misunderstanding.
- Calculation.
- Misreading.
- Time pressure.

The useful sequence:

> Make a mistake → understand it → revisit it later → solve a comparable problem successfully.

Show recurring patterns and mistakes that have been successfully revisited.

Keep entry optional and quick. Requiring a long reflection after every question would make the system burdensome.

**Data limitation:** an aggregate score screenshot cannot reveal which concepts caused mistakes. Topic-level conclusions need question-level evidence or explicit user tagging.

**Value:** turn mistakes into future study actions rather than isolated entries in a score history.

### 3.6. A review queue built around retrieval

Give each topic or saved mistake a next review date.

A review might ask the student to:

- Solve a problem.
- Explain a concept from memory.
- Reconstruct a method before revealing the answer.

Retrieval practice and spacing have experimental support for delayed retention. That supports testing this direction in Focus; it does not establish a particular improvement from the app itself. See the [retrieval experiment](https://pubmed.ncbi.nlm.nih.gov/16507066/) and [spacing experiments](https://pubmed.ncbi.nlm.nih.gov/19439395/).

Begin with understandable scheduling rules and a daily workload limit. Introduce a more sophisticated scheduler if the review history and usage justify it.

Keep self-rated recall separate from objectively checked answers.

**Value:** help users revisit knowledge and difficult problems at useful intervals.

### 3.7. A mastery map with visible evidence and uncertainty

Evolve the existing syllabus map into something users can inspect and act on.

A topic could show:

> **Conditional probability**\
> Self-assessment: comfortable\
> Latest practice: 6/10\
> Last checked: 12 days ago\
> Suggested next step: revisit two saved mistakes

Present coverage, recent performance, and recency separately. Include an explicit **not enough evidence** state.

Clicking a topic should reveal the sessions, results, and reviews behind it.

The current [mastery calculation](src/public/core/insights.mjs) assigns weights to manually selected stages. That works as a progress convention. Evidence-based readiness would need a separate model and clearer language.

Preserve the student's self-assessment as its own useful signal.

**Value:** provide an understandable picture of what has been covered, what has been checked, and what may need attention.

### 3.8. Statistics that help users make a decision

The statistics reference offers a strong starting catalogue:

- Monthly totals.
- Subject distribution.
- Cumulative time.
- Start/end patterns.
- Period comparisons.

Add them selectively, pairing each with a practical question:

| View | Question it helps answer |
| --- | --- |
| Planned versus actual time | Are my plans realistic? |
| Study time by subject | Am I allocating effort intentionally? |
| Comparable assessment trends | Is performance changing? |
| Start/end distribution | When does studying actually happen? |
| Review completion | Am I revisiting difficult material? |
| Topic coverage | What remains untouched? |

Let users drill into the underlying records.

Compare like assessments with like assessments. Show sample sizes and missing data. A higher score on an easier test is ambiguous, and the hour with the most recorded study time is not automatically the hour of best learning.

**Value:** turn historical data into decisions about planning, practice, and review.

### 3.9. Exam campaigns that combine Arcs, deadlines, and topics

Focus already has Arcs and D-Day targets. Connect them into an academic campaign.

A campaign could contain:

- Its subjects.
- Syllabus scope.
- Assessment dates.
- Available study windows.
- Milestones.

Its most useful feature would be an honest capacity check:

> You have approximately 12 available study hours before the exam.\
> Your current plan requires 18.\
> Choose what to reduce, defer, or extend.

Offer milestones such as first coverage, mixed practice, mock assessment, and final review.

Forecast workload using explicit assumptions and ranges. When confidence is low, show that.

Make the first version a planning and coverage tool. Numerical predictions of exam scores or admission chances would require substantially stronger data and validation.

**Value:** make preparation an understandable sequence of achievable work rather than a countdown alone.

### 3.10. A Studio that feels personal and helps you return

Focus already has audio, clock faces, Zen mode, routines, and recovery suggestions. Build on those strengths.

Add named study rituals combining:

- Task context.
- Session length.
- Audio.
- Intention.

Keep a small scratchpad for thoughts that would otherwise interrupt work. Finish with a quiet receipt showing what was accomplished and where to resume.

Expand Spark 5 into a useful return experience:

> Welcome back. Start with one saved mistake for five minutes.

This should adapt to the user's available time and chosen energy level, without pretending to diagnose fatigue.

The emotional benefit is continuity: opening Focus feels familiar, manageable, and connected to previous effort.

**Value:** make starting, staying, and returning feel pleasant and achievable.

## 4. Visual and interaction improvements

Give Focus's visual language a purpose.

The existing [design tokens](src/public/styles/tokens.css) already establish warm paper, botanical accents, and a darker Studio. Strengthen that identity.

### 4.1. Distinct spaces with a shared identity

Use a clear visual rhythm:

- A calm planning workspace.
- A focused Studio.
- An analytical review space.

Maintain consistent subject colors across calendars, charts, tasks, and results.

### 4.2. A dense but readable calendar

Preserve the task density of the reference calendar while improving scanning:

- Show a few readable task titles.
- Include an explicit “more” count.
- Open a detail drawer for the full day's work.
- Allow completed tasks to collapse into a summary.

Give upcoming work room to remain legible.

### 4.3. Statistics with clear visual hierarchy

Use aligned scales, direct labels, useful hover details, and a deliberate hierarchy. Put the most consequential finding first.

### 4.4. Restrained moments of delight

Use restrained transitions when a session becomes a calendar record or a review is completed. Respect reduced-motion settings.

The strongest visual reward would be seeing a difficult topic's history become clearer.

### 4.5. Compact navigation

These capabilities can live within Today, Calendar, Studio, Progress, and Stats. Every feature does not need another top-level destination.

## 5. Experimental concepts

These concepts are more speculative than the core proposals. Preserve them as experiments whose value and feasibility still need validation.

| Experimental concept | What could make it remarkable | What it depends on |
| --- | --- | --- |
| Exam rehearsal and replay | Reconstruct pacing, skipped questions, and time allocation after a mock exam | Question or section-level timing and outcomes |
| Personal learning experiments | Help test whether a particular study method works better for this person | Comparable tasks, repeated observations, and a careful protocol |
| Semester documentary | Turn existing capsules into a story of difficult topics, revisions, breakthroughs, and changing habits | Linked sessions, notes, results, and sufficient history |
| Private study rooms | Small groups share intentions and quiet presence, then check out together | Validated social demand, accounts, networking, and privacy controls |

### 5.1. Exam rehearsal and replay

Use detailed mock-exam records to help a student reconstruct what happened: where time went, which questions were skipped, and how pacing changed across sections.

The concept depends on question or section-level timing and outcomes. Aggregate assessment scores alone cannot support that replay.

### 5.2. Personal learning experiments

Help compare two study approaches over several comparable sessions and report uncertainty.

This could become a meaningful step beyond observational claims such as “you perform best at night.” It requires comparable tasks, repeated observations, and a careful protocol.

### 5.3. Semester documentary

Expand existing capsules into a story of how someone's understanding changed, built from their actual history.

Include difficult topics, revisions, breakthroughs, and changing habits. This could become Focus's emotional signature.

### 5.4. Private study rooms

Let a small group share study intentions, quiet presence during work, and a checkout afterward.

Treat this as a separate expansion that depends on validated social demand and additional infrastructure.

## 6. Recommended release sequence

Effort is relative to the reviewed repository, not a delivery estimate.

| Release | Scope | Relative effort | Evidence to seek |
| --- | --- | --- | --- |
| 1. Remember my work | Linked sessions, persistent intentions, continuation notes, clear storage setup, backup/restore | Medium | Work survives restart; resuming restores the correct context |
| 2. Help me start | Today recommendations, quick capture, week/month planning, planned versus actual | Medium–large | Users begin a chosen task quickly and make feasible plans |
| 3. Help me learn | Evidence Inbox, topic mapping, mistake notebook, scheduled retrieval | Large | Users successfully import, revisit mistakes, and complete useful reviews |
| 4. Help me adapt | Evidence-aware mastery, campaigns, richer comparisons, experimental personalization | Large | Recommendations are traceable and learning claims survive evaluation |

### First feature bundle

Prioritize:

1. Linked sessions.
2. A next-action Today view.
3. A readable week/month planner.

Then connect imported results to mistakes and reviews.

That sequence gives Focus a distinctive daily experience: it remembers yesterday well enough to make today easier.

## 7. Foundations and architectural considerations

### 7.1. Durable storage and recovery

In the reviewed implementation, the application defaults to in-memory history when neither a local storage path nor GitHub storage is configured. The behavior is documented in the [README](README.md).

A first-run experience should make durable storage and recovery clear before someone invests months of study history.

Include backup and restore in the early foundation work.

### 7.2. Build on the existing architecture

Retain the current lightweight Node architecture for the early releases. Most of the proposed improvements need better record relationships and interaction design.

Phone synchronization and app blocking would need separate architectural decisions; responsive layouts alone cannot provide them.

### 7.3. Preserve the meaning and limits of data

- Keep extracted, user-reported, and derived values distinguishable.
- Preserve evidence verification and duplicate protections.
- Keep self-assessment separate from checked performance.
- Compare assessment results only where their sources and types make comparison meaningful.
- Show uncertainty and insufficient-evidence states.
- Do not infer topic-level mistakes from aggregate scores alone.
- Treat workload forecasts as estimates with explicit assumptions.
- Require stronger evidence before offering exam-score or admission predictions.

## 8. Proposed success measures

Set ambitious targets and measure the baseline first:

| Target | Intended observation |
| --- | --- |
| Start or resume useful work within 10 seconds | Users can move from opening Focus to an appropriate session with little friction |
| Assemble a simple daily plan within one minute | Users can make a feasible plan quickly |
| Capture a continuation note within 10 seconds | Saving context does not become a burdensome post-session task |
| Explain every study recommendation through visible reasons | Users can understand why Focus suggests an action |
| Preserve saved records without duplication across retries and restarts | Persistence and retry behavior remain dependable |
| Evaluate learning through delayed, comparable checks alongside time spent | Product evaluation examines learning outcomes as well as recorded effort |

These are proposed targets, not measured outcomes. The “100x” ambition is a creative direction, not a verified claim about current or future performance.

## 9. Sources and evidence boundaries

### Project sources reviewed for the brainstorm

- [README](README.md)
- [Shared study model](src/shared/model.mjs)
- [Session persistence and validation](src/server/sessions.mjs)
- [Planner records](src/server/planner.mjs)
- [Syllabus and Arc records](src/server/catalog-extensions.mjs)
- [Assessment evidence records](src/server/evidence-records.mjs)
- [Session intentions](src/public/core/intention.mjs)
- [Insights and mastery calculations](src/public/core/insights.mjs)
- [Calendar and statistics views](src/public/views/planner-views.mjs)
- [Studio, mastery map, and capsule views](src/public/views/studio-views.mjs)
- [Design tokens](src/public/styles/tokens.css)

### External sources cited in the brainstorm

- [Sunsama: Timeboxing basics](https://help.sunsama.com/docs/getting-started/basics/timeboxing-the-basics/) — an established example of connecting tasks, duration estimates, and calendar scheduling.
- [Anki: Frequently asked questions about FSRS](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs) — an established example of review scheduling with explicit review history and ratings.
- [Forest](https://www.forestapp.cc/) — an established example of visual rewards connected to focus sessions.
- [Roediger and Karpicke, 2006: Test-enhanced learning](https://pubmed.ncbi.nlm.nih.gov/16507066/) — experimental support for retrieval practice and delayed retention in the studied setting.
- [Cepeda and colleagues, 2009: Optimizing distributed practice](https://pubmed.ncbi.nlm.nih.gov/19439395/) — experimental work on spacing and later recall.

Research supports investigating retrieval and spacing features. It does not prove the effectiveness of an unbuilt Focus feature or establish a specific improvement for its users.

The attached document was treated as reference material, separate from the user's request. Its embedded instructions were not adopted as product requirements. The supplied screenshots were visual references, not evidence that Focus already implements the displayed features.
