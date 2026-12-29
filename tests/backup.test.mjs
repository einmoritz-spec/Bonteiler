import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, unsaved, due } from '../backup.js';

const bons = n => Array.from({ length: n }, (_, i) => ({ id: `b${i}` }));
const never = { ids: [] };

test('Tage zählen über Monat, Jahr und Zeitumstellung', () => {
  assert.equal(addDays('2026-12-29', 7), '2027-01-05');
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
});
test('erste Erinnerung ab drei Bons', () => {
  assert.equal(due(bons(2), never, '2026-12-29'), false);
  assert.equal(due(bons(3), never, '2026-12-29'), true);
});
test('danach frühestens nach zwei Wochen und nur mit neuen Bons', () => {
  const info = { at: '2026-12-01', ids: ['b0', 'b1'] };
  assert.equal(due(bons(3), info, '2026-12-14'), false);
  assert.equal(due(bons(3), info, '2026-12-15'), true);
  assert.equal(due(bons(2), info, '2027-06-01'), false);
});
test('„Später“ ruht bis zum gemerkten Tag', () => {
  const info = { ids: [], later: '2027-01-05' };
  assert.equal(due(bons(5), info, '2027-01-04'), false);
  assert.equal(due(bons(5), info, '2027-01-05'), true);
});
test('gelöschte Bons zählen nicht', () => assert.equal(unsaved(bons(1), { ids: ['b0', 'weg'] }), 0));
