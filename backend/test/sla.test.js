import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDueAt, slaStatus } from '../src/sla.js';

test('critical = 6h, high = 24h', () => {
  const t = new Date('2026-12-06T04:00:00Z');
  assert.equal(computeDueAt('critical', t).toISOString(), '2026-12-06T10:00:00.000Z');
  assert.equal(computeDueAt('high', t).toISOString(), '2026-12-07T04:00:00.000Z');
});

test('working days skip Friday and Saturday', () => {
  // Thursday 2026-12-03 + 2 working days -> Sunday + Monday = Monday 2026-12-07
  assert.equal(computeDueAt('medium', new Date('2026-12-03T09:00:00Z')).toISOString(), '2026-12-07T09:00:00.000Z');
  // Wednesday + 3 working days (Thu, Sun, Mon) = Monday
  assert.equal(computeDueAt('low', new Date('2026-12-02T09:00:00Z')).toISOString(), '2026-12-07T09:00:00.000Z');
});

test('derived status on_time / at_risk / breached / met', () => {
  const created = '2026-12-06T00:00:00Z';
  const t = { created_at: created, due_at: '2026-12-06T10:00:00Z', status: 'open' };
  assert.equal(slaStatus(t, new Date('2026-12-06T02:00:00Z')).state, 'on_time');
  assert.equal(slaStatus(t, new Date('2026-12-06T08:00:00Z')).state, 'at_risk');
  assert.equal(slaStatus(t, new Date('2026-12-06T11:00:00Z')).state, 'breached');
  assert.equal(slaStatus({ ...t, status: 'closed', closed_at: '2026-12-06T09:00:00Z' }).state, 'met');
  assert.equal(slaStatus({ ...t, status: 'closed', closed_at: '2026-12-06T12:00:00Z' }).state, 'breached');
});
