import { Request, Response, NextFunction } from 'express';
import prisma from './prisma';
import crypto from 'crypto';

export interface ApiRequest extends Request {
  apiKey?: {
    id: string;
    name: string;
    permissions: string[];
    rateLimit: number;
  };
}

// 生成安全的 API Key
export function generateApiKey(): string {
  return 'ak_' + crypto.randomBytes(32).toString('hex');
}

// 哈希 API Key 用于存储
export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

// API Key 认证中间件
export async function authenticateApiKey(
  req: ApiRequest,
  res: Response,
  next: NextFunction
) {
  // 从 Authorization header 获取 API Key
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid Authorization header'
    });
  }

  const apiKey = authHeader.substring(7); // 去掉 'Bearer ' 前缀
  const hashedKey = hashApiKey(apiKey);

  try {
    const keyRecord = await prisma.apiKey.findUnique({
      where: { key: hashedKey }
    });

    if (!keyRecord) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Invalid API key'
      });
    }

    if (!keyRecord.isActive) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'API key is deactivated'
      });
    }

    // 更新最后使用时间
    await prisma.apiKey.update({
      where: { id: keyRecord.id },
      data: { lastUsedAt: new Date() }
    });

    // 将 API Key 信息附加到请求对象
    req.apiKey = {
      id: keyRecord.id,
      name: keyRecord.name,
      permissions: JSON.parse(keyRecord.permissions || '[]'),
      rateLimit: keyRecord.rateLimit
    };

    next();
  } catch (error) {
    console.error('Authentication error:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Authentication failed'
    });
  }
}

// 权限检查中间件
export function requirePermission(permission: string) {
  return (req: ApiRequest, res: Response, next: NextFunction) => {
    if (!req.apiKey) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required'
      });
    }

    if (!req.apiKey.permissions.includes(permission) && 
        !req.apiKey.permissions.includes('*')) {
      return res.status(403).json({
        error: 'Forbidden',
        message: `Missing required permission: ${permission}`
      });
    }

    next();
  };
}
