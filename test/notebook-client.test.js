'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

// Stub electron minimally so NotebookClient can be unit-tested in plain Node.
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => os.tmpdir() },
      safeStorage: { isEncryptionAvailable: () => false },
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
