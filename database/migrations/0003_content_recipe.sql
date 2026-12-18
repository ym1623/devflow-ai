-- 0003_content_recipe: account-level content style + recipe snapshot on projects.
-- style_json:  {"tone":"干货","sentenceStyle":"balanced","goldenLineDensity":"medium"}
-- recipe_json: the effective recipe used when the project script was created.
ALTER TABLE projects ADD COLUMN recipe_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE accounts ADD COLUMN style_json TEXT NOT NULL DEFAULT '{}';
