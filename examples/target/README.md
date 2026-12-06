# 演示靶场（examples/target）

自建、零外部依赖的被测系统，用于插件端到端演示与回归（ADR-0007）。
重启进程即重置数据，便于做数据断言与失败复现。

## 现状

- Node 原生 `http` 单进程，默认 `http://127.0.0.1:4173`（`PORT` 可覆盖）。
- 已提供接口：`GET /health`、`POST /api/auth/login`、`GET /api/user/profile`、`GET /api/products`、
  `GET /api/products/{product_id}`、`POST /api/cart/items`、`GET|POST /api/orders`、`GET /`（极简 Web 演示页）。
- 鉴权：登录返回 `token`，下游接口接受 `token` 请求头（也兼容 `Authorization: Bearer`）。
- `GET /openapi.json` 提供 OpenAPI 3 文档（含请求参数与响应字段），可直接导入插件的「接口管理」页；
  同内容静态副本见 `openapi.json`，由 `openapi.mjs` 的 `buildOpenapi(port)` 生成（请勿手改 JSON）。
- 导入后可在「接口自动化 → 依赖图谱」查看登录 token、商品 `product_id` 的参数流向演示。
- 固定账号：`demo / demo123`。

## 启动

```bash
node examples/target/server.mjs
curl -s http://127.0.0.1:4173/health
```
