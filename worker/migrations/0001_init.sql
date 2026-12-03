-- Highscores für Tiny Planet Runner
CREATE TABLE IF NOT EXISTS scores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  score       INTEGER NOT NULL,
  round       INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at  INTEGER NOT NULL -- Unix-Zeit in Millisekunden
);

CREATE INDEX IF NOT EXISTS idx_scores_score_desc ON scores (score DESC);
