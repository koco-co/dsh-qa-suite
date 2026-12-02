# 演示靶场（examples/target）

自建、零外部依赖的被测系统，用于插件端到端演示与回归（ADR-0007）。
重启进程即重置数据，便于做数据断言与失败复现。

## 现状（M2）

- Node 原生 `http` 单进程，默认 `http://127.0.0.1:4173`（`PORT` 可覆盖）。
- 已有：`GET /health`、`POST /api/auth/login`、`GET /api/user/profile`、`GET /api/orders`、`GET /`。
- `GET /openapi.json` 提供 OpenAPI 3 文档，可直接粘贴导入插件的「接口」页；同内容静态副本见 `openapi.json`。
- 固定账号：`demo / demo123`。

## 启动

```bash
node examples/target/server.mjs
curl -s http://127.0.0.1:4173/health
```

## 后续（M1–M3）

- 补齐 v1 演示所需约 20 个接口（购物车、下单、支付回调、订单取消等）。
- 极简 Web 页面（登录、商品列表、下单），供 Playwright 脚本用例使用。
- 随包分发 PRD（`docs/product/demo-prd.md`）与 OpenAPI（`examples/target/openapi.json`）。
