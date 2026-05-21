# Agent Workflow 编排引擎

低代码可视化平台，让用户无需编写代码即可设计、执行和管理复杂的 AI 工作流，支持 Prompt 模板管理和多 AI 提供商集成。

## 功能特性

- 可视化工作流编辑器
- 多 AI 提供商支持（OpenAI、Anthropic、Azure OpenAI、Google AI、自定义）
- Prompt 模板管理与版本控制
- 工作流执行监控
- 成本统计分析
- 性能分析
- RESTful API
- 子工作流支持

## 快速开始

### 开发环境

1. 克隆项目
2. 安装依赖：
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```
3. 配置环境变量（复制 `.env.example` 为 `.env`）
4. 启动服务：
   ```bash
   # 开发模式
   docker-compose up
   ```
5. 访问：http://localhost:3000

### 生产环境部署

#### 1. 环境准备

确保已安装：
- Docker 20.10+
- Docker Compose 2.0+

#### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env 文件，填入正确的配置
```

关键配置项：
- `ENCRYPTION_KEY`: 用于加密 API Key，必须至少 32 个字符
  ```bash
  # 生成随机密钥
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- `CORS_ORIGIN`: 前端域名
- `DATABASE_URL`: 数据库连接字符串

#### 3. SSL 证书配置（可选，推荐）

将 SSL 证书放入 `nginx/ssl/` 目录：
- `cert.pem`: 证书文件
- `key.pem`: 私钥文件

#### 4. 启动服务

```bash
# 构建并启动
docker-compose -f docker-compose.prod.yml up -d --build

# 查看日志
docker-compose -f docker-compose.prod.yml logs -f

# 停止服务
docker-compose -f docker-compose.prod.yml down
```

#### 5. 健康检查

访问以下端点确认服务健康：
- 应用健康检查：http://your-domain.com/api/health
- Nginx 健康检查：http://your-domain.com/health

## 数据备份与恢复

### 备份数据

#### 1. 备份数据库

```bash
# 创建备份目录
mkdir -p backups

# 备份 SQLite 数据库
docker cp $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/prisma/prod.db backups/prod.db.$(date +%Y%m%d_%H%M%S)

# 备份 Redis 数据
docker cp $(docker-compose -f docker-compose.prod.yml ps -q redis):/data/dump.rdb backups/redis_dump.rdb.$(date +%Y%m%d_%H%M%S)
```

#### 2. 备份上传文件

```bash
docker cp $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/uploads backups/uploads.$(date +%Y%m%d_%H%M%S)
```

#### 3. 自动备份脚本

创建 `backup.sh`：
```bash
#!/bin/bash
BACKUP_DIR="./backups"
DATE=$(date +%Y%m%d_%H%M%S)

mkdir -p $BACKUP_DIR

# 备份数据库
docker cp $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/prisma/prod.db $BACKUP_DIR/prod.db.$DATE

# 备份 Redis
docker cp $(docker-compose -f docker-compose.prod.yml ps -q redis):/data/dump.rdb $BACKUP_DIR/redis_dump.rdb.$DATE

# 备份上传文件
docker cp $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/uploads $BACKUP_DIR/uploads.$DATE

# 清理 7 天前的备份
find $BACKUP_DIR -type f -mtime +7 -delete
```

添加定时任务：
```bash
# 编辑 crontab
crontab -e

# 每天凌晨 2 点备份
0 2 * * * /path/to/backup.sh
```

### 恢复数据

#### 1. 恢复数据库

```bash
# 停止服务
docker-compose -f docker-compose.prod.yml stop backend

# 恢复数据库文件
docker cp backups/prod.db.YYYYMMDD_HHMMSS $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/prisma/prod.db

# 重启服务
docker-compose -f docker-compose.prod.yml start backend
```

#### 2. 恢复 Redis

```bash
# 停止 Redis
docker-compose -f docker-compose.prod.yml stop redis

# 恢复 dump 文件
docker cp backups/redis_dump.rdb.YYYYMMDD_HHMMSS $(docker-compose -f docker-compose.prod.yml ps -q redis):/data/dump.rdb

# 重启 Redis
docker-compose -f docker-compose.prod.yml start redis
```

#### 3. 恢复上传文件

```bash
docker cp backups/uploads.YYYYMMDD_HHMMSS/* $(docker-compose -f docker-compose.prod.yml ps -q backend):/app/uploads/
```

## 服务监控

### 查看服务状态

```bash
docker-compose -f docker-compose.prod.yml ps
```

### 查看日志

```bash
# 所有服务
docker-compose -f docker-compose.prod.yml logs -f

# 特定服务
docker-compose -f docker-compose.prod.yml logs -f backend
docker-compose -f docker-compose.prod.yml logs -f nginx
```

### 健康检查命令

```bash
# 后端健康检查
docker-compose -f docker-compose.prod.yml exec backend wget --no-verbose --tries=1 --spider http://localhost:4000/api/health

# Redis 健康检查
docker-compose -f docker-compose.prod.yml exec redis redis-cli ping
```

## 更新部署

```bash
# 拉取最新代码
git pull

# 重新构建并启动
docker-compose -f docker-compose.prod.yml up -d --build

# 运行数据库迁移（自动在启动时执行）
```

## 故障排查

### 容器无法启动

```bash
# 检查容器日志
docker-compose -f docker-compose.prod.yml logs

# 检查端口占用
netstat -tulpn | grep -E ':(80|443|4000|6379)'
```

### 数据库问题

```bash
# 进入后端容器
docker-compose -f docker-compose.prod.yml exec backend sh

# 运行 Prisma Studio
npx prisma studio --port 5555
```

## 开发

### 项目结构

```
.
├── backend/          # 后端服务
│   ├── src/
│   ├── prisma/
│   └── package.json
├── frontend/         # 前端应用
│   ├── src/
│   └── package.json
├── nginx/           # Nginx 配置
├── redis/           # Redis 配置
├── docker-compose.yml       # 开发环境
└── docker-compose.prod.yml  # 生产环境
```

### 本地开发

```bash
# 启动开发环境
docker-compose up

# 或分别启动
cd backend && npm run dev
cd frontend && npm run dev
```

## License

MIT
