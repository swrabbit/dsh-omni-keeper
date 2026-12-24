import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';

/*
 * 工作区宿主 API 双版本兼容：
 * - 0.3：目录挂在 workspace.path，resolveByPath/create 同步返回；
 * - 0.4：目录改由 environments.mainDirectory(defaultEnvironmentId) 提供，
 *   resolveByPath/create 返回 Promise。
 */

const mod = await import(new URL('../dist/host/workspace.js', import.meta.url).href);
const { workspaceMainDirectory, workspaceLabelFor, attachSession } = mod;

const dirA = path.join(os.tmpdir(), 'dsh-ws-a');
const dirB = path.join(os.tmpdir(), 'dsh-ws-b');

function environmentRegistry(mainDirs = new Map()) {
  return {
    mainDirectory(environmentId) {
      return mainDirs.get(environmentId);
    },
  };
}

function ws04(overrides = {}) {
  return {
    id: 'ws-04',
    title: 'DSH 插件开发',
    defaultEnvironmentId: 'env-04',
    sessionIds: [],
    attachSession: async () => {},
    detachSession: async () => {},
    ...overrides,
  };
}

function ws03(overrides = {}) {
  return {
    id: 'ws-03',
    title: 'old',
    path: dirA,
    sessionIds: [],
    attachSession: async () => {},
    detachSession: async () => {},
    ...overrides,
  };
}

test('main directory reads the 0.4 environment table before the legacy path field', () => {
  const ctx = {
    workspaceRegistry: {
      environments: environmentRegistry(new Map([['env-04', dirB]])),
    },
  };
  assert.equal(workspaceMainDirectory(ctx, ws04({ path: dirA })), dirB);
});

test('main directory falls back to workspace.path on 0.3 hosts without environments', () => {
  const ctx = { workspaceRegistry: {} };
  assert.equal(workspaceMainDirectory(ctx, ws03()), dirA);
});

test('main directory falls back to path when the environment lookup throws', () => {
  const ctx = {
    workspaceRegistry: {
      environments: {
        mainDirectory() {
          throw new Error('boom');
        },
      },
    },
  };
  assert.equal(workspaceMainDirectory(ctx, ws04({ path: dirA })), dirA);
});

test('main directory tolerates missing workspace and empty values', () => {
  const ctx = { workspaceRegistry: {} };
  assert.equal(workspaceMainDirectory(ctx, null), '');
  assert.equal(workspaceMainDirectory(ctx, ws04()), '');
});

test('label resolves a 0.4 async resolveByPath via the synchronous environment match', async () => {
  const workspace = ws04();
  const ctx = {
    workspaceRegistry: {
      list: () => [workspace],
      environments: environmentRegistry(new Map([['env-04', dirA]])),
      // 0.4：返回 Promise；同步 label 不能把 Promise 当成工作区。
      resolveByPath: async () => undefined,
    },
  };
  const label = workspaceLabelFor(ctx, dirA);
  assert.equal(typeof label, 'string');
  assert.equal(label, 'DSH 插件开发');
});

test('label keeps using the synchronous 0.3 resolveByPath result when present', () => {
  const ctx = {
    workspaceRegistry: {
      list: () => [ws03({ title: 'list-title' })],
      resolveByPath: () => ws03({ title: 'resolved-title' }),
    },
  };
  assert.equal(workspaceLabelFor(ctx, dirA), 'resolved-title');
});

test('label falls back to the directory basename when nothing matches', () => {
  const ctx = {
    workspaceRegistry: {
      list: () => [],
      environments: environmentRegistry(new Map()),
      resolveByPath: async () => undefined,
    },
  };
  assert.equal(workspaceLabelFor(ctx, dirB), path.basename(dirB));
  assert.equal(workspaceLabelFor(ctx, ''), '');
});

test('attach awaits an async resolveByPath when the id is missing', async () => {
  const attached = [];
  const workspace = ws04({
    attachSession: async (sessionId) => {
      attached.push(sessionId);
    },
  });
  const ctx = {
    workspaceRegistry: {
      get: () => undefined,
      resolveByPath: async (target) => (target === dirA ? workspace : undefined),
      create: async () => {
        throw new Error('should not create when resolved');
      },
    },
  };
  const id = await attachSession(ctx, 'sess-1', null, dirA, 'Title');
  assert.equal(id, 'ws-04');
  assert.deepEqual(attached, ['sess-1']);
});

test('attach awaits async create when path resolution misses', async () => {
  const attached = [];
  const created = ws04({
    id: 'ws-new',
    attachSession: async (sessionId) => {
      attached.push(sessionId);
    },
  });
  const ctx = {
    workspaceRegistry: {
      get: () => null,
      resolveByPath: async () => undefined,
      create: async (target, title) => {
        assert.equal(target, dirB);
        assert.equal(title, 'New');
        return created;
      },
    },
  };
  const id = await attachSession(ctx, 'sess-2', null, dirB, 'New');
  assert.equal(id, 'ws-new');
  assert.deepEqual(attached, ['sess-2']);
});

test('attach still accepts synchronous 0.3 registry methods', async () => {
  const workspace = ws03();
  const ctx = {
    workspaceRegistry: {
      get: () => null,
      resolveByPath: () => workspace,
      create: () => {
        throw new Error('should not create when resolved');
      },
    },
  };
  assert.equal(await attachSession(ctx, 'sess-3', null, dirA, null), 'ws-03');
});

test('attach reports WORKSPACE_MISSING when every lookup fails', async () => {
  const ctx = {
    workspaceRegistry: {
      get: () => null,
      resolveByPath: async () => undefined,
      create: async () => null,
    },
  };
  await assert.rejects(
    () => attachSession(ctx, 'sess-4', null, dirB, null),
    (error) => error && error.code === 'WORKSPACE_MISSING',
  );
});
