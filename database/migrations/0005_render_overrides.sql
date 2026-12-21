-- 0005_render_overrides: per-project render enhancement overrides (T-46).
ALTER TABLE projects ADD COLUMN render_overrides_json TEXT NOT NULL DEFAULT '{}';
