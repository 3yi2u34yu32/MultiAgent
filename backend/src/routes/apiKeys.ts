import express from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { generateApiKey, hashApiKey } from '../lib/auth';

const router = express.Router();

// 创建 API Key 的验证 schema
const createApiKeySchema = z.object({
  name: z.string().min(1).max(100),
  permissions: z.array(z.string()).optional(),
  rateLimit: z.number().int().min(1).max(10000).optional().default(1000)
});

// 更新 API Key 的验证 schema
const updateApiKeySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  permissions: z.array(z.string()).optional(),
  rateLimit: z.number().int().min(1).max(10000).optional(),
  isActive: z.boolean().optional()
});

// 获取所有 API Keys
router.get('/', async (_req, res) => {
  try {
    const apiKeys = await prisma.apiKey.findMany({
      select: {
        id: true,
        name: true,
        permissions: true,
        rateLimit: true,
        isActive: true,
        lastUsedAt: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({
      success: true,
      data: apiKeys.map(key => ({
        ...key,
        permissions: JSON.parse(key.permissions || '[]')
      }))
    });
  } catch (error) {
    console.error('Failed to fetch API keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch API keys'
    });
  }
});

// 获取单个 API Key
router.get('/:id', async (req, res) => {
  try {
    const apiKey = await prisma.apiKey.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        name: true,
        permissions: true,
        rateLimit: true,
        isActive: true,
        lastUsedAt: true,
        createdAt: true,
        updatedAt: true
      }
    });

    if (!apiKey) {
      return res.status(404).json({
        success: false,
        error: 'API key not found'
      });
    }

    res.json({
      success: true,
      data: {
        ...apiKey,
        permissions: JSON.parse(apiKey.permissions || '[]')
      }
    });
  } catch (error) {
    console.error('Failed to fetch API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch API key'
    });
  }
});

// 创建新的 API Key
router.post('/', async (req, res) => {
  try {
    const validated = createApiKeySchema.parse(req.body);
    const plainKey = generateApiKey();
    const hashedKey = hashApiKey(plainKey);

    const apiKey = await prisma.apiKey.create({
      data: {
        name: validated.name,
        key: hashedKey,
        permissions: JSON.stringify(validated.permissions || ['*']),
        rateLimit: validated.rateLimit
      }
    });

    res.status(201).json({
      success: true,
      data: {
        id: apiKey.id,
        name: apiKey.name,
        apiKey: plainKey, // 只在创建时返回一次明文
        permissions: validated.permissions || ['*'],
        rateLimit: apiKey.rateLimit,
        isActive: apiKey.isActive,
        createdAt: apiKey.createdAt
      }
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request data',
        details: error.errors
      });
    }
    console.error('Failed to create API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create API key'
    });
  }
});

// 更新 API Key
router.put('/:id', async (req, res) => {
  try {
    const validated = updateApiKeySchema.parse(req.body);
    
    const updateData: any = {};
    if (validated.name !== undefined) updateData.name = validated.name;
    if (validated.permissions !== undefined) {
      updateData.permissions = JSON.stringify(validated.permissions);
    }
    if (validated.rateLimit !== undefined) updateData.rateLimit = validated.rateLimit;
    if (validated.isActive !== undefined) updateData.isActive = validated.isActive;

    const apiKey = await prisma.apiKey.update({
      where: { id: req.params.id },
      data: updateData,
      select: {
        id: true,
        name: true,
        permissions: true,
        rateLimit: true,
        isActive: true,
        lastUsedAt: true,
        createdAt: true,
        updatedAt: true
      }
    });

    res.json({
      success: true,
      data: {
        ...apiKey,
        permissions: JSON.parse(apiKey.permissions || '[]')
      }
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request data',
        details: error.errors
      });
    }
    console.error('Failed to update API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update API key'
    });
  }
});

// 删除 API Key
router.delete('/:id', async (req, res) => {
  try {
    await prisma.apiKey.delete({
      where: { id: req.params.id }
    });

    res.json({
      success: true,
      message: 'API key deleted successfully'
    });
  } catch (error) {
    console.error('Failed to delete API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete API key'
    });
  }
});

export default router;
