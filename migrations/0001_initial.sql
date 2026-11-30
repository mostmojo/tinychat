CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT NOT NULL UNIQUE COLLATE NOCASE,
  reply TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'word' CHECK (match_mode IN ('word', 'contains', 'exact')),
  sources TEXT NOT NULL DEFAULT '["comment","dm"]',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  rule_id INTEGER,
  source TEXT NOT NULL,
  sender_id TEXT,
  sender_username TEXT,
  incoming_text TEXT,
  status TEXT NOT NULL,
  response_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (rule_id) REFERENCES rules(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS deliveries_created_at_idx ON deliveries(created_at DESC);

INSERT OR IGNORE INTO rules (keyword, reply, match_mode, sources) VALUES
  ('brain', 'Here’s the brain resource I promised 🧠\n\nhttps://example.com/brain', 'word', '["comment","dm"]'),
  ('swipe', 'Here you go — the swipe file I promised.\n\nhttps://example.com/swipe', 'word', '["comment","dm"]'),
  ('micro', 'Here’s the micro-offer resource.\n\nhttps://example.com/micro', 'word', '["comment","dm"]');
