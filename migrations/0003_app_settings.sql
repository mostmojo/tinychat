-- Credentials and setup progress saved from the dashboard's setup wizard.
-- Worker secrets with the same meaning always take precedence over these rows.
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
