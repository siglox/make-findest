// Runs the real SDK against a fake Make: nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert';
import { Make } from '@makehq/sdk';
import { deploy } from '../scripts/deploy.mjs';

function fakeMake() {
  const calls = [];
  const state = { apps: [], connections: [], rpcs: [], modules: [] };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const path = url.pathname.replace('/api/v2', '');
    const method = init.method || 'GET';
    calls.push({ method, path, body: init.body });
    const reply = (data) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    const body = () => JSON.parse(init.body);
    if (path === '/sdk/apps') {
      if (method === 'GET') return reply({ apps: state.apps });
      const app = { ...body(), name: `${body().name}-x1`, version: 1 };
      state.apps.push(app);
      return reply({ app });
    }
    if (/\/connections$/.test(path)) {
      if (method === 'GET') return reply({ appConnections: state.connections });
      state.connections.push({ name: 'findest-x1' });
      return reply({ appConnection: state.connections[0] });
    }
    for (const [kind, key] of [['rpcs', 'appRpcs'], ['modules', 'appModules']]) {
      if (path.endsWith(`/${kind}`)) {
        if (method === 'GET') return reply({ [key]: state[kind] });
        state[kind].push({ name: body().name });
        return reply({ [kind === 'rpcs' ? 'appRpc' : 'appModule']: body() });
      }
    }
    return reply({ app: {}, appConnection: {}, appRpc: {}, appModule: {}, changed: true });
  };
  return { calls, state, make: new Make('00000000-0000-0000-0000-000000000000', 'eu2.make.com') };
}

const creations = (calls) => calls.filter((c) => c.method === 'POST').length;

test('first run creates everything, the second one creates nothing', async () => {
  const { calls, state, make } = fakeMake();
  assert.strictEqual(await deploy(make, { log: () => {} }), 'findest-x1');
  assert.strictEqual(state.modules.length, 6);
  assert.strictEqual(creations(calls), 1 + 1 + 1 + 6); // app, connection, RPC, modules
  const before = calls.length;
  await deploy(make, { log: () => {} });
  assert.strictEqual(creations(calls.slice(before)), 0);
  assert.ok(!calls.some((c) => c.method === 'DELETE' || c.path.endsWith('/public')));
});

test('every module is linked to the connection and gets its request', async () => {
  const { calls, make } = fakeMake();
  await deploy(make, { log: () => {} });
  for (const id of ['archiveFile', 'getDocument', 'searchDocuments', 'makeApiCall', 'watchArchivedDocuments', 'watchDocumentsNeedingAttention']) {
    const link = calls.find((c) => c.method === 'PATCH' && c.path.endsWith(`/modules/${id}`));
    assert.strictEqual(JSON.parse(link.body).connection, 'findest-x1', id);
    assert.ok(calls.some((c) => c.method === 'PUT' && c.path.endsWith(`/modules/${id}/api`)), id);
  }
});
