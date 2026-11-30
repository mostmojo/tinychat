CREATE TABLE IF NOT EXISTS comment_reply_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  reply_text TEXT NOT NULL CHECK (length(reply_text) BETWEEN 1 AND 500),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO comment_reply_settings (id, enabled, reply_text)
VALUES (1, 1, 'Sent! Check your DMs');
