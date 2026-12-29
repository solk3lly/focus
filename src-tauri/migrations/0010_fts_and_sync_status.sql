-- Schema v10: Global FTS5 search index, persisted calendar sync status, and timer start timestamp.

ALTER TABLE calendar_source ADD COLUMN last_error TEXT;
ALTER TABLE calendar_source ADD COLUMN skipped_events INTEGER NOT NULL DEFAULT 0;
ALTER TABLE timer_checkpoint ADD COLUMN started_at_utc TEXT;

CREATE VIRTUAL TABLE search_index USING fts5(
    kind UNINDEXED,
    entity_id UNINDEXED,
    roadmap_id UNINDEXED,
    title,
    subtitle,
    body,
    tokenize='unicode61 remove_diacritics 2'
);

-- Roadmap & Roadmap Scratchpad triggers
CREATE TRIGGER trg_search_roadmap_ai AFTER INSERT ON roadmap BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('roadmap', NEW.id, NEW.id, NEW.name, COALESCE(NEW.description, ''), '');
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'roadmap_scratchpad', NEW.id, NEW.id, NEW.name, 'Roadmap scratchpad', NEW.scratchpad
    WHERE TRIM(COALESCE(NEW.scratchpad, '')) != '';
END;

CREATE TRIGGER trg_search_roadmap_au AFTER UPDATE ON roadmap BEGIN
    DELETE FROM search_index WHERE kind IN ('roadmap', 'roadmap_scratchpad') AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('roadmap', NEW.id, NEW.id, NEW.name, COALESCE(NEW.description, ''), '');
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'roadmap_scratchpad', NEW.id, NEW.id, NEW.name, 'Roadmap scratchpad', NEW.scratchpad
    WHERE TRIM(COALESCE(NEW.scratchpad, '')) != '';
END;

CREATE TRIGGER trg_search_roadmap_bd BEFORE DELETE ON roadmap BEGIN
    DELETE FROM search_index WHERE roadmap_id = OLD.id;
END;

-- Milestone triggers (keep topic subtitles fresh & clean up cascaded topics)
CREATE TRIGGER trg_search_milestone_au AFTER UPDATE OF title ON milestone BEGIN
    DELETE FROM search_index
    WHERE kind IN ('topic', 'topic_note')
      AND entity_id IN (SELECT id FROM topic WHERE milestone_id = NEW.id);
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic', t.id, NEW.roadmap_id, t.title, NEW.title, ''
    FROM topic t WHERE t.milestone_id = NEW.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic_note', t.id, NEW.roadmap_id, t.title, NEW.title,
           COALESCE(t.notes_markdown, '') || ' ' || CASE WHEN t.resources_json = '[]' THEN '' ELSE COALESCE(t.resources_json, '') END
    FROM topic t
    WHERE t.milestone_id = NEW.id
      AND (TRIM(COALESCE(t.notes_markdown, '')) != ''
           OR (t.resources_json IS NOT NULL AND TRIM(t.resources_json) != '' AND TRIM(t.resources_json) != '[]'));
END;

CREATE TRIGGER trg_search_milestone_bd BEFORE DELETE ON milestone BEGIN
    DELETE FROM search_index
    WHERE kind IN ('topic', 'topic_note')
      AND entity_id IN (SELECT id FROM topic WHERE milestone_id = OLD.id);
END;

-- Topic & Topic Notes/Resources triggers
CREATE TRIGGER trg_search_topic_ai AFTER INSERT ON topic BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic', NEW.id, m.roadmap_id, NEW.title, m.title, ''
    FROM milestone m WHERE m.id = NEW.milestone_id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic_note', NEW.id, m.roadmap_id, NEW.title, m.title,
           COALESCE(NEW.notes_markdown, '') || ' ' || CASE WHEN NEW.resources_json = '[]' THEN '' ELSE COALESCE(NEW.resources_json, '') END
    FROM milestone m
    WHERE m.id = NEW.milestone_id
      AND (TRIM(COALESCE(NEW.notes_markdown, '')) != ''
           OR (NEW.resources_json IS NOT NULL AND TRIM(NEW.resources_json) != '' AND TRIM(NEW.resources_json) != '[]'));
END;

CREATE TRIGGER trg_search_topic_au AFTER UPDATE ON topic BEGIN
    DELETE FROM search_index WHERE kind IN ('topic', 'topic_note') AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic', NEW.id, m.roadmap_id, NEW.title, m.title, ''
    FROM milestone m WHERE m.id = NEW.milestone_id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    SELECT 'topic_note', NEW.id, m.roadmap_id, NEW.title, m.title,
           COALESCE(NEW.notes_markdown, '') || ' ' || CASE WHEN NEW.resources_json = '[]' THEN '' ELSE COALESCE(NEW.resources_json, '') END
    FROM milestone m
    WHERE m.id = NEW.milestone_id
      AND (TRIM(COALESCE(NEW.notes_markdown, '')) != ''
           OR (NEW.resources_json IS NOT NULL AND TRIM(NEW.resources_json) != '' AND TRIM(NEW.resources_json) != '[]'));
END;

CREATE TRIGGER trg_search_topic_ad AFTER DELETE ON topic BEGIN
    DELETE FROM search_index WHERE kind IN ('topic', 'topic_note') AND entity_id = OLD.id;
END;

-- Roadmap Resource triggers
CREATE TRIGGER trg_search_resource_ai AFTER INSERT ON resource BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('resource', NEW.id, NEW.roadmap_id, NEW.title, NEW.type, NEW.url);
END;

CREATE TRIGGER trg_search_resource_au AFTER UPDATE ON resource BEGIN
    DELETE FROM search_index WHERE kind = 'resource' AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('resource', NEW.id, NEW.roadmap_id, NEW.title, NEW.type, NEW.url);
END;

CREATE TRIGGER trg_search_resource_ad AFTER DELETE ON resource BEGIN
    DELETE FROM search_index WHERE kind = 'resource' AND entity_id = OLD.id;
END;

-- One-off Task triggers
CREATE TRIGGER trg_search_task_ai AFTER INSERT ON one_off_task BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('task', NEW.id, '', NEW.title, NEW.date, COALESCE(NEW.time, ''));
END;

CREATE TRIGGER trg_search_task_au AFTER UPDATE ON one_off_task BEGIN
    DELETE FROM search_index WHERE kind = 'task' AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('task', NEW.id, '', NEW.title, NEW.date, COALESCE(NEW.time, ''));
END;

CREATE TRIGGER trg_search_task_ad AFTER DELETE ON one_off_task BEGIN
    DELETE FROM search_index WHERE kind = 'task' AND entity_id = OLD.id;
END;

-- Schedule triggers
CREATE TRIGGER trg_search_schedule_ai AFTER INSERT ON schedule BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('schedule', NEW.id, COALESCE(NEW.roadmap_id, ''), NEW.title, NEW.kind, COALESCE(NEW.date, '') || ' ' || NEW.start_time || '-' || NEW.end_time);
END;

CREATE TRIGGER trg_search_schedule_au AFTER UPDATE ON schedule BEGIN
    DELETE FROM search_index WHERE kind = 'schedule' AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('schedule', NEW.id, COALESCE(NEW.roadmap_id, ''), NEW.title, NEW.kind, COALESCE(NEW.date, '') || ' ' || NEW.start_time || '-' || NEW.end_time);
END;

CREATE TRIGGER trg_search_schedule_ad AFTER DELETE ON schedule BEGIN
    DELETE FROM search_index WHERE kind = 'schedule' AND entity_id = OLD.id;
END;

-- Session triggers
CREATE TRIGGER trg_search_session_ai AFTER INSERT ON session BEGIN
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('session', NEW.id, COALESCE(NEW.roadmap_id, ''), NEW.title, NEW.local_date || ' ' || NEW.mode, COALESCE(NEW.notes, ''));
END;

CREATE TRIGGER trg_search_session_au AFTER UPDATE ON session BEGIN
    DELETE FROM search_index WHERE kind = 'session' AND entity_id = OLD.id;
    INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
    VALUES ('session', NEW.id, COALESCE(NEW.roadmap_id, ''), NEW.title, NEW.local_date || ' ' || NEW.mode, COALESCE(NEW.notes, ''));
END;

CREATE TRIGGER trg_search_session_ad AFTER DELETE ON session BEGIN
    DELETE FROM search_index WHERE kind = 'session' AND entity_id = OLD.id;
END;

-- Backfill existing records into search_index
INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'roadmap', id, id, name, COALESCE(description, ''), '' FROM roadmap;

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'roadmap_scratchpad', id, id, name, 'Roadmap scratchpad', scratchpad
FROM roadmap WHERE TRIM(COALESCE(scratchpad, '')) != '';

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'topic', t.id, m.roadmap_id, t.title, m.title, ''
FROM topic t JOIN milestone m ON m.id = t.milestone_id;

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'topic_note', t.id, m.roadmap_id, t.title, m.title,
       COALESCE(t.notes_markdown, '') || ' ' || CASE WHEN t.resources_json = '[]' THEN '' ELSE COALESCE(t.resources_json, '') END
FROM topic t JOIN milestone m ON m.id = t.milestone_id
WHERE TRIM(COALESCE(t.notes_markdown, '')) != ''
   OR (t.resources_json IS NOT NULL AND TRIM(t.resources_json) != '' AND TRIM(t.resources_json) != '[]');

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'resource', id, roadmap_id, title, type, url FROM resource;

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'task', id, '', title, date, COALESCE(time, '') FROM one_off_task;

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'schedule', id, COALESCE(roadmap_id, ''), title, kind, COALESCE(date, '') || ' ' || start_time || '-' || end_time FROM schedule;

INSERT INTO search_index (kind, entity_id, roadmap_id, title, subtitle, body)
SELECT 'session', id, COALESCE(roadmap_id, ''), title, local_date || ' ' || mode, COALESCE(notes, '') FROM session;
