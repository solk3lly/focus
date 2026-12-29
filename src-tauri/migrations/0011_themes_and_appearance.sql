-- NOTE (Domain Isolation):
-- `appearance_settings` and `custom_theme` live in dedicated tables separate
-- from study data (`settings`, roadmaps, sessions, schedules, etc.).
-- `wipe_user_tables` MUST NOT delete these tables; they are only cleared when
-- the user explicitly ticks "Also delete custom themes" in Clear all data.

CREATE TABLE appearance_settings (
    id                     TEXT PRIMARY KEY,
    singleton_guard        INTEGER NOT NULL UNIQUE DEFAULT 1 CHECK (singleton_guard = 1),
    active_theme_id        TEXT NOT NULL DEFAULT 'dark',
    default_dark_theme_id  TEXT NOT NULL DEFAULT 'dark',
    default_light_theme_id TEXT NOT NULL DEFAULT 'light',
    accent_override        TEXT,
    ui_font                TEXT NOT NULL DEFAULT 'inter'
                           CHECK (ui_font IN ('inter', 'plus-jakarta-sans', 'nunito', 'lora', 'system')),
    timer_font             TEXT NOT NULL DEFAULT 'jetbrains-mono'
                           CHECK (timer_font IN ('jetbrains-mono', 'ibm-plex-mono', 'match-ui')),
    density                TEXT NOT NULL DEFAULT 'comfortable'
                           CHECK (density IN ('compact', 'comfortable', 'spacious')),
    surface_contrast       TEXT NOT NULL DEFAULT 'default'
                           CHECK (surface_contrast IN ('soft', 'default', 'crisp')),
    sidebar_style          TEXT NOT NULL DEFAULT 'tinted'
                           CHECK (sidebar_style IN ('tinted', 'flat')),
    updated_at             TEXT NOT NULL
);

CREATE TABLE custom_theme (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    author         TEXT,
    base           TEXT NOT NULL CHECK (base IN ('dark', 'light')),
    colors_json    TEXT NOT NULL,
    swatches_json  TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);
