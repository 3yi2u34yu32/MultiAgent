import { Request, Response, NextFunction } from 'express';
import prisma from './prisma';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitRecord>();

export async function rateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  // 确定速率限制标识符（使用 API Key ID 或 IP）
  let identifier: string;
  let limit = 100; // 默认限制：每分钟 100 次

  // @ts-ignore - req.apiKey 由 authenticateApiKey 中间件添加
  if (req.apiKey) {
    // @ts-ignore
    identifier = `apiKey:${req.apiKey.id}`;
    // @ts-ignore
    limit = req.apiKey.rateLimit || 1000;
  } else {
    // 未认证用户使用 IP 限制
    identifier = `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
    limit = 60; // 未认证用户：每分钟 60 次
  }

  const now = Date.now();
  const windowMs = 60 * 1000; // 1 分钟
  const windowStart = now - (now % windowMs);

  let record = rateLimitStore.get(identifier);

  if (!record || record.resetTime < windowStart) {
    // 新窗口开始
    record = {
      count: 1,
      resetTime: windowStart + windowMs
    };
  } else {
    record.count++;
  }

  rateLimitStore.set(identifier, record);

  // 设置响应头
  res.setHeader('X-RateLimit-Limit', limit.toString());
  res.setHeader('X-RateLimit-Remaining', Math.max(0, limit - record.count).toString());
  res.setHeader('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000).toString());

  if (record.count > limit) {
    const retryAfter = Math.ceil((record.resetTime - now) / 1000);
    res.setHeader('Retry-After', retryAfter.toString());
    return res.status(429).json({
      error: 'Too Many Requests',
      message: 'Rate limit exceeded',
      retryAfter
    });
  }

  next();
}

// 请求日志中间件
export async function requestLoggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const start = Date.now();

  // 监听响应完成事件
  res.on('finish', async () => {
    try {
      // @ts-ignore
      const apiKeyId = req.apiKey?.id || null;
      
      await prisma.apiRequestLog.create({
        data: {
          apiKeyId,
          endpoint: req.path,
          method: req.method,
          statusCode: res.statusCode,
          ip: req.ip || req.socket.remoteAddress,
          userAgent: req.headers['user-agent']
        }
      });
    } catch (error) {
      console.error('Failed to log request:', error);
    }
  });

  next();
}
