'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// Stub electron minimally so NotebookClient can be unit-tested in plain Node.
const noEncryption = { isEncryptionAvailable: () => false, decryptString: () => { throw new Error('denied'); } };
const safeStorage = { ...noEncryption };
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => os.tmpdir() },
      safeStorage,
      shell: { openExternal: async () => true },
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

const { NotebookClient, parseClientSecretJson } = require('../src/main/notebook-client');

test('parseClientSecretJson parses Google Desktop app JSON', () => {
  const parsed = parseClientSecretJson(JSON.stringify({
    installed: {
      client_id: '12345.apps.googleusercontent.com',
      client_secret: 'GOCSPX-secret',
      project_id: 'my-gcp-project',
    },
  }));
  assert.deepEqual(parsed, {
    clientId: '12345.apps.googleusercontent.com',
    clientSecret: 'GOCSPX-secret',
    projectId: 'my-gcp-project',
  });
});

test('parseClientSecretJson throws on missing fields', () => {
  assert.throws(() => parseClientSecretJson('{"installed":{"client_id":"only"}}'));
});

// Runs fn with a fake Keychain that counts every access.
function withKeychain(saved, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawhow-nb-test-'));
  const calls = { n: 0 };
  const touch = (v) => { calls.n++; return v; };
  Object.assign(safeStorage, {
    isEncryptionAvailable: () => touch(true),
    encryptString: (s) => touch(Buffer.from(s)),
    decryptString: (b) => touch(b.toString()),
  });
  if (saved) fs.writeFileSync(path.join(dir, 'google-auth.bin'), JSON.stringify(saved));
  try {
    return fn(new NotebookClient(dir), calls, dir);
  } finally {
    Object.assign(safeStorage, noEncryption);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const SAVED = { clientId: 'cid', clientSecret: 'sec', projectId: 'proj', refreshToken: 'rt' };

test('launch and status never touch the Keychain', () => {
  withKeychain(SAVED, (c, calls) => {
    const st = c.status();
    assert.equal(st.connected, true);
    assert.equal(st.locked, true);
    assert.equal(calls.n, 0);
  });
  withKeychain(null, (c, calls) => {
    assert.equal(c.status().configured, false);
    assert.equal(calls.n, 0);
  });
});

test('first real use reads the saved credentials once', () => {
  withKeychain(SAVED, (c, calls) => {
    assert.equal(c.state.refreshToken, 'rt');
    assert.equal(c.state.clientId, 'cid');
    assert.equal(calls.n, 1);
    const st = c.status();
    assert.equal(st.locked, undefined);
    assert.equal(st.connected, true);
    assert.equal(st.projectId, 'proj');
  });
});

test('a denied Keychain prompt never overwrites saved credentials', () => {
  withKeychain(SAVED, (c, _calls, dir) => {
    safeStorage.decryptString = () => { throw new Error('denied'); };
    assert.throws(() => c.disconnect(), /無法讀取/);
    assert.throws(() => c.setConfig({ clientId: 'x', clientSecret: 'y' }), /無法讀取/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'google-auth.bin'), 'utf8')), SAVED);
    assert.equal(c.clearConfig().configured, false); // the way out
  });
});

test('saving config before the form could load keeps the saved project id', () => {
  withKeychain(SAVED, (c) => {
    assert.equal(c.setConfig({ clientId: 'cid', projectId: '' }).projectId, 'proj');
    assert.equal(c.setConfig({ clientId: 'cid', projectId: '' }).projectId, '');
  });
});

test('NotebookClient status never leaks clientSecret and tracks config/clear lifecycle', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawhow-nb-test-'));
  try {
    const client = new NotebookClient(tmpDir);
    assert.equal(client.status().configured, false);
    assert.equal(client.status().connected, false);

    const st = client.setConfig({
      clientId: '1234567890-abcdefg.apps.googleusercontent.com',
      clientSecret: 'GOCSPX-topsecret',
      projectId: 'my-proj',
    });
    assert.equal(st.configured, true);
    assert.equal(st.connected, false);
    assert.equal(st.projectId, 'my-proj');
    assert.equal('clientSecret' in st, false);
    assert.equal(JSON.stringify(st).includes('GOCSPX-topsecret'), false);

    const cleared = client.clearConfig();
    assert.equal(cleared.configured, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
