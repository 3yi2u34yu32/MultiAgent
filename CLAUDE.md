# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

Agent Workflow 编排引擎 — 低代码可视化平台，让用户通过拖拽节点设计、执行和管理复杂的 AI 工作流。支持 Prompt 模板管理、多 AI 提供商集成、子工作流、条件分支、并行/循环执行等。

## 开发命令

所有命令从项目根目录执行（使用 npm workspaces）：

```bash
# 安装依赖
cd backend && npm install
cd ../frontend && npm install

# 开发模式（同时启动前后端）
npm run dev

# 或分别启动
npm run dev:backend    # 后端 → http://localhost:4000
npm run dev:frontend   # 前端 → http://localhost:3000

# 类型检查
npm run typecheck

# Lint
npm run lint

# 构建
npm run build

# 数据库操作
npm run db:migrate     # Prisma 迁移
npm run db:studio      # Prisma Studio 可视化管理

# Docker 开发环境
npm run docker:up
npm run docker:down

# 生产环境部署
docker-compose -f docker-compose.prod.yml up -d --build
```

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 18, TypeScript, Vite 5, @xyflow/react (React Flow), Zustand, React Router v6 |
| 后端 | Express 4, TypeScript, Prisma 5 (SQLite), Zod, tsx |
| 基础设施 | Docker Compose, Nginx, Redis 7, SQLite |

## 项目结构

```
├── backend/
│   ├── src/
│   │   ├── index.ts              # Express 入口，路由挂载，中间件配置
│   │   ├── lib/
│   │   │   ├── types.ts         # 所有 TypeScript 类型定义（WorkflowNode, ExecutionContext 等）
│   │   │   ├── prisma.ts        # Prisma 客户端单例
│   │   │   ├── engine.ts        # 工作流执行引擎（WorkflowEngine 类，核心）
│   │   │   ├── interpreter.ts   # 工作流解释器（图解析、验证、拓扑排序、条件评估）
│   │   │   ├── llm-adapter.ts   # LLM API 适配器（OpenAI/Anthropic/Azure/Google 统一调用）
│   │   │   ├── auth.ts          # API Key 认证中间件
│   │   │   ├── rateLimit.ts     # 速率限制中间件 + 请求日志
│   │   │   └── webhook.ts       # Webhook 通知（HMAC 签名，事件驱动）
│   │   └── routes/
│   │       ├── workflow.ts      # 工作流 CRUD + 发布/版本/回滚
│   │       ├── template.ts      # Prompt 模板 CRUD + 版本管理 + 导入导出
│   │       ├── provider.ts      # AI 提供商 CRUD + 连接测试
│   │       ├── execution.ts     # 执行记录 + 直接执行 + 取消/恢复 + 性能/成本报告
│   │       ├── trigger.ts       # 触发器 CRUD + Webhook 接收端点
│   │       ├── test.ts          # Prompt 测试 + 模型对比
│   │       ├── apiKeys.ts       # API Key 管理
│   │       └── webhooks.ts      # Webhook 订阅管理
│   └── prisma/
│       └── schema.prisma        # 数据模型（10 个表）
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # 路由配置（/editor, /templates, /settings, /dashboard, /prompt-test）
│   │   ├── lib/
│   │   │   └── api.ts           # 所有 API 调用函数 + 前端类型定义
│   │   ├── pages/
│   │   │   ├── Editor.tsx       # 工作流编辑器（核心页面，三栏布局 + React Flow + 执行）
│   │   │   ├── Templates.tsx    # Prompt 模板管理
│   │   │   ├── Settings.tsx     # AI 提供商配置
│   │   │   ├── Dashboard.tsx    # 执行监控仪表盘
│   │   │   └── PromptTest.tsx   # Prompt 测试和对比
│   │   ├── components/
│   │   │   ├── NodeLibrary.tsx  # 节点库侧边栏（6 类 16+ 种节点，拖拽到画布）
│   │   │   └── nodes/          # 各类型节点的 React 组件
│   │   ├── contexts/
│   │   │   └── ThemeContext.tsx  # 深色/浅色主题（localStorage 持久化）
│   │   └── types/
│   │       └── index.ts         # 前端类型定义
│   └── vite.config.ts           # Vite 配置（含 @ 别名，API 代理到 backend:4000）
├── nginx/
│   └── nginx.conf               # 反向代理（SPA + /api/ → backend:4000）
├── docker-compose.yml           # 开发环境（hot reload）
├── docker-compose.prod.yml      # 生产环境（Nginx + 多阶段构建 + 健康检查）
└── PRDs/
    └── prd.json                 # PRD 用户故事清单（30 个故事，状态追踪）
```

## 核心架构

### 工作流执行流程

1. **前端 Editor** 构建工作流定义（nodes + edges JSON）→ 保存到后端
2. 用户点击"运行"→ 前端调用 `POST /api/executions/execute-direct`，传入 nodes/edges/input
3. **后端 WorkflowEngine**：
   - `WorkflowInterpreter` 解析图结构，验证工作流，执行拓扑排序
   - `WorkflowEngine.execute()` 按节点遍历执行：
     - `start` → 参数初始化
     - `llm` → 调用 `callLLM()` (llm-adapter.ts)，记录 token/成本
     - `condition` → 评估分支条件，按 branchId 路由到下一节点
     - `parallel` → `Promise.all` 并行执行所有分支
     - `loop` → for_each/count/while 循环体
     - `subWorkflow` → 递归创建子 WorkflowEngine 实例
     - `variable/json/string/array/transform` → 数据处理
     - `http/code/file` → 集成节点
     - `end` → 收集最终输出
   - 每个节点：支持超时（`withTimeout`）、重试（`withRetry`，指数退避）、取消（`executionCancelSet`）
   - 每 30 秒自动保存检查点到 Checkpoint 表，支持断点恢复
4. **前端轮询** 执行状态 (`fetchExecution`)，展示各节点执行状态和结果

### 数据库关键关系

- `Workflow` 通过 `parentId` 自引用实现版本管理（发布/回滚）
- `Execution` → `NodeExecution`：一次执行包含多个节点执行记录
- `PromptTemplate` 同样用 `parentId` 自引用实现版本历史
- `AIProvider.apiKey` 使用 AES-256-CBC 加密存储（`ENCRYPTION_KEY` 环境变量）
- `ApiKey` 存储 SHA-256 哈希后的 key，原始 key 只返回一次

### LLM 适配层

`llm-adapter.ts` 中的 `callLLM()` 统一入口：
- 支持通过 providerId 查数据库，或直接传 baseUrl/apiKey
- 内置调用 `callOpenAICompatible`（OpenAI 格式），同时保留 Anthropic/Azure/Google 适配函数
- `calculateCost()` 内置主流模型定价表，自动计算调用成本
- `interpolatePrompt()` 支持 `{{variable}}` 模板变量替换

### API 设计

- `/api/v1/*` — 认证端点（需要 Bearer token，`authenticateApiKey` 中间件）
- `/api/*` — 向后兼容的非认证端点（直接用）
- 速率限制：认证用户默认 1000 req/min，匿名用户 60 req/min
- 所有请求自动记录到 `ApiRequestLog` 表

### 节点类型（16+ 种）

触发器: start, webhook, schedule, polling
LLM: llm
逻辑控制: condition, parallel, loop, subWorkflow
数据处理: variable, json, string, array, transform
集成: http, code, file
结束: end

### 前端状态管理

使用 Zustand（轻量级），主题用 React Context。React Flow 画布通过 `@xyflow/react` 管理节点和边的状态。

### 生产部署

Nginx 反向代理 → 前端静态文件（SPA）+ `/api/` → backend:4000。支持 HTTP/2、gzip、SSL。Redis 用于会话缓存。
