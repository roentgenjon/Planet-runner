-- Rate Limiting pro IP (gehashed, nur kurz gespeichert): max. 5 Submits pro Minute.
CREATE TABLE IF NOT EXISTS rate_limits (
  ip_hash TEXT    NOT NULL,
  ts      INTEGER NOT NULL -- Unix-Zeit in Millisekunden
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_ip_ts ON rate_limits (ip_hash, ts);
CREATE INDEX IF NOT EXISTS idx_rate_limits_ts ON rate_limits (ts);
