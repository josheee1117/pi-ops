# Pi-Ops

## 项目记忆

- 开工先跑 `ab brief pi-ops`；查历史决定和坑用 `ab search <关键词>`。
- 跨需求决定、术语和坑记进 `ab`，不写仓内文档。

## 环境与命令

- Node 22 + pnpm 10。
- `pnpm install --frozen-lockfile`：装依赖。
- `pnpm start:local`：前台起本地栈。
- `pnpm build` / `pnpm typecheck` / `pnpm test`。

## 代码库唯一事实源（ADR 0038）

- 除 `.agents/skills/verify-pi-ops/` 功能地图外，禁止在仓内新建或修改 `docs/adr/`、`docs/design/`、`GLOSSARY*.md`、`CONTEXT.md`、`.pensieve/`。

## 验证与交付

- 端到端验证按 `.agents/skills/verify-pi-ops/SKILL.md` 操作；用验证脚本启动时不要先跑 `pnpm start:local`。
- 不自动合并或推送 `main`。
