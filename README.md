# OIDC 用户登录系统 (Node.js 版本)

一个基于 Node.js 原生 `http` 模块实现的标准 OpenID Connect (OIDC) 协议用户登录示例，无需任何第三方依赖（Node.js 18+ 内置 `fetch`）。主要用于对接 [CatOauth](https://oauth.lwcat.cn/)，也可对接其他符合标准 OIDC 协议的服务。

## 功能特性

- ✅ 标准 OIDC 授权码流程
- ✅ PKCE（S256）生成与校验
- ✅ CSRF 防护（state 参数验证）
- ✅ 公共客户端模式（无 client_secret）
- ✅ 获取 Access Token 与 ID Token
- ✅ 按 JWKS 校验 ID Token 签名（RS256，校验 iss / aud / exp）
- ✅ 获取 `/oidc/userinfo` 与 `/api/me` 用户信息
- ✅ 完整的登录 / 注销流程
- ✅ 零第三方依赖

## 文件结构

```
CatOauth-OIDC-nodejs-Demo/
├── nodejs_demo.js   # 示例主程序（OAuth 客户端封装 + HTTP 演示服务）
├── README.md        # 说明文档
└── LICENSE          # MIT License
```

## 快速开始

### 1. 环境要求

- Node.js 18 或更高版本（需要内置 `fetch`）

### 2. 配置环境变量

```bash
# Windows PowerShell
$env:CATOAUTH_CLIENT_ID="your-client-id"
$env:CATOAUTH_REDIRECT_URI="http://127.0.0.1:8000/callback"
$env:PORT="8000"
# 可选
$env:CATOAUTH_ISSUER="https://oauth.lwcat.cn"
$env:CATOAUTH_SCOPE="openid profile email username avatar"

# Linux / macOS
export CATOAUTH_CLIENT_ID=your-client-id
export CATOAUTH_REDIRECT_URI=http://127.0.0.1:8000/callback
export PORT=8000
```

### 3. 启动

```bash
node nodejs_demo.js
```

浏览器访问 `http://127.0.0.1:8000/`，点击「使用 CatOauth 登录」。

## 配置项

| 环境变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `CATOAUTH_CLIENT_ID` | 是 | `demo` | CatOauth 客户端 ID |
| `CATOAUTH_REDIRECT_URI` | 是 | `http://127.0.0.1:8000/callback` | 回调地址 |
| `CATOAUTH_ISSUER` | 否 | `https://oauth.lwcat.cn` | Issuer 地址 |
| `CATOAUTH_SCOPE` | 否 | `openid profile email username avatar` | 授权范围 |
| `PORT` | 否 | `8000` | 本地监听端口 |

## 接口说明

| 接口 | 说明 |
|---|---|
| `/oauth/authorize` | 授权端点（PKCE、state） |
| `/oauth/token` | 令牌端点（公共客户端，表单需带 client_id 与 code_verifier） |
| `/oidc/userinfo` | OIDC 标准用户信息（sub / name / preferred_username / picture / email） |
| `/api/me` | CatOauth 自有用户信息（id / username / nickname / email / avatar） |
| `/.well-known/jwks.json` | JWKS 公钥集，用于校验 ID Token |

## 对接说明

- CatOauth 当前为公共客户端模型：无 `client_secret`，令牌请求需在表单中带 `client_id`。
- 建议始终使用 PKCE（S256）；被标记 `force_pkce=1` 的客户端会强制校验。
- CatOauth 开启 `enforce` 灰度后，`client_id` 需在 `oauth_clients` 表登记，且 `redirect_uri` 必须与登记值完全一致。
- 示例中的 session 使用进程内 `Map`，仅用于演示；生产环境请替换为 Redis 等共享存储。

## 许可证

MIT License
