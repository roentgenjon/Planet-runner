import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveAllowedOrigin } from '../src/cors.ts';
import { maxScoreForRound, minScoreForRound, validateSubmission } from '../src/validation.ts';

const ok = (body: unknown) => validateSubmission(body);

test('realistische Runde 3: 400 Punkte in 75 s', () => {
  // Runde 1: 7 Kristalle × 10, Runde 2: 9 × 20, Runde 3: 5 × 30 = 70 + 180 + 150
  const r = ok({ name: 'Ada', score: 400, round: 3, duration_ms: 75_000 });
  assert.equal(r.ok, true);
});

test('Runde 1 ohne Punkte ist nicht erlaubt (score >= 1)', () => {
  assert.equal(ok({ name: 'Ada', score: 0, round: 1, duration_ms: 10_000 }).ok, false);
});

test('absurd hoher Score in kurzer Zeit wird abgelehnt', () => {
  assert.equal(ok({ name: 'Cheater', score: 999_999, round: 1, duration_ms: 5_000 }).ok, false);
  assert.equal(ok({ name: 'Cheater', score: 5_000, round: 2, duration_ms: 10_000 }).ok, false);
});

test('Score muss zur Runde passen (untere/obere Schranke)', () => {
  assert.equal(minScoreForRound(1), 0);
  assert.equal(minScoreForRound(2), 70);
  assert.equal(maxScoreForRound(1), 60); // 6 Kristalle × 10, Runde noch nicht beendet
  assert.equal(ok({ name: 'A', score: 61, round: 1, duration_ms: 60_000 }).ok, false);
  assert.equal(ok({ name: 'A', score: 60, round: 1, duration_ms: 60_000 }).ok, true);
  // Runde 5 mit nur 10 Punkten ist unmöglich
  assert.equal(ok({ name: 'A', score: 10, round: 5, duration_ms: 300_000 }).ok, false);
});

test('Runde ist bei zu kurzer Spielzeit unplausibel', () => {
  const min = minScoreForRound(8);
  assert.equal(ok({ name: 'Speed', score: min + 10, round: 8, duration_ms: 8_000 }).ok, false);
  assert.equal(ok({ name: 'Speed', score: min + 10, round: 8, duration_ms: 300_000 }).ok, true);
});

test('Namensregeln', () => {
  const base = { score: 50, round: 1, duration_ms: 60_000 };
  assert.equal(ok({ ...base, name: '' }).ok, false);
  assert.equal(ok({ ...base, name: '   ' }).ok, false);
  assert.equal(ok({ ...base, name: 'a'.repeat(17) }).ok, false);
  assert.equal(ok({ ...base, name: 'a'.repeat(16) }).ok, true);
  assert.equal(ok({ ...base, name: 'Jürgen_42-x' }).ok, true);
  assert.equal(ok({ ...base, name: 'Zoë Müller' }).ok, true);
  assert.equal(ok({ ...base, name: '<script>' }).ok, false);
  assert.equal(ok({ ...base, name: "x'; DROP TABLE scores;--" }).ok, false);
  assert.equal(ok({ ...base, name: 'emoji😀' }).ok, false);
  assert.equal(ok({ ...base, name: 'tab\tname' }).ok, false);
  assert.equal(ok({ ...base, name: 42 as unknown as string }).ok, false);
  // trimmt Leerzeichen
  const r = ok({ ...base, name: '  Max  ' });
  assert.equal(r.ok && r.value.name, 'Max');
});

test('Typen und Wertebereiche', () => {
  const base = { name: 'Ada', score: 50, round: 1, duration_ms: 60_000 };
  assert.equal(ok(null).ok, false);
  assert.equal(ok([]).ok, false);
  assert.equal(ok({ ...base, score: 50.5 }).ok, false);
  assert.equal(ok({ ...base, score: '50' }).ok, false);
  assert.equal(ok({ ...base, score: NaN }).ok, false);
  assert.equal(ok({ ...base, round: 0 }).ok, false);
  assert.equal(ok({ ...base, round: 1000 }).ok, false);
  assert.equal(ok({ ...base, duration_ms: 100 }).ok, false);
  assert.equal(ok({ ...base, duration_ms: 10 ** 12 }).ok, false);
});

test('CORS: nur konfigurierte Origin + localhost', () => {
  const allowed = 'https://roentgenjon.github.io';
  assert.equal(resolveAllowedOrigin('https://roentgenjon.github.io', allowed), 'https://roentgenjon.github.io');
  assert.equal(resolveAllowedOrigin('http://localhost:5173', allowed), 'http://localhost:5173');
  assert.equal(resolveAllowedOrigin('http://127.0.0.1:8080', allowed), 'http://127.0.0.1:8080');
  assert.equal(resolveAllowedOrigin('https://evil.example', allowed), null);
  assert.equal(resolveAllowedOrigin('https://roentgenjon.github.io.evil.example', allowed), null);
  assert.equal(resolveAllowedOrigin('http://localhost.evil.example', allowed), null);
  assert.equal(resolveAllowedOrigin(null, allowed), null);
  // Slash am Ende der Konfiguration wird toleriert
  assert.equal(resolveAllowedOrigin('https://a.github.io', 'https://a.github.io/'), 'https://a.github.io');
});
