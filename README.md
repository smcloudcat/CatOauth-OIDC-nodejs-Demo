# CatOauth OIDC Node.js Demo

基于 Node.js 原生 `http` 模块实现的 OpenID Connect (OIDC) / OAuth 2.0 登录示例，用于对接 [CatOauth](https://oauth.lwcat.cn)。零第三方依赖（Node.js 18+ 内置 `fetch`），内置 PKCE（S256）、state 校验、ID Token JWKS 验签与用户信息获取。

## 功能特性

- 标准 OIDC 授权码流程（Authorization Code）
- PKCE（S256）生成与校验
- CSRF 防护（state 参数校验）
- 公共客户端 / 机密客户端自适应（无 `client_secret` 走公共客户端；配置后自动使用 `client_secret_basic` 或 `client_secret_post`）
- 授权码换 Access Token / ID Token
- 按 JWKS 校验 ID Token 签名（RS256，校验 iss / aud / exp）
- 获取 `/oidc/userinfo` 与 `/api/me` 用户信息
- 登录 / 退出完整流程
- 零第三方依赖

## 文件结构

```
CatOauth-OIDC-nodejs-Demo/
├── nodejs_demo.js   # 示例主程序（OAuth 客户端封装 + HTTP 演示服务）
├── README.md
└── LICENSE
```

## 环境要求

- Node.js 18 或更高版本（需要内置 `fetch`）

## 快速开始

### 1. 配置环境变量

```powershell
# Windows PowerShell
$env:CATOAUTH_CLIENT_ID="your-client-id"
$env:CATOAUTH_REDIRECT_URI="http://127.0.0.1:8000/callback"
$env:PORT="8000"
# 可选
$env:CATOAUTH_CLIENT_SECRET="your-client-secret"          # 服务端为该客户端配置了密钥时必填
$env:CATOAUTH_TOKEN_AUTH_METHOD="client_secret_basic"     # 或 client_secret_post
$env:CATOAUTH_ISSUER="https://oauth.lwcat.cn"
$env:CATOAUTH_SCOPE="openid profile email username avatar"
```

```bash
# Linux / macOS
export CATOAUTH_CLIENT_ID=your-client-id
export CATOAUTH_REDIRECT_URI=http://127.0.0.1:8000/callback
export PORT=8000
# 可选
export CATOAUTH_CLIENT_SECRET=your-client-secret
export CATOAUTH_TOKEN_AUTH_METHOD=client_secret_basic
```

### 2. 启动

```bash
node nodejs_demo.js
```

浏览器访问 `http://127.0.0.1:8000/`，点击「使用 CatOauth 登录」。

## 授权流程

```
浏览器             本示例(Node.js)                CatOauth
  |  访问 /login        |                           |
  |-------------------->|  生成 state + PKCE        |
  |  302 到授权页       |                           |
  |<--------------------|                           |
  |  登录 / 同意授权                                 |
  |----------------------------------------------->|
  |  302 回 /callback?code=...&state=...            |
  |<-----------------------------------------------|
  |                     |  校验 state               |
  |                     |  POST /oauth/token       |
  |                     |  (code + verifier)       |
  |                     |-------------------------->|
  |                     |  access_token/id_token    |
  |                     |<--------------------------|
  |                     |  GET /oidc/userinfo      |
  |                     |  GET /api/me             |
  |  展示用户信息        |<--------------------------|
  |<--------------------|                           |
```

## 配置项

| 环境变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `CATOAUTH_CLIENT_ID` | 是 | `demo` | CatOauth 客户端 ID |
| `CATOAUTH_CLIENT_SECRET` | 否 | 无 | 客户端密钥；留空则按公共客户端处理 |
| `CATOAUTH_TOKEN_AUTH_METHOD` | 否 | `client_secret_basic` | 密钥认证方式：`client_secret_basic` / `client_secret_post` |
| `CATOAUTH_REDIRECT_URI` | 是 | `http://127.0.0.1:8000/callback` | 回调地址 |
| `CATOAUTH_ISSUER` | 否 | `https://oauth.lwcat.cn` | Issuer 地址 |
| `CATOAUTH_SCOPE` | 否 | `openid profile email username avatar` | 授权范围 |
| `PORT` | 否 | `8000` | 本地监听端口 |

## 接口说明

| 接口 | 说明 |
|---|---|
| `/oauth/authorize` | 授权端点（PKCE、state） |
| `/oauth/token` | 令牌端点（公共客户端表单带 `client_id`；机密客户端用 Basic 或 POST 传 `client_secret`） |
| `/oidc/userinfo` | OIDC 标准用户信息（sub / name / preferred_username / picture / email） |
| `/api/me` | CatOauth 自有用户信息（id / username / nickname / email / avatar） |
| `/.well-known/openid-configuration` | OIDC Discovery 文档 |
| `/.well-known/jwks.json` | JWKS 公钥集，用于校验 ID Token |

## ID Token 校验

`CatOAuthClient.verifyIdToken(idToken)` 已实现完整校验：

1. 从 `/.well-known/jwks.json` 获取公钥，按 header 中的 `kid` 匹配
2. 使用 `crypto.verify('RSA-SHA256', ...)` 验证签名
3. 校验 `iss`、`aud`、`exp`

在 `callback` 中取消注释即可启用：

```js
session.idClaims = await oauth.verifyIdToken(token.id_token);
```

## 用户信息示例

```json
{
  "userinfo": {
    "sub": "8633400CE86D034AA6785C77D728B2F4",
    "name": "云猫",
    "preferred_username": "3522934828",
    "email": "3522934828@qq.com",
    "email_verified": 1,
    "picture": "https://oauth.lwcat.cn/uploads/xxx.jpg"
  },
  "api_me": {
    "id": "8633400CE86D034AA6785C77D728B2F4",
    "username": "3522934828",
    "nickname": "云猫",
    "email": "3522934828@qq.com",
    "avatar": "https://oauth.lwcat.cn/uploads/xxx.jpg"
  }
}
```

## 常见问题

### 1. 需要 client_secret 吗？

分两种情况：

- 服务端未给该 `client_id` 配置密钥：不需要，按公共客户端处理（`token_endpoint_auth_method=none`），令牌请求表单带 `client_id` 即可。
- 服务端已配置密钥（CatOauth 后台「OAuth 客户端」或对接站点编辑页中设置）：必须设置 `CATOAUTH_CLIENT_SECRET`，示例会自动改用 `client_secret_basic`（可用 `CATOAUTH_TOKEN_AUTH_METHOD=client_secret_post` 切换）。
- 当 CatOauth 切换到 `enforce`（正式）模式后，所有客户端都必须配置密钥。

### 2. 开启 enforce 灰度后登录失败

CatOauth 的 `OAUTH_ENFORCE_MODE=enforce` 会严格校验：

- `client_id` 必须在 `oauth_clients` 表登记且处于启用状态
- `redirect_uri` 必须与登记值完全一致（含协议、端口、路径、末尾斜杠）

请先在 CatOauth 后台或数据库完成登记。

### 3. 如何强制 PKCE？

示例默认使用 PKCE。当客户端被标记 `force_pkce=1` 时，授权请求缺少 `code_challenge` 或令牌请求校验失败会被拒绝。

### 4. session 为什么存在内存里？

示例使用进程内 `Map` 存储 session，仅用于演示。生产环境请替换为 Redis 等共享存储，并设置 `HttpOnly`、`Secure`、`SameSite` 等 Cookie 属性。

## 许可证

MIT License
