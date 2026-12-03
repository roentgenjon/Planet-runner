-- Online-Konten: ein Spieler pro Name (eindeutig, ohne Groß-/Kleinschreibung), eigene Insel pro Spieler.
CREATE TABLE IF NOT EXISTS players (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,                 -- Anzeigename
  name_key   TEXT    NOT NULL UNIQUE,          -- normalisiert (klein, ohne Leer-/Unter-/Bindestriche)
  token_hash TEXT    NOT NULL UNIQUE,          -- SHA-256 des Geräte-Codes (der Code selbst wird nie gespeichert)
  banned     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,                 -- Unix-Zeit in ms
  last_seen  INTEGER NOT NULL,
  rev        INTEGER NOT NULL DEFAULT 0,       -- steigt bei jeder Admin-Änderung an der Insel
  save       TEXT,                             -- Spielstand als JSON (NULL = noch keine Insel)
  save_at    INTEGER,
  plates     INTEGER NOT NULL DEFAULT 0,       -- gekaufte Platten (für die Spielerliste)
  wood       INTEGER NOT NULL DEFAULT 0,
  stone      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_players_plates ON players (plates DESC);

-- Befehle des Admins an einen Spieler (Geschenke, Upgrades, Nachrichten); der Spieler-Client wendet sie an und bestätigt sie.
CREATE TABLE IF NOT EXISTS commands (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  type       TEXT    NOT NULL,
  data       TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_commands_player ON commands (player_id, id);

-- Rate Limiting für Registrierungen (pro IP-Hash, kurz gespeichert).
CREATE TABLE IF NOT EXISTS api_limits (
  ip_hash TEXT    NOT NULL,
  kind    TEXT    NOT NULL,
  ts      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_limits ON api_limits (ip_hash, kind, ts);
