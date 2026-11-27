#!/usr/bin/env node
/**
 * CatOauth OAuth2 / OIDC 对接 SDK 示例（Node.js 18+，无需第三方依赖）
 *
 * 运行：
 *   set CATOAUTH_CLIENT_ID=demo
 *   set CATOAUTH_REDIRECT_URI=http://127.0.0.1:8000/callback
 *   set CATOAUTH_CLIENT_SECRET=your-client-secret   # 可选，服务端配置了密钥时必填
 *   node nodejs_demo.js
 *
 * 对接须知（CatOauth 当前策略）：
 * 1. 公共客户端：未配置 client_secret，令牌请求表单里必须带 client_id。
 * 2. 机密客户端：服务端为该 client_id 配置了密钥后，本示例需设置 CATOAUTH_CLIENT_SECRET，
 *    默认使用 client_secret_basic（可设 CATOAUTH_TOKEN_AUTH_METHOD=client_secret_post）。
 * 3. 灰度 enforce（正式）模式下，所有客户端都必须配置密钥、client_id 必须已登记，
 *    redirect_uri 与登记值必须完全一致。
 * 4. 推荐始终使用 PKCE（S256）；force_pkce=1 的客户端强制要求。
 * 5. scope：openid profile email username avatar
 *    - /oidc/userinfo -> sub / name / preferred_username / picture / email / email_verified
 *    - /api/me        -> id / username / nickname / email / avatar
 */
'use strict';

const http = require('http');
const crypto = require('crypto');

const ISSUER = (process.env.CATOAUTH_ISSUER || 'https://oauth.lwcat.cn').replace(/\/+$/, '');
const CLIENT_ID = process.env.CATOAUTH_CLIENT_ID || 'demo';
const CLIENT_SECRET = process.env.CATOAUTH_CLIENT_SECRET || null;
const TOKEN_AUTH_METHOD = process.env.CATOAUTH_TOKEN_AUTH_METHOD || 'client_secret_basic';
const REDIRECT_URI = process.env.CATOAUTH_REDIRECT_URI || 'http://127.0.0.1:8000/callback';
const SCOPE = process.env.CATOAUTH_SCOPE || 'openid profile email username avatar';
const PORT = Number(process.env.PORT || 8000);

class CatOAuthClient {
  constructor({ clientId, clientSecret = null, redirectUri, issuer = ISSUER, scope = SCOPE,
                tokenAuthMethod = TOKEN_AUTH_METHOD }) {
    this.clientId = clientId;
    this.clientSecret = clientSecret || null;
    this.redirectUri = redirectUri;
    this.issuer = issuer.replace(/\/+$/, '');
    this.scope = scope;
    this.tokenAuthMethod = tokenAuthMethod || 'client_secret_basic';
  }

  /** 生成 PKCE (code_verifier, code_challenge)，固定 S256 */
  static createPkcePair() {
    const verifier = crypto.randomBytes(48).toString('base64url'); // 64 字符
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
  }

  /** 1. 拼接授权地址 */
  buildAuthorizeUrl(state, codeChallenge) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: this.scope,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return `${this.issuer}/oauth/authorize?${params.toString()}`;
  }

  /** 2. 授权码换令牌（公共客户端 / 机密客户端自动切换） */
  async exchangeCode(code, codeVerifier) {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri,
      code_verifier: codeVerifier,
    });
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    };
    if (this.clientSecret) {
      if (this.tokenAuthMethod === 'client_secret_post') {
        body.set('client_id', this.clientId);
        body.set('client_secret', this.clientSecret);
      } else {
        // RFC 6749 §2.3.1：client_id / client_secret 先做 URL 编码再拼 Basic
        const basic = `${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`;
        headers.Authorization = `Basic ${Buffer.from(basic).toString('base64')}`;
      }
    } else {
      body.set('client_id', this.clientId); // 公共客户端必填
    }
    const resp = await fetch(`${this.issuer}/oauth/token`, {
      method: 'POST',
      headers,
      body: body.toString(),
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok || !payload.access_token) {
      throw new Error(`换取令牌失败: ${resp.status} ${JSON.stringify(payload)}`);
    }
    return payload;
  }

  /** 3. OIDC 标准 UserInfo */
  async getUserInfo(accessToken) {
    return this._getJson(`${this.issuer}/oidc/userinfo`, accessToken);
  }

  /** 3.1 CatOauth 自有用户信息接口 */
  async getApiMe(accessToken) {
    return this._getJson(`${this.issuer}/api/me`, accessToken);
  }

  /** 4. 校验 ID Token（按 JWKS 验签 + iss / aud / exp） */
  async verifyIdToken(idToken) {
    const parts = String(idToken).split('.');
    if (parts.length !== 3) throw new Error('ID Token 格式错误');
    const [headerB64, payloadB64, signatureB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));

    const jwksResp = await fetch(`${this.issuer}/.well-known/jwks.json`);
    const jwks = await jwksResp.json();
    const jwk = (jwks.keys || []).find((k) => !header.kid || k.kid === header.kid);
    if (!jwk) throw new Error('JWKS 中找不到匹配的 kid');

    const publicKey = crypto.createPublicKey({
      key: { kty: jwk.kty, n: jwk.n, e: jwk.e },
      format: 'jwk',
    });
    const valid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${headerB64}.${payloadB64}`),
      publicKey,
      Buffer.from(signatureB64, 'base64url')
    );
    if (!valid) throw new Error('ID Token 签名校验失败');

    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== this.issuer) throw new Error('ID Token iss 不匹配');
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(this.clientId)) throw new Error('ID Token aud 不匹配');
    if (typeof claims.exp === 'number' && claims.exp < now) throw new Error('ID Token 已过期');
    return claims;
  }

  async _getJson(url, accessToken) {
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(`请求 ${url} 失败: ${resp.status} ${JSON.stringify(payload)}`);
    }
    return payload;
  }
}

// ----------------------------------------------------------------------
// 极简 HTTP 演示：/login -> 授权页 -> /callback -> /profile
// 说明：session 使用进程内 Map，仅用于演示；生产环境请换成 Redis 等存储。
// ----------------------------------------------------------------------
const oauth = new CatOAuthClient({
  clientId: CLIENT_ID,
  clientSecret: CLIENT_SECRET,
  redirectUri: REDIRECT_URI,
  issuer: ISSUER,
  scope: SCOPE,
  tokenAuthMethod: TOKEN_AUTH_METHOD,
});

const sessions = new Map(); // sid -> { state, verifier, accessToken, idToken }

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  for (const item of raw.split(';')) {
    const idx = item.indexOf('=');
    if (idx > -1) out[item.slice(0, idx).trim()] = decodeURIComponent(item.slice(idx + 1).trim());
  }
  return out;
}

function getSession(req, res) {
  const cookies = parseCookies(req);
  let sid = cookies.cat_sid;
  if (!sid || !sessions.has(sid)) {
    sid = crypto.randomBytes(16).toString('hex');
    sessions.set(sid, {});
    res.setHeader('Set-Cookie', `cat_sid=${sid}; Path=/; HttpOnly; SameSite=Lax`);
  }
  return sessions.get(sid);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data, null, 2));
}

function sendHtml(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const session = getSession(req, res);

  try {
    if (url.pathname === '/login') {
      const state = crypto.randomBytes(16).toString('hex');
      const { verifier, challenge } = CatOAuthClient.createPkcePair();
      session.state = state;
      session.verifier = verifier;
      res.writeHead(302, { Location: oauth.buildAuthorizeUrl(state, challenge) });
      return res.end();
    }

    if (url.pathname === '/callback') {
      const error = url.searchParams.get('error');
      if (error) {
        return sendJson(res, 400, {
          error,
          error_description: url.searchParams.get('error_description'),
        });
      }
      const state = url.searchParams.get('state') || '';
      if (!session.state || state !== session.state) {
        return sendJson(res, 400, { error: 'invalid_state' });
      }
      const code = url.searchParams.get('code');
      const verifier = session.verifier;
      delete session.state;
      delete session.verifier;
      if (!code || !verifier) {
        return sendJson(res, 400, { error: 'missing_code_or_verifier' });
      }
      const token = await oauth.exchangeCode(code, verifier);
      session.accessToken = token.access_token;
      session.idToken = token.id_token;
      // ID Token 校验示例：
      // session.idClaims = await oauth.verifyIdToken(token.id_token);
      res.writeHead(302, { Location: '/profile' });
      return res.end();
    }

    if (url.pathname === '/profile') {
      if (!session.accessToken) {
        res.writeHead(302, { Location: '/login' });
        return res.end();
      }
      const [userinfo, apiMe] = await Promise.all([
        oauth.getUserInfo(session.accessToken),
        oauth.getApiMe(session.accessToken),
      ]);
      return sendJson(res, 200, { userinfo, api_me: apiMe });
    }

    if (url.pathname === '/logout') {
      const cookies = parseCookies(req);
      if (cookies.cat_sid) sessions.delete(cookies.cat_sid);
      res.writeHead(302, {
        Location: '/',
        'Set-Cookie': 'cat_sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      });
      return res.end();
    }

    const loggedIn = Boolean(session.accessToken);
    return sendHtml(res, `
      <h2>CatOauth Node.js SDK Demo</h2>
      <p><a href="/login">使用 CatOauth 登录</a></p>
      ${loggedIn ? '<p><a href="/profile">查看用户信息</a> | <a href="/logout">退出</a></p>' : ''}
    `);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    const authMode = CLIENT_SECRET ? TOKEN_AUTH_METHOD : 'none (public client)';
    console.log(`CatOauth Node.js demo: http://127.0.0.1:${PORT}/  (redirect_uri=${REDIRECT_URI}, auth=${authMode})`);
  });
}

module.exports = { CatOAuthClient };
