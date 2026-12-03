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
