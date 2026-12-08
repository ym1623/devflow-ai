-- 0002_project_outro: the end-card (片尾 CTA) shipped after the first release.
-- Databases created before migrations already carry these columns; the runner
-- records the version as applied when SQLite reports "duplicate column name".

ALTER TABLE projects ADD COLUMN outro_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN outro_text TEXT NOT NULL DEFAULT '';
