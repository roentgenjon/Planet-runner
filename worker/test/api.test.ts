import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { type Env } from '../src/index.ts';
import { createDb } from './d1.ts';

const ORIGIN = 'https://roentgenjon.github.io';

function setup() {
  const env: Env = { DB: createDb(), ALLOWED_ORIGIN: ORIGIN, ADMIN_NAME: 'Entity_2806' };
  async function call(method: string, path: string, opts: { token?: string; body?: unknown; origin?: string | null } = {}) {
    const headers: Record<string, string> = {};
    if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    headers['CF-Connecting-IP'] = '203.0.113.7';
    const res = await worker.fetch(
      new Request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }),
      env,
    );
    const text = await res.text();
    return { status: res.status, headers: res.headers, data: text ? (JSON.parse(text) as Record<string, any>) : null };
  }
  async function register(name: string) {
    const r = await call('POST', '/api/register', { body: { name } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data as { name: string; token: string; admin: boolean; rev: number };
  }
  return { env, call, register };
}

/** Ein gültiger, kleiner Spielstand */
function save(extra = 0, wood = 5) {
  const plates = [{ id: 1, kind: 'start', dir: [0, 0, 1], axis: [0, 1, 0], hp: 1 }];
  for (let i = 0; i < extra; i++) plates.push({ id: 2 + i, kind: 'wood', dir: [0, 0.1 * (i + 1), 1], axis: [0, 1, 0], hp: 1, paid: { wood: 4, stone: 0 } } as never);
  return {
    v: 1,
    savedAt: Date.now(),
    wood,
    stone: 2,
    dayTime: 9,
    home: [0, 0, 1],
    player: { up: [0, 0, 1], heading: [0, 1, 0], facing: [1, 0, 0] },
    plates,
    nodes: [{ kind: 'tree', plate: 1, dir: [0, 0, 1], yaw: 0, scale: 1, state: 'idle', grow: 1, respawnT: 0, seed: 1 }],
    tools: { axe: 2 },
  };
}

test('Registrieren: Name nur einmal, ohne Groß-/Kleinschreibung und Trennzeichen', async () => {
  const { call, register } = setup();
  const a = await register('Ada Lovelace');
  assert.equal(a.admin, false);
  assert.match(a.token, /^[0-9a-f]{64}$/);
  for (const dup of ['ada lovelace', 'ADA_LOVELACE', 'Ada-Lovelace', 'adalovelace']) {
    const r = await call('POST', '/api/register', { body: { name: dup } });
    assert.equal(r.status, 409, dup);
    assert.equal(r.data?.code, 'name_taken');
  }
});

test('Namen werden geprüft (Länge, Zeichen, reservierte Rollen)', async () => {
  const { call } = setup();
  for (const bad of ['ab', 'x'.repeat(17), 'Hallo!', 'Аdа' /* kyrillisch */, '___', 'Admin', 'System', '<b>x</b>']) {
    const r = await call('POST', '/api/register', { body: { name: bad } });
    assert.equal(r.status, 400, bad);
  }
  assert.equal((await call('POST', '/api/register', { body: {} })).status, 400);
});

test('Wer Entity_2806 zuerst registriert, ist Admin – ein Doppelgänger nicht', async () => {
  const { call, register } = setup();
  const admin = await register('Entity_2806');
  assert.equal(admin.admin, true);
  const clone = await call('POST', '/api/register', { body: { name: 'entity 2806' } });
  assert.equal(clone.status, 409);
  const me = await call('GET', '/api/me', { token: admin.token });
  assert.equal(me.data?.admin, true);
});

test('Ohne gültigen Code gibt es keinen Zugriff', async () => {
  const { call } = setup();
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: 'a'.repeat(64) })).status, 401);
  assert.equal((await call('GET', '/api/players', { token: 'zzz' })).status, 401);
});

test('Fremde Origins werden abgelehnt, GitHub-Pages und localhost sind erlaubt', async () => {
  const { call } = setup();
  assert.equal((await call('POST', '/api/register', { origin: 'https://evil.example', body: { name: 'Mallory' } })).status, 403);
  assert.equal((await call('POST', '/api/register', { origin: 'http://localhost:5173', body: { name: 'Dev Tester' } })).status, 201);
  const pre = await call('OPTIONS', '/api/save');
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers') ?? '', /Authorization/);
  assert.match(pre.headers.get('Access-Control-Allow-Methods') ?? '', /PUT/);
});

test('Spielstand speichern und laden, Revision schützt vor Überschreiben', async () => {
  const { call, register } = setup();
  const p = await register('Pia');
  assert.equal((await call('GET', '/api/me?rev=0', { token: p.token })).data?.save, undefined);
  const first = await call('GET', '/api/me', { token: p.token });
  assert.equal(first.data?.save, null);

  const put = await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: save(3, 40) } });
  assert.equal(put.status, 200);
  const me = await call('GET', '/api/me', { token: p.token });
  assert.equal(me.data?.save.wood, 40);
  assert.equal(me.data?.save.plates.length, 4);

  // zu schnell hintereinander
  const fast = await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: save(3, 41) } });
  assert.equal(fast.status, 429);

  // kaputte Daten
  const bad = await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: { v: 1 } } });
  assert.equal(bad.status, 400);
  const evil = save();
  (evil as any).plates[0].kind = 'lava';
  assert.equal((await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: evil } })).status, 400);
});

test('Fremde Felder im Spielstand werden entfernt, Mengen begrenzt', async () => {
  const { call, register, env } = setup();
  const p = await register('Pia');
  const s = save(1, 5) as any;
  s.wood = 10_000_000;
  s.__proto__x = 'x';
  s.hack = '<script>';
  s.tools = { axe: 99, boots: 0, bogus: 3 };
  assert.equal((await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: s } })).status, 200);
  const row = await env.DB.prepare('SELECT save FROM players WHERE name_key = ?1').bind('pia').first<{ save: string }>();
  const stored = JSON.parse(row!.save);
  assert.equal(stored.hack, undefined);
  assert.equal(stored.wood, 99_999);
  assert.deepEqual(stored.tools, { axe: 4, boots: 1 });
});

test('Spielerliste und Besuch: jeder sieht die Inseln, gesperrte Spieler nur der Admin', async () => {
  const { call, register } = setup();
  const admin = await register('Entity_2806');
  const a = await register('Anna');
  const b = await register('Ben');
  await call('PUT', '/api/save', { token: a.token, body: { rev: 0, save: save(4) } });
  await call('PUT', '/api/save', { token: b.token, body: { rev: 0, save: save(1) } });

  const list = await call('GET', '/api/players', { token: b.token });
  const names = (list.data?.players as Array<{ name: string }>).map((p) => p.name);
  assert.deepEqual(names, ['Anna', 'Ben', 'Entity_2806']); // nach Platten sortiert
  assert.equal(list.data?.players[0].wood, undefined, 'normale Spieler sehen keine Vorräte');
  assert.equal(list.data?.players[0].plates, 4);

  const visit = await call('GET', '/api/players/anna/island', { token: b.token });
  assert.equal(visit.status, 200);
  assert.equal(visit.data?.save.plates.length, 5);
  assert.equal((await call('GET', '/api/players/Entity_2806/island', { token: b.token })).status, 404, 'Admin ohne Insel');
  assert.equal((await call('GET', '/api/players/niemand/island', { token: b.token })).status, 404);

  await call('POST', '/api/admin/players/Anna/ban', { token: admin.token, body: { banned: true } });
  const after = await call('GET', '/api/players', { token: b.token });
  assert.equal((after.data?.players as unknown[]).length, 2);
  const adminView = await call('GET', '/api/players', { token: admin.token });
  assert.equal((adminView.data?.players as Array<{ name: string; banned: boolean }>).find((p) => p.name === 'Anna')?.banned, true);
  assert.equal((await call('GET', '/api/players/Anna/island', { token: b.token })).status, 404);
  assert.equal((await call('GET', '/api/players/Anna/island', { token: admin.token })).status, 200);
});

test('Admin-Befehle: nur der Admin darf, Geschenke landen in der Warteschlange und werden bestätigt', async () => {
  const { call, register } = setup();
  const admin = await register('Entity_2806');
  const p = await register('Pia');

  // normale Spieler dürfen nichts
  for (const [m, path, body] of [
    ['POST', '/api/admin/players/Pia/give', { wood: 5 }],
    ['POST', '/api/admin/players/Pia/ban', { banned: true }],
    ['DELETE', '/api/admin/players/Pia', undefined],
    ['POST', '/api/admin/players/Pia/reset', undefined],
  ] as const) {
    const r = await call(m, path, { token: p.token, body });
    assert.equal(r.status, 403, `${m} ${path}`);
  }

  assert.equal((await call('POST', '/api/admin/players/Pia/give', { token: admin.token, body: { wood: 50, stone: -3 } })).status, 201);
  assert.equal((await call('POST', '/api/admin/players/Pia/tools', { token: admin.token, body: { tool: 'all', level: 4 } })).status, 201);
  assert.equal((await call('POST', '/api/admin/players/Pia/tools', { token: admin.token, body: { tool: 'axe', level: 3 } })).status, 201);
  assert.equal((await call('POST', '/api/admin/players/Pia/message', { token: admin.token, body: { text: 'Hallo\nPia' } })).status, 201);

  // ungültige Befehle
  assert.equal((await call('POST', '/api/admin/players/Pia/give', { token: admin.token, body: { wood: 1.5 } })).status, 400);
  assert.equal((await call('POST', '/api/admin/players/Pia/give', { token: admin.token, body: {} })).status, 400);
  assert.equal((await call('POST', '/api/admin/players/Pia/give', { token: admin.token, body: { wood: 1_000_000 } })).status, 400);
  assert.equal((await call('POST', '/api/admin/players/Pia/tools', { token: admin.token, body: { tool: 'laser', level: 2 } })).status, 400);
  assert.equal((await call('POST', '/api/admin/players/Pia/tools', { token: admin.token, body: { tool: 'axe', level: 5 } })).status, 400);
  assert.equal((await call('POST', '/api/admin/players/Nobody/give', { token: admin.token, body: { wood: 1 } })).status, 404);

  const me = await call('GET', '/api/me', { token: p.token });
  const cmds = me.data?.commands as Array<Record<string, unknown>>;
  assert.equal(cmds.length, 4);
  assert.deepEqual(cmds[0], { id: cmds[0].id, type: 'give', wood: 50, stone: -3 });
  assert.deepEqual(cmds[1], { id: cmds[1].id, type: 'tools', level: 4 });
  assert.equal(cmds[3].text, 'Hallo Pia');

  // Bestätigen löscht bis einschließlich der id
  await call('POST', '/api/ack', { token: p.token, body: { upTo: cmds[1].id } });
  const again = await call('GET', '/api/me', { token: p.token });
  assert.equal((again.data?.commands as unknown[]).length, 2);
});

test('Admin ersetzt die Insel: Revision steigt, alter Client bekommt 409 mit dem neuen Stand', async () => {
  const { call, register } = setup();
  const admin = await register('Entity_2806');
  const p = await register('Pia');
  await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: save(1) } });

  const put = await call('PUT', '/api/admin/players/Pia/island', { token: admin.token, body: { save: save(6, 77) } });
  assert.equal(put.status, 200);
  assert.equal(put.data?.rev, 1);

  const stale = await call('PUT', '/api/save', { token: p.token, body: { rev: 0, save: save(1) } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data?.rev, 1);
  assert.equal(stale.data?.save.plates.length, 7, 'Platten vom Admin');
  assert.equal(stale.data?.save.wood, 5, 'Vorräte bleiben die des Spielers (nicht die 77 aus dem Admin-Stand)');
  assert.deepEqual(stale.data?.save.tools, { axe: 2 }, 'Werkzeuge bleiben beim Spieler');

  const me = await call('GET', '/api/me?rev=0', { token: p.token });
  assert.equal(me.data?.rev, 1);
  assert.equal(me.data?.save.plates.length, 7);
  assert.equal(me.data?.save.wood, 5);
  const same = await call('GET', '/api/me?rev=1', { token: p.token });
  assert.equal(same.data?.save, undefined);

  // Reset: Insel weg, Revision steigt wieder
  assert.equal((await call('POST', '/api/admin/players/Pia/reset', { token: admin.token })).status, 200);
  const reset = await call('GET', '/api/me?rev=1', { token: p.token });
  assert.equal(reset.data?.rev, 2);
  assert.equal(reset.data?.save, null);
});

test('Sperren und Löschen: gesperrte Konten kommen nicht mehr rein, gelöschte Namen werden frei', async () => {
  const { call, register } = setup();
  const admin = await register('Entity_2806');
  const p = await register('Pia');

  await call('POST', '/api/admin/players/Pia/ban', { token: admin.token, body: { banned: true } });
  const blocked = await call('GET', '/api/me', { token: p.token });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data?.code, 'banned');
  await call('POST', '/api/admin/players/Pia/ban', { token: admin.token, body: { banned: false } });
  assert.equal((await call('GET', '/api/me', { token: p.token })).status, 200);

  // der Admin kann sich weder sperren noch löschen
  assert.equal((await call('POST', '/api/admin/players/Entity_2806/ban', { token: admin.token, body: { banned: true } })).status, 400);
  assert.equal((await call('DELETE', '/api/admin/players/Entity_2806', { token: admin.token })).status, 400);

  await call('POST', '/api/admin/players/Pia/give', { token: admin.token, body: { wood: 1 } });
  assert.equal((await call('DELETE', '/api/admin/players/Pia', { token: admin.token })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: p.token })).status, 401);
  const again = await call('POST', '/api/register', { body: { name: 'Pia' } });
  assert.equal(again.status, 201, 'Name ist wieder frei');
});

test('Anmelden mit Geräte-Code (zweites Gerät)', async () => {
  const { call, register } = setup();
  const p = await register('Pia');
  const ok = await call('POST', '/api/login', { body: { token: p.token.toUpperCase() } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data?.name, 'Pia');
  assert.equal((await call('POST', '/api/login', { body: { token: 'f'.repeat(64) } })).status, 404);
  assert.equal((await call('POST', '/api/login', { body: { token: 'abc' } })).status, 400);
});

test('Registrierungen pro IP sind begrenzt', async () => {
  const { call } = setup();
  let last = 0;
  for (let i = 0; i < 14; i++) last = (await call('POST', '/api/register', { body: { name: `Spieler ${i}` } })).status;
  assert.equal(last, 429);
});
