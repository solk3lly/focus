import {workspaceHref} from './navigation.mjs';
import {FOCUS_HOME} from '../core/project-routes.mjs';
import {esc} from './core.mjs';
import {getLocale} from './i18n.mjs';
import {reviewGroups, todayLocal} from './reviews.mjs';
import {nextTopic} from './collections.mjs';

export const translate = (id,en) => getLocale().startsWith('id') ? id : en;
const t = translate;
const levels = [['unlearned','notStarted'],['learning','learning'],['practicing','practice'],['reviewing','review'],['mastered','mastered']];
const heading = (title, hint) => `<section class="odd-page-intro"><h1>${title}</h1><p>${hint}</p></section>`;
const active = data => data.topics.filter(topic => !topic.archived);
const subject = (data,topic) => data.subjects.find(s=>s.id===topic.subjectId)?.title ?? '';
export const catalogTitle = entry => getLocale().startsWith('en') && entry.titleEn ? entry.titleEn : entry.title;
// The same plate identifies a subject in the catalogue, the shelf and its outline.
const plates = [
  ['math','statistics','computer-science','data-science','engineering','physics'],
  ['chemistry','biology','earth-science','environmental-science','astronomy','world-history'],
  ['geography','sociology','anthropology','psychology','economics','political-science'],
  ['demography','accounting','management','philosophy','research-methods'],
].flat();
const lines = (count, draw) => Array.from({length:count}, (_, i) => draw(i)).join('');
const motifs = [
  lines(13, i => `<ellipse rx="82" ry="32" transform="rotate(${i*14})"/>`),
  lines(13, i => `<path d="M-160 ${48+i*4} C-25 ${48+i*4} -75 ${-74+i*5} 5 ${-74+i*5} S40 ${48+i*4} 160 ${48+i*4}"/>`),
  lines(8, i => `<rect x="-54" y="-54" width="108" height="108" transform="rotate(${i*6}) scale(${1-i*.10})"/>`),
  lines(15, i => `<path d="M-166 ${-86+i*12} Q-74 124 0 0 T166 ${86-i*12}"/>`),
  lines(10, i => `<path d="M-90 ${30+i*7} l90 -90 90 90 M0 ${-60+i*7}v-5"/>`),
  lines(9, i => `<ellipse rx="100" ry="32" transform="rotate(${i*8-32})"/>`),
  lines(6, i => `<circle cx="36" r="35" transform="rotate(${i*60})"/>`),
  lines(15, i => `<path d="M-110 78 Q${-40+i*10} -92 110 -78 Q${-40+i*10} 92 -110 78"/>`),
  lines(11, i => `<ellipse rx="${8+i*7}" ry="78"/>`) + '<path d="M-78 0H78"/>',
  lines(12, i => `<path d="M-160 ${58+i*5}l110 -110 60 60 76 -76 74 74"/>`),
  '<circle r="56"/><circle cx="-80" cy="4" r="8" fill="currentColor"/>' +
    lines(6, i => `<ellipse rx="${82+i*8}" ry="${14+i*3}" transform="rotate(-22)"/>`),
  lines(8, i => `<path d="M${-82+i*7} 87v-90a${82-i*7} ${82-i*7} 0 0 1 ${164-i*14} 0v90"/>`),
];
export function subjectCover(entry) {
  const key = entry.subjectId || entry.id.replace(/^roadmap-/, '');
  const index = plates.indexOf(key);
  const n = index < 0 ? Array.from(key).reduce((sum, c) => sum + c.codePointAt(0), 0) : index;
  return `<svg class="subject-cover ink-${(n + Math.floor(n / motifs.length)) % 6}" viewBox="-150 -65 300 130"
    preserveAspectRatio="xMidYMid slice" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35">
    <g transform="scale(.73)">${motifs[n % motifs.length]}</g></svg>`;
}

const roadmapStages = [
  ['foundations', 'Fondasi', 'Foundations'],
  ['core', 'Inti', 'Core'],
  ['advanced', 'Lanjutan', 'Advanced'],
  ['branches', 'Cabang', 'Specialisations'],
];

export function roadmapOutline(entry, data, text) {
  const topics = new Map(entry.topics.map(topic => [topic.id, topic]));
  const mastery = new Map(data.mastery.map(record => [record.topicId, record.level]));
  const canOpen = new Set(data.topics.map(topic => topic.id));
  const labels = Object.fromEntries(levels);
  const prerequisites = entry.topics.flatMap(topic =>
    (topic.prerequisites || []).map(requiresTopicId => ({topicId:topic.id, requiresTopicId})));
  const next = nextTopic(entry.topics.map(topic => topic.id).filter(id => canOpen.has(id)), data.mastery, prerequisites);
  const hint = next ? `<p class="roadmap-next">${t('Topik berikutnya','Next topic')} · <button class="text-button" data-action="topic-detail" data-topic="${esc(next)}">${esc(catalogTitle(topics.get(next)))}</button>
    <button class="btn quiet" data-action="study" data-topic="${esc(next)}">${text('study')}</button></p>` : '';
  return hint + roadmapStages.map(([stage, id, en], index) => {
    const rows = entry.topics.filter(topic => topic.stage === stage);
    if (!rows.length) return '';
    return `<details class="roadmap-stage" data-stage="${stage}"${(next ? rows.some(r=>r.id===next) : index === 0) ? ' open' : ''}>
      <summary>${t(id,en)} · ${rows.filter(r=>mastery.get(r.id)==='mastered').length}/${rows.length}</summary>
      <ol class="roadmap-steps">${rows.map(topic => {
        const title = esc(catalogTitle(topic));
        const prerequisites = (topic.prerequisites || []).map(id => topics.get(id)).filter(Boolean);
        const level = mastery.get(topic.id);
        const label = level && Object.hasOwn(labels,level) ? text(labels[level]) : '';
        return `<li>${canOpen.has(topic.id)
          ? `<button type="button" class="text-button" data-action="topic-detail" data-topic="${esc(topic.id)}">${title}</button>`
          : `<strong>${title}</strong> <button type="button" class="text-button" data-action="save-topic" data-topic="${esc(topic.id)}">${text('save')}</button>`}
          ${label ? `<span class="odd-card-meta">${label}</span>` : ''}
          ${prerequisites.length ? `<small>${text('prerequisites')} — ${esc(prerequisites.map(catalogTitle).join(', '))}</small>` : ''}</li>`;
      }).join('')}</ol>
    </details>`;
  }).join('');
}
export function levelSelect(topicId, data, text) {
  const level = data.mastery.find(row=>row.topicId===topicId)?.level || 'unlearned';
  return `<select data-action="mastery" data-topic="${esc(topicId)}" aria-label="${text('level')}">
    ${levels.map(([id,key])=>`<option value="${id}" ${level===id?'selected':''}>${text(key)}</option>`).join('')}
    </select>`;
}

const chevron = '<svg class="icon" aria-hidden="true" width="18" height="18"><use href="/icons.svg#chevron-right"></use></svg>';
const moreIcon = '<svg class="icon" aria-hidden="true" width="18" height="18"><use href="/icons.svg#ellipsis"></use></svg>';
const levelKeys = new Map(levels);

export function localizedLibraryTitles(catalog = new Map()) {
  const topics = new Map();
  const subjects = new Map();
  for (const entry of catalog?.values?.() ?? []) {
    if (!entry) continue;
    const key = entry.subjectId || (entry.kind === 'roadmap' ? entry.id.replace(/^roadmap-/, '') : entry.kind === 'subject' ? entry.id : '');
    if (entry.kind === 'topic') {
      topics.set(entry.id,entry);
      if (entry.subjectEn) subjects.set(key,{titleEn:entry.subjectEn});
      continue;
    }
    if (key && entry.titleEn && !subjects.has(key)) subjects.set(key, entry);
    for (const topic of entry.topics || []) {
      if (topic?.id && topic.titleEn && !topics.has(topic.id)) topics.set(topic.id, topic);
    }
  }
  const resolveSubject = subjectRow => {
    if (!subjectRow) return '';
    const key = subjectRow.id?.startsWith('subject_') ? subjectRow.id.slice('subject_'.length) : '';
    const matched = key ? subjects.get(key) : null;
    return catalogTitle(matched ? {...subjectRow, titleEn: matched.titleEn} : subjectRow);
  };
  const resolveTopic = topicRow => {
    if (!topicRow) return '';
    const key = topicRow.sourceTopicId;
    const matched = key ? topics.get(key) : null;
    return catalogTitle(matched && !topicRow.titleEn ? {...topicRow, titleEn: matched.titleEn} : topicRow);
  };
  return {resolveSubject, resolveTopic, topicMeta: key => topics.get(key) || null, subjectMeta: key => subjects.get(key) || null};
}

function topicRow(topic, caption, titleText = catalogTitle(topic)) {
  return `<button class="library-row" data-action="topic-detail" data-topic="${esc(topic.id)}">
    <span><strong>${esc(titleText)}</strong><small>${esc(caption)}</small></span>${chevron}
  </button>`;
}

export function libraryResults(data, text, {query = '', history = [], catalog = new Map(), expanded = ''} = {}) {
  const needle = query.trim().toLowerCase();
  const matches = value => String(value || '').toLowerCase().includes(needle);
  const {resolveSubject, resolveTopic} = localizedLibraryTitles(catalog);
  const subjects = new Map(data.subjects.map(s => [s.id,s]));
  const bySubject = new Map();
  const topics = active(data);
  const mastery = new Map(data.mastery.map(m => [m.topicId,m]));
  const lastVisit = new Map(history.map(row => [row.id,row.at]));
  const level = topic => mastery.get(topic.id)?.level || 'unlearned';
  const label = topic => text(levelKeys.get(level(topic)) || 'notStarted');
  const latest = topic => Math.max(lastVisit.get(topic.id) || 0, mastery.get(topic.id)?.updatedAt || 0);
  for (const topic of topics) {
    if (!bySubject.has(topic.subjectId)) bySubject.set(topic.subjectId, []);
    bySubject.get(topic.subjectId).push(topic);
  }
  function group(title, rows, link = '') {
    return rows ? `<section class="library-group"><div class="odd-section-heading"><h2>${title}</h2>${link}</div>
      <div class="row-list">${rows}</div></section>` : '';
  }
  const recent = topics.filter(topic => !['mastered','reviewing'].includes(level(topic))
    && (lastVisit.has(topic.id) || level(topic) !== 'unlearned')).sort((a,b) => latest(b) - latest(a));
  const schedule = reviewGroups(data);
  const review = [...schedule.overdue,...schedule.due].map(row=>row.topic);
  const preview = rows => rows.slice(0,3).map(topic => {
    const sub = subjects.get(topic.subjectId);
    return topicRow(topic, sub ? resolveSubject(sub) : label(topic), resolveTopic(topic));
  }).join('');
  const highlights = needle ? '' : group(text('continueLearning'),preview(recent))
    + group(text('reviewList'),preview(review), review.length > 3
      ? `<a href="${workspaceHref('/mastery')+'#reviews'}">${text('all')} (${review.length})</a>` : '');
  const subjectRows = data.subjects.map(s => {
    const sTitle = resolveSubject(s);
    const subjectHit = matches(s.title) || matches(s.titleEn) || matches(sTitle);
    const all = bySubject.get(s.id) || [];
    const rows = subjectHit ? all : all.filter(topic => matches(topic.title) || matches(topic.titleEn) || matches(resolveTopic(topic)));
    if (needle && !subjectHit && !rows.length) return '';
    const count = rows.length;
    return `<details class="library-subject" data-subject-id="${esc(s.id)}"${needle || expanded === s.id ? ' open' : ''}>
      <summary class="library-row"><strong>${esc(sTitle)}</strong>
        <small>${count} ${count === 1 && getLocale().startsWith('en') ? 'topic' : text('topics').toLowerCase()}</small>${chevron}</summary>
      <div class="subject-contents">
        ${rows.map(topic => topicRow(topic, label(topic), resolveTopic(topic))).join('')}
        <form class="inline-form" data-form="topic" data-subject="${esc(s.id)}">
          <input aria-label="${text('addTopic')}" name="title" maxlength="160" required placeholder="${text('addTopic')}">
          <button class="btn quiet">${text('add')}</button>
        </form>
      </div></details>`;
  }).join('');
  const collectionRows = data.collections.map(c => {
    const entry = catalog.get(c.catalogId);
    const title = entry ? catalogTitle(entry) : t('Materi tidak tersedia','Material unavailable');
    if (!matches(title)) return '';
    return `<div class="collection-row"><button class="library-row" data-action="detail" data-id="${esc(c.catalogId)}">
      <span><strong>${esc(title)}</strong><small>${c.id.startsWith('wish_') ? t('Ingin dipelajari','Wishlist') : text('saved')}</small></span>${chevron}</button>
      <details><summary aria-label="${text('remove')} · ${esc(title)}">${moreIcon}</summary>
        <button class="btn quiet" data-action="remove" data-id="${esc(c.id)}">${text('remove')}</button></details></div>`;
  }).join('');
  if (!subjectRows && !collectionRows) {
    return `<div class="odd-empty" role="status"><p>${needle ? text('noResults') : text('empty')}</p>
      ${needle ? `<button class="btn quiet" data-action="clear-library">${text('clearSearch')}</button>` :
        `<a class="btn strong" href="${workspaceHref('/explore')}">${text('explore')}</a>`}</div>`;
  }
  return `<div class="library-columns">${highlights ? `<div>${highlights}</div>` : ''}
    <div>${group(text('subjects'),subjectRows)}${group(text('personal'),collectionRows)}</div></div>`;
}

function reviewQueue(data,resolveTopic,text) {
  const groups = reviewGroups(data);
  const grades = [['again',t('Ulang','Again')],['hard',t('Sulit','Hard')],['good',t('Baik','Good')],['easy',t('Mudah','Easy')]];
  return `<section id="reviews" class="review-queue"><h2>${t('Jadwal ulasan','Scheduled reviews')}</h2>
    <p>${t('Ingat kembali tanpa melihat materi. Nilai ingatan Anda untuk menjadwalkan ulasan berikutnya.','Recall the topic from memory. Rate your recall to schedule the next review. Mastery stays under your control.')}</p>
    ${[['overdue',t('Terlambat','Overdue')],['due',t('Hari ini','Due today')],['upcoming',t('Mendatang','Upcoming')],['recent',t('Terakhir diulas','Recently reviewed')]].map(([key,label])=>{
      const recent = key==='recent';
      const rows = recent ? groups.recent.slice(0,10) : groups[key];
      return `<details ${!recent && key!=='upcoming' && rows.length ? 'open':''}><summary>${label} · ${rows.length}</summary>
        ${rows.map(r=>`<div class="review-row">${topicRow(r.topic,recent ? r.last+' · '+grades.find(g=>g[0]===r.grade)?.[1] : r.due,resolveTopic(r.topic))}
          ${recent ? '' : `<div><button class="btn quiet" data-action="study" data-topic="${esc(r.topicId)}">${text('study')}</button>
            ${grades.map(([grade,title])=>`<button class="btn quiet" data-action="grade" data-grade="${grade}" data-topic="${esc(r.topicId)}">${title}</button>`).join('')}</div>`}</div>`).join('')}</details>`;
    }).join('')}</section>`;
}

export function masteryView(data,text,filter,catalog = new Map()) {
  const topics = active(data);
  const {resolveSubject, resolveTopic} = localizedLibraryTitles(catalog);
  const mastery = new Map(data.mastery.map(record => [record.topicId,record.level]));
  const count = topics.filter(topic => mastery.get(topic.id) === 'mastered').length;
  const dates = new Map((data.reviews || []).map(r=>[r.topicId,r.due]));
  const rows = topics.filter(topic => !filter || (mastery.get(topic.id) || 'unlearned') === filter);
  return `<section class="odd-page-intro"><h1>${text('mastery')}</h1>
    ${topics.length ? `<label class="mastery-overview">${text('mastered')} ${count} / ${topics.length}
      <progress value="${count}" max="${topics.length}"></progress></label>` : ''}</section>
    ${topics.length ? reviewQueue(data,resolveTopic,text) : ''}
    <div class="review-actions"><select id="review-filter" class="review-filter" aria-label="${text('level')}"><option value="">${text('all')}</option>
    ${levels.map(([id,key])=>`<option value="${id}" ${filter===id?'selected':''}>${text(key)}</option>`).join('')}</select>
    <a href="${FOCUS_HOME}#progress">${t('Hasil latihan di Focus','Practice results in Focus')}</a></div>
    <div class="row-list">${rows.map(topic => {
      const sub = data.subjects.find(s => s.id === topic.subjectId);
      const date = dates.get(topic.id) || '';
      return `<div class="review-row" id="review-${esc(topic.id)}">${topicRow(topic, [sub ? resolveSubject(sub) : '',
        text(levelKeys.get(mastery.get(topic.id)) || 'notStarted')].filter(Boolean).join(' · '), resolveTopic(topic))}
        <div>${levelSelect(topic.id,data,text)}
          <label>${text('review')} <input type="date" data-action="schedule" data-topic="${esc(topic.id)}" value="${esc(date)}"></label>
          <button class="btn quiet" data-action="schedule-now" data-topic="${esc(topic.id)}">${t('Hari ini','Today')}</button></div></div>`;
    }).join('') ||
      `<div class="odd-empty">${filter ? text('noResults') : text('masteryEmpty')}
      ${filter ? `<a href="${workspaceHref('/mastery')}">${text('all')}</a>` : `<a href="${workspaceHref('/library')}">${text('addTopic')}</a>`}</div>`}</div>`;
}

export function roadmapView(data,text,entries,{saved,busy,error,catalog = null}) {
  const rows = active(data);
  const {resolveSubject, resolveTopic} = localizedLibraryTitles(catalog);
  const subjectLabel = topic => {
    const sub = data.subjects.find(s => s.id === topic.subjectId);
    return sub ? resolveSubject(sub) : subject(data, topic);
  };
  const title = id => {
    const topic = data.topics.find(x => x.id === id);
    return topic ? resolveTopic(topic) : id;
  };
  const plans = data.roadmaps;
  const feedback = error ? `<p role="status">${esc(error)}</p><button class="btn quiet" data-action="retry-roadmaps">${text('retry')}</button>`
    : busy ? `<p role="status">${text('loading')}</p>` : '';
  const official = entries.map(entry => `<article class="roadmap-row">
    ${subjectCover(entry)}
    <div><h3>${esc(catalogTitle(entry))}</h3><span class="odd-card-meta">${entry.topics?.length || 0} ${text('steps')}</span></div>
    <div class="odd-card-actions"><button type="button" class="btn quiet" data-action="detail" data-id="${esc(entry.id)}"
      aria-label="${text('open')} — ${esc(catalogTitle(entry))}">${text('open')}</button>
    ${saved(entry) ? `<span class="saved-mark">${text('saved')}</span>` : ''}</div>
  </article>`).join('');
  return heading(text('roadmaps'),t('Pilih subjek dan mulai dari tingkat yang sesuai.','Choose a subject and start at the level that suits you.')) +
    `<div class="odd-section-heading"><h2>${t('Jalur resmi','Official roadmaps')}</h2>
        <a href="#personal">${t('Jalur pribadi','Personal roadmaps')}</a></div>
      ${feedback}${official ? `<div class="official-roadmaps">
        <div class="roadmap-index">${official}</div>
        <div class="roadmap-preview" id="roadmap-preview" hidden></div>
      </div>` : ''}
      <div class="odd-section-heading"><h2 id="personal">${t('Jalur pribadi','Personal roadmaps')}</h2></div>` +
    `<details class="new-roadmap"><summary>${t("Buat jalur belajar","Create a roadmap")}</summary><form class="roadmap-form" data-form="roadmap">
      <label>${text('roadmapTitle')}<input name="title" required maxlength="160"></label>
      <label>${t("Target selesai","Target date")}<input type="date" name="target"></label>
      <div class="roadmap-topics">${rows.map(topic=>`<label><input type="checkbox" name="topicIds" value="${esc(topic.id)}">
        <span>${esc(subjectLabel(topic))} — ${esc(resolveTopic(topic))}</span></label>`).join('') || `<a href="${workspaceHref('/library')}">${text('addTopic')}</a>`}</div>
      <label><input type="checkbox" name="requires"> ${t('Jadikan setiap topik prasyarat untuk topik berikutnya','Require mastery of each topic before the next')}</label>
      <button class="btn strong" ${rows.length?'':'disabled'}>${text('add')}</button>
    </form></details>
    <div class="odd-grid">${plans.map(plan=>{
      const next = nextTopic(plan.topicIds,data.mastery,plan.prerequisites);
      return `<article class="odd-card">
        <h2>${esc(plan.title)}</h2><p>${next ? t('Topik berikutnya','Next topic')+' — '+esc(title(next)) : text('mastered')}</p>
        <p>${plan.topicIds.filter(id=>data.mastery.some(m=>m.topicId===id && m.level==='mastered')).length}/${plan.topicIds.length} ${text('mastered')}
          ${plan.target ? ' · '+esc(plan.target)+(plan.target<todayLocal() && next ? t(' (terlambat)',' (overdue)') : '') : ''}</p>
        ${next ? `<button class="btn strong" data-action="study" data-topic="${esc(next)}">${text('study')}</button>`:''}
        <button class="btn quiet" data-action="duplicate-plan" data-id="${esc(plan.id)}">${t('Salin','Duplicate')}</button>
        <form data-form="edit-plan" data-id="${esc(plan.id)}" class="roadmap-form">
          <label>${text('roadmapTitle')}<input required maxlength="160" name="title" value="${esc(plan.title)}"></label>
          <label>${t('Target selesai','Target date')}<input type="date" name="target" value="${esc(plan.target || '')}"></label>
          <button class="btn quiet">${text('save')}</button>
        </form>
        <ol class="roadmap-steps">${plan.topicIds.map((id,index)=>{
          const prerequisites = plan.prerequisites.filter(p=>p.topicId===id).map(p=>title(p.requiresTopicId));
          return `<li><button data-action="topic-detail" data-topic="${esc(id)}">${esc(title(id))}</button>
            ${index ? `<button class="btn quiet" data-action="move-up" data-id="${esc(plan.id)}" data-topic="${esc(id)}">↑ ${t('Naik','Move up')}</button>`:''}
            ${prerequisites.length ? '<p>'+text('prerequisites')+' — '+esc(prerequisites.join(', '))+'</p>' : ''}</li>`;
        }).join('')}</ol></article>`;
    }).join('') || `<div class="odd-empty">${t('Belum ada jalur pribadi.','You have no personal roadmaps yet.')}</div>`}</div>`;
}

export function archiveView(data) {
  const snapshot = data.legacy.snapshot?.doc || data.legacy.snapshot;
  if (!snapshot) return '';
  const timer=snapshot.timer || {};
  const end=data.legacy.finishedAt;
  const recovered=end && Number.isFinite(timer.startedAt) && end>timer.startedAt
    ? [{start:timer.startedAt, end, durationMs:end-timer.startedAt,subjectId:timer.subjectId,runId:timer.runId}] : [];
  const sessions = [...(snapshot.sessions||[]),...recovered];
  return `<details class="odd-recovery"><summary>${t('Arsip lama — hanya baca','Previous workspace — read only')}</summary>
    <p>${t('Arsip ini tidak memengaruhi statistik Focus.','This archive does not affect Focus statistics.')}</p>
    ${[ [t('Sesi','Sessions'),sessions],[t('Tugas','Tasks'),snapshot.tasks],[t('Target','Goals'),snapshot.settings],
    [t('Catatan dan koreksi','Notes and corrections'),snapshot.learning],[t('Penguasaan','Mastery'),data.legacy.stageRecords.filter(r=>r.flags.some(Boolean))],
    [t('Timer lama','Previous timer'),{...timer,finishedAt:end,decision:data.legacy.timerDecision}] ].map(([label,value])=>`<details><summary>${label}</summary><pre>${esc(JSON.stringify(value,null,2))}</pre></details>`).join('')}
  </details>`;
}
