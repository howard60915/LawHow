// Google OAuth 2.0 (Desktop loopback + PKCE) and official Gemini Notebook API (v1) client.
// Credentials and tokens are stored encrypted via Electron safeStorage in userData/google-auth.bin.
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { app, safeStorage, shell } = require('electron');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const NOTEBOOK_API = 'https://notebook.googleapis.com/v1';
const SCOPE = 'https://www.googleapis.com/auth/notebook';
const MAX_INLINE_BYTES = 1000000;
const AUTH_TIMEOUT_MS = 180000;

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function parseClientSecretJson(raw) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const block = (obj && (obj.installed || obj.web)) || obj;
  if (!block || typeof block !== 'object') throw new Error('無效的 OAuth JSON 格式');
  const clientId = String(block.client_id || block.clientId || '').trim();
  const clientSecret = String(block.client_secret || block.clientSecret || '').trim();
  const projectId = String(block.project_id || block.projectId || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('JSON 內缺少 client_id 或 client_secret（請確認下載的是 Desktop app OAuth 憑證）');
  }
  return { clientId, clientSecret, projectId };
}

class NotebookClient {
  constructor(dir) {
    this.dir = dir || app.getPath('userData');
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'google-auth.bin');
    this.plainFile = path.join(this.dir, 'google-auth.json');
    this.cached = null;
    this.pendingServer = null;
  }

  // Credentials are decrypted on first real use, never at launch: after an app update macOS asks
  // for the Keychain password on that first read, and note-taking must not trigger it.
  get state() {
    if (!this.cached) this.cached = this.load();
    return this.cached;
  }
  set state(s) {
    this.cached = s;
  }
  // Saved credentials exist but have not been read yet.
  get locked() {
    return !this.cached && fs.existsSync(this.file);
  }

  encryptionAvailable() {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
    } catch (_) {
      return false;
    }
  }

  load() {
    if (fs.existsSync(this.file)) {
      // Throw instead of returning {}: a denied prompt must not let save() replace good credentials.
      try {
        return JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));
      } catch (_) {
        throw new Error('無法讀取已儲存的 Google 登入資料（可能是鑰匙圈未授權）。請重新開啟 LawHow 再試，或到設定清除後重新匯入。');
      }
    }
    try {
      if (fs.existsSync(this.plainFile)) {
        return JSON.parse(fs.readFileSync(this.plainFile, 'utf8'));
      }
    } catch (_) {
      // ignore corrupt auth state
    }
    return {};
  }

  save() {
    const json = JSON.stringify(this.state, null, 2);
    if (this.encryptionAvailable()) {
      const enc = safeStorage.encryptString(json);
      fs.writeFileSync(this.file, enc, { mode: 0o600 });
      try { if (fs.existsSync(this.plainFile)) fs.unlinkSync(this.plainFile); } catch (_) {}
    } else {
      fs.writeFileSync(this.plainFile, json, { mode: 0o600 });
    }
  }

  // Must not touch the Keychain: the top bar calls this at launch.
  status() {
    if (this.locked) {
      return { configured: true, connected: true, locked: true, hasRefreshToken: false, clientIdHint: '', projectId: '', expiresAt: null, encryptionAvailable: true };
    }
    const s = this.state || {};
    const cid = s.clientId || '';
    const clientIdHint = cid ? (cid.length > 24 ? cid.slice(0, 14) + '…' + cid.slice(-10) : cid) : '';
    const connected = !!(s.refreshToken || (s.accessToken && s.expiresAt > Date.now()));
    return {
      configured: !!(s.clientId && s.clientSecret),
      connected,
      hasRefreshToken: !!s.refreshToken,
      clientIdHint,
      projectId: s.projectId || '',
      expiresAt: s.expiresAt || null,
      encryptionAvailable: fs.existsSync(this.file),
    };
  }

  setConfig({ clientId, clientSecret, projectId } = {}) {
    const cid = String(clientId || '').trim();
    const csec = String(clientSecret || '').trim();
    const pid = String(projectId || '').trim();
    if (!cid) throw new Error('請輸入 Client ID');
    const wasLocked = this.locked; // the form could not show the saved project id
    const changedCreds = cid !== this.state.clientId || (csec && csec !== this.state.clientSecret);
    if (!csec && !this.state.clientSecret) throw new Error('請輸入 Client Secret');

    this.state.clientId = cid;
    if (csec) this.state.clientSecret = csec;
    if (pid || !wasLocked) this.state.projectId = pid;
    if (changedCreds) {
      delete this.state.accessToken;
      delete this.state.refreshToken;
      delete this.state.expiresAt;
    }
    this.save();
    return this.status();
  }

  disconnect() {
    delete this.state.accessToken;
    delete this.state.refreshToken;
    delete this.state.expiresAt;
    this.save();
    return this.status();
  }

  clearConfig() {
    this.state = {};
    try { if (fs.existsSync(this.file)) fs.unlinkSync(this.file); } catch (_) {}
    try { if (fs.existsSync(this.plainFile)) fs.unlinkSync(this.plainFile); } catch (_) {}
    return this.status();
  }

  cancelPendingAuth() {
    if (this.pendingServer) {
      try { this.pendingServer.close(); } catch (_) {}
      this.pendingServer = null;
    }
  }

  async connect() {
    if (!this.state.clientId || !this.state.clientSecret) {
      throw new Error('請先儲存 Google OAuth Client ID 與 Client Secret');
    }
    this.cancelPendingAuth();

    const verifier = base64Url(crypto.randomBytes(32));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const expectedState = base64Url(crypto.randomBytes(16));

    const { code, redirectUri } = await new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { server.close(); } catch (_) {}
        if (this.pendingServer === server) this.pendingServer = null;
        fn(val);
      };

      const server = http.createServer((req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/callback') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const err = reqUrl.searchParams.get('error');
        const gotState = reqUrl.searchParams.get('state');
        const gotCode = reqUrl.searchParams.get('code');

        const sendHtml = (status, title, msg) => {
          res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:-apple-system,"PingFang TC",sans-serif;max-width:480px;margin:80px auto;padding:0 24px;color:#1d1f20;line-height:1.7}h1{font-size:20px;color:#5980a6}</style>
</head><body><h1>${title}</h1><p>${msg}</p></body></html>`);
        };

        if (err) {
          sendHtml(400, '授權未完成', `Google 回傳錯誤：${err}。你可以關閉這個分頁並回到 LawHow 重試。`);
          done(reject, new Error('Google 授權失敗：' + err));
          return;
        }
        if (!gotCode || gotState !== expectedState) {
          sendHtml(400, '授權驗證失敗', 'state 不符或缺少授權碼，請回到 LawHow 重新登入。');
          done(reject, new Error('OAuth state 驗證失敗'));
          return;
        }
        sendHtml(200, '已連接 LawHow', '授權成功！你可以關閉這個瀏覽器分頁，回到 LawHow 使用 NotebookLM 直接上傳。');
        const addr = server.address();
        done(resolve, { code: gotCode, redirectUri: `http://127.0.0.1:${addr.port}/callback` });
      });

      server.on('error', (e) => done(reject, e));
      const timer = setTimeout(() => done(reject, new Error('授權逾時，請重新點擊「連接 Google 帳號」')), AUTH_TIMEOUT_MS);

      server.listen(0, '127.0.0.1', () => {
        this.pendingServer = server;
        const addr = server.address();
        const redirectUri = `http://127.0.0.1:${addr.port}/callback`;
        const params = new URLSearchParams({
          client_id: this.state.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: SCOPE,
          access_type: 'offline',
          prompt: 'consent',
          state: expectedState,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        });
        shell.openExternal(`${AUTH_URL}?${params.toString()}`).catch((e) => done(reject, e));
      });
    });

    const tokenBody = new URLSearchParams({
      client_id: this.state.clientId,
      client_secret: this.state.clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`交換 token 失敗（HTTP ${res.status}）：${data.error_description || data.error || '未知錯誤'}`);
    }
    this.state.accessToken = data.access_token;
    if (data.refresh_token) this.state.refreshToken = data.refresh_token;
    this.state.expiresAt = Date.now() + ((Number(data.expires_in) || 3600) * 1000);
    this.save();
    return this.status();
  }

  async getAccessToken() {
    if (this.state.accessToken && this.state.expiresAt && this.state.expiresAt > Date.now() + 60000) {
      return this.state.accessToken;
    }
    if (!this.state.refreshToken) {
      throw new Error('尚未連接 Google 帳號，或登入已過期，請到右上設定重新連接');
    }
    const body = new URLSearchParams({
      client_id: this.state.clientId,
      client_secret: this.state.clientSecret,
      refresh_token: this.state.refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const msg = data.error_description || data.error || `HTTP ${res.status}`;
      if (data.error === 'invalid_grant') {
        this.disconnect();
        throw new Error('Google 登入授權已過期（Testing 模式每 7 天過期一次），請到右上設定重新連接。');
      }
      throw new Error('更新 Google token 失敗：' + msg);
    }
    this.state.accessToken = data.access_token;
    this.state.expiresAt = Date.now() + ((Number(data.expires_in) || 3600) * 1000);
    this.save();
    return this.state.accessToken;
  }

  async apiRequest(method, apiPath, jsonBody) {
    const token = await this.getAccessToken();
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    if (this.state.projectId) {
      headers['x-goog-user-project'] = this.state.projectId;
    }
    const res = await fetch(`${NOTEBOOK_API}${apiPath}`, {
      method,
      headers,
      body: jsonBody != null ? JSON.stringify(jsonBody) : undefined,
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) {}
    if (!res.ok) {
      const errMsg = (data.error && (data.error.message || data.error.status)) || text.slice(0, 300) || `HTTP ${res.status}`;
      throw new Error(`NotebookLM API 錯誤（HTTP ${res.status}）：${errMsg}`);
    }
    return data;
  }

  async listNotebooks() {
    const out = [];
    let pageToken = '';
    for (let i = 0; i < 10; i++) {
      const qs = new URLSearchParams({ pageSize: '50' });
      if (pageToken) qs.set('pageToken', pageToken);
      const data = await this.apiRequest('GET', `/notebooks?${qs.toString()}`);
      if (Array.isArray(data.notebooks)) out.push(...data.notebooks);
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  async createNotebook(displayName) {
    const name = String(displayName || '').trim() || 'LawHow 法律筆記';
    return this.apiRequest('POST', '/notebooks', { displayName: name.slice(0, 500) });
  }

  async createTextSource(notebookName, displayName, content) {
    const nb = String(notebookName || '').trim();
    if (!nb.startsWith('notebooks/')) throw new Error('無效的 Notebook ID');
    const title = String(displayName || '').trim() || 'LawHow 筆記';
    const text = String(content || '');
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > MAX_INLINE_BYTES) {
      throw new Error(`內容大小為 ${(bytes / 1024).toFixed(1)} KB，超過 API 純文字上限（1 MB），請改選「儲存 .md 檔案」或分批上傳。`);
    }
    return this.apiRequest('POST', `/${nb}/sources`, {
      displayName: title.slice(0, 500),
      mimeType: 'text/markdown',
      textContent: { content: text },
    });
  }
}

module.exports = { NotebookClient, parseClientSecretJson, MAX_INLINE_BYTES };
