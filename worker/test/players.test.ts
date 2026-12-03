import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nameKey, parseGive, parseMessage, parseTool, sanitizeSave, validateName } from '../src/players.ts';

test('nameKey macht Schreibweisen gleich', () => {
  assert.equal(nameKey('Entity_2806'), 'entity2806');
  assert.equal(nameKey('  entity   2806 '), 'entity2806');
  assert.equal(nameKey('ENTITY-2806'), 'entity2806');
});

test('validateName: Länge und Zeichen', () => {
  assert.deepEqual(validateName('  Pia  '), { ok: true, name: 'Pia', key: 'pia' });
  assert.equal(validateName('Jörg Müller').ok, true);
  assert.equal(validateName(42).ok, false);
  assert.equal(validateName('a_b').ok, false, 'Schlüssel zu kurz');
  assert.equal(validateName('Name‮evil').ok, false, 'Steuerzeichen');
});

test('parseGive/parseTool/parseMessage', () => {
  assert.deepEqual(parseGive({ wood: 5 }), { type: 'give', wood: 5, stone: 0 });
  assert.equal(typeof parseGive({ wood: 0, stone: 0 }), 'string');
  assert.deepEqual(parseTool({ tool: 'boots', level: 2 }), { type: 'tool', tool: 'boots', level: 2 });
  assert.deepEqual(parseTool({ tool: 'all', level: 4 }), { type: 'tools', level: 4 });
  assert.equal(typeof parseTool({ tool: 'boots', level: 0 }), 'string');
  assert.deepEqual(parseMessage({ text: '  Hi  ' }), { type: 'message', text: 'Hi' });
  assert.equal(typeof parseMessage({ text: '   ' }), 'string');
});

test('sanitizeSave lehnt Unsinn ab', () => {
  assert.equal(sanitizeSave(null), null);
  assert.equal(sanitizeSave('x'), null);
  assert.equal(sanitizeSave({ v: 2 }), null);
});

function minimalSave(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1,
    savedAt: 1,
    wood: 5,
    stone: 3,
    dayTime: 9,
    home: [0, 0, 1],
    player: { up: [0, 0, 1], heading: [1, 0, 0], facing: [1, 0, 0] },
    plates: [{ id: 1, kind: 'start', dir: [0, 0, 1], axis: [1, 0, 0], hp: 0 }],
    nodes: [],
    ...extra,
  };
}

test('sanitizeSave: Planetengröße wird geprüft und begrenzt', () => {
  assert.equal(sanitizeSave(minimalSave())?.planet, undefined, 'alte Stände ohne Planetengröße bleiben gültig');
  assert.equal(sanitizeSave(minimalSave({ planet: 2 }))?.planet, 2);
  assert.equal(sanitizeSave(minimalSave({ planet: 99 }))?.planet, 99);
  assert.equal(sanitizeSave(minimalSave({ planet: 5000 }))?.planet, 99, 'zu große Stufe wird begrenzt');
  assert.equal(sanitizeSave(minimalSave({ planet: -3 }))?.planet, 0);
  assert.equal(sanitizeSave(minimalSave({ planet: 'groß' })), null);
});

test('sanitizeSave: große Inseln mit vielen Platten passen', () => {
  const plates = Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, kind: 'wood', dir: [0, 0, 1], axis: [1, 0, 0], hp: 2 }));
  assert.equal(sanitizeSave(minimalSave({ plates, planet: 60 }))?.plates.length, 2000);
  const tooMany = Array.from({ length: 2601 }, (_, i) => ({ id: i + 1, kind: 'wood', dir: [0, 0, 1], axis: [1, 0, 0], hp: 2 }));
  assert.equal(sanitizeSave(minimalSave({ plates: tooMany })), null);
});

test('sanitizeSave: Tiere werden geprüft und nur bekannte Felder übernommen', () => {
  const hen = { kind: 'chicken', plate: 1, dir: [0, 0, 1], yaw: 1.5, timer: 7, evil: '<script>' };
  assert.equal(sanitizeSave(minimalSave())?.animals, undefined, 'alte Stände ohne Tiere bleiben gültig');
  assert.deepEqual(sanitizeSave(minimalSave({ animals: [hen] }))?.animals, [{ kind: 'chicken', plate: 1, dir: [0, 0, 1], yaw: 1.5, timer: 7 }]);
  assert.equal(sanitizeSave(minimalSave({ animals: [] }))?.animals?.length, 0);
  assert.equal(sanitizeSave(minimalSave({ animals: [{ ...hen, kind: 'drache' }] })), null, 'unbekannte Art');
  assert.equal(sanitizeSave(minimalSave({ animals: [{ ...hen, dir: [0, 0] }] })), null, 'kaputte Richtung');
  assert.equal(sanitizeSave(minimalSave({ animals: 'viele' })), null);
  const many = Array.from({ length: 300 }, () => hen);
  assert.equal(sanitizeSave(minimalSave({ animals: many }))?.animals?.length, 300);
  assert.equal(sanitizeSave(minimalSave({ animals: [...many, hen] })), null, 'mehr als 300 Tiere');
});
