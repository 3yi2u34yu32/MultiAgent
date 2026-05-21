import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import workflowRoutes from './routes/workflow';
import templateRoutes from './routes/template';
import providerRoutes from './routes/provider';
import executionRoutes from './routes/execution';
import triggerRoutes from './routes/trigger';
import testRoutes from './routes/test';
import apiKeyRoutes from './routes/apiKeys';
import webhookRoutes from './routes/webhooks';
import { authenticateApiKey } from './lib/auth';
import { rateLimitMiddleware, requestLoggerMiddleware } from './lib/rateLimit';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(helmet());
app.use(cors());
app.use(express.json());

// 请求日志中间件（对所有请求
app.use(requestLoggerMiddleware);

// 速率限制中间件（对所有请求
app.use(rateLimitMiddleware);

// 不需要认证的公开端点
app.get('/api/health', (_req, res) => {
  res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
});

// 需要认证的 API（/v1 端点
app.use('/api/v1', authenticateApiKey);
app.use('/api/v1/workflows', workflowRoutes);
app.use('/api/v1/templates', templateRoutes);
app.use('/api/v1/providers', providerRoutes);
app.use('/api/v1/executions', executionRoutes);
app.use('/api/v1/triggers', triggerRoutes);
app.use('/api/v1/tests', testRoutes);
app.use('/api/v1/api-keys', apiKeyRoutes);
app.use('/api/v1/webhooks', webhookRoutes);

// 保持向后兼容的现有端点（不需要认证）
app.use('/api/workflows', workflowRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/providers', providerRoutes);
app.use('/api/executions', executionRoutes);
app.use('/api/triggers', triggerRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/api-keys', apiKeyRoutes);
app.use('/api/webhooks', webhookRoutes);

// 404 处理
app.use((_req, res) => {
  res.status(404).json({ 
    success: false, 
    error: 'Endpoint not found' 
  });
});

// 错误处理中间件
app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Server error:', error);
  res.status(500).json({ 
    success: false, error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`API v1 (with auth): http://localhost:${PORT}/api/v1`);
  console.log(`Legacy API: http://localhost:${PORT}/api`);
});

export default app;
