import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClientAutoClean, loadHostAutoClean } from './helpers.js';

const DAY = 86400000;
const MB = 1024 * 1024;
const NOW = 1700000000000;

test('auto clean normalize: host defaults', () => {
  const { normalizeAutoCleanSettings } = loadHostAutoClean();
  assert.deepEqual(normalizeAutoCleanSettings(null), {
    enabled: false,
    idleDays: 30,
    sizeMb: 50,
    includeBlank: false,
    action: 'archive',
    excludedWorkspaces: [],
  });
});

test('auto clean normalize: client matches host defaults', () => {
  const host = loadHostAutoClean();
  const client = loadClientAutoClean();
  assert.deepEqual(client.normalizeAutoCleanSettings(undefined), host.normalizeAutoCleanSettings(undefined));
});

test('auto clean normalize: clamps and validates', () => {
  const { normalizeAutoCleanSettings } = loadHostAutoClean();
  assert.deepEqual(
    normalizeAutoCleanSettings({
      enabled: true,
      idleDays: 7,
      sizeMb: 5,
      includeBlank: true,
      action: 'trash',
      excludedWorkspaces: ['w2', 'w2', '', 'x'.repeat(200), 42],
    }),
    {
      enabled: true,
      idleDays: 7,
      sizeMb: 5,
      includeBlank: true,
      action: 'trash',
      excludedWorkspaces: ['w2'],
    },
  );

  assert.equal(normalizeAutoCleanSettings({ idleDays: -10 }).idleDays, 0);
  assert.equal(normalizeAutoCleanSettings({ idleDays: 5000 }).idleDays, 3650);
  assert.equal(normalizeAutoCleanSettings({ idleDays: 'not-a-number' }).idleDays, 30);
  assert.equal(normalizeAutoCleanSettings({ sizeMb: -1 }).sizeMb, 0);
  assert.equal(normalizeAutoCleanSettings({ sizeMb: 200000 }).sizeMb, 102400);
  assert.equal(normalizeAutoCleanSettings({ action: 'delete' }).action, 'archive');
  assert.deepEqual(normalizeAutoCleanSettings({ excludedWorkspaces: 'w1' }).excludedWorkspaces, []);
});

test('auto clean candidates: exclusions and OR rules', () => {
  const { buildAutoCleanCandidates } = loadClientAutoClean();
  const sessions = [
    { id: 'old-large', updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB, workspaceId: 'w1' },
    { id: 'idle-only', updatedAt: NOW - 40 * DAY, sizeBytes: 0, workspaceId: 'w1' },
    { id: 'new-small', updatedAt: NOW - DAY, sizeBytes: 1 * MB, workspaceId: 'w1' },
    { id: 'busy', running: true, updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB },
    { id: 'archived', archived: true, updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB },
    { id: 'pinned', pinned: true, updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB },
    { id: 'current', updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB },
    { id: 'excluded-ws', workspaceId: 'w2', updatedAt: NOW - 40 * DAY, sizeBytes: 20 * MB },
    { id: 'blank-old', blank: true, updatedAt: NOW - 40 * DAY, sizeBytes: 0 },
    { id: 'blank-big', blank: true, updatedAt: NOW, sizeBytes: 20 * MB },
    { id: 'boundary', updatedAt: NOW, sizeBytes: 10 * MB },
  ];
  const draft = {
    action: 'archive',
    idleDays: 30,
    sizeMb: 10,
    includeBlank: false,
    excludedWorkspaces: ['w2'],
  };
  const rows = buildAutoCleanCandidates(sessions, 'current', draft, NOW);
  const ids = rows.map((row) => row.id).sort();
  assert.deepEqual(ids, ['blank-big', 'boundary', 'idle-only', 'old-large']);

  const oldLarge = rows.find((row) => row.id === 'old-large');
  assert.deepEqual(oldLarge.reasons.map((reason) => reason.kind).sort(), ['idle', 'size']);
  assert.equal(rows[rows.length - 1].id, 'idle-only');

  const trashRows = buildAutoCleanCandidates(
    sessions,
    'current',
    { ...draft, action: 'trash' },
    NOW,
  );
  assert.equal(trashRows.some((row) => row.id === 'idle-only'), false);
  assert.equal(trashRows.some((row) => row.id === 'old-large'), true);

  const blankRows = buildAutoCleanCandidates(
    sessions,
    'current',
    { ...draft, includeBlank: true },
    NOW,
  );
  assert.equal(blankRows.some((row) => row.id === 'blank-old'), true);
  assert.equal(blankRows.some((row) => row.id === 'blank-big'), true);

  const disabled = buildAutoCleanCandidates(
    sessions,
    'current',
    { action: 'archive', idleDays: 0, sizeMb: 0, includeBlank: false, excludedWorkspaces: [] },
    NOW,
  );
  assert.deepEqual(disabled, []);
});
