import express from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { triggerWebhookEvent, WebhookEvent } from '../lib/webhook';

const router = express.Router();

// 创建 Webhook Subscription 的验证 schema
const createSubscriptionSchema = z.object({
  executionId: z.string().uuid(),
  url: z.string().url(),
  events: z.array(z.string()).optional(),
  secret: z.string().optional()
});

// 获取执行的所有 Webhook 订阅
router.get('/subscriptions/execution/:executionId', async (req, res) => {
  try {
    const subscriptions = await prisma.webhookSubscription.findMany({
      where: { executionId: req.params.executionId },
      orderBy: { createdAt: 'desc' }
    });

    res.json({
      success: true,
      data: subscriptions.map(sub => ({
        ...sub,
        events: JSON.parse(sub.events || '[]')
      }))
    });
  } catch (error) {
    console.error('Failed to fetch subscriptions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch subscriptions'
    });
  }
});

// 创建 Webhook 订阅
router.post('/subscriptions', async (req, res) => {
  try {
    const validated = createSubscriptionSchema.parse(req.body);

    const subscription = await prisma.webhookSubscription.create({
      data: {
        executionId: validated.executionId,
        url: validated.url,
        events: JSON.stringify(validated.events || ['*']),
        secret: validated.secret
      }
    });

    res.status(201).json({
      success: true,
      data: {
        ...subscription,
        events: JSON.parse(subscription.events || '[]')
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
    console.error('Failed to create subscription:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create subscription'
    });
  }
});

// 更新 Webhook 订阅
router.put('/subscriptions/:id', async (req, res) => {
  try {
    const updateData: any = {};
    if (req.body.url !== undefined) {
      z.string().url().parse(req.body.url);
      updateData.url = req.body.url;
    }
    if (req.body.events !== undefined) {
      z.array(z.string()).parse(req.body.events);
      updateData.events = JSON.stringify(req.body.events);
    }
    if (req.body.secret !== undefined) {
      updateData.secret = req.body.secret;
    }
    if (req.body.isActive !== undefined) {
      z.boolean().parse(req.body.isActive);
      updateData.isActive = req.body.isActive;
    }

    const subscription = await prisma.webhookSubscription.update({
      where: { id: req.params.id },
      data: updateData
    });

    res.json({
      success: true,
      data: {
        ...subscription,
        events: JSON.parse(subscription.events || '[]')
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
    console.error('Failed to update subscription:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update subscription'
    });
  }
});

// 删除 Webhook 订阅
router.delete('/subscriptions/:id', async (req, res) => {
  try {
    await prisma.webhookSubscription.delete({
      where: { id: req.params.id }
    });

    res.json({
      success: true,
      message: 'Subscription deleted successfully'
    });
  } catch (error) {
    console.error('Failed to delete subscription:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete subscription'
    });
  }
});

// 手动触发测试 Webhook（用于调试）
router.post('/test', async (req, res) => {
  try {
    const { url, event, executionId, data, secret } = req.body;
    
    if (!url || !event || !executionId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: url, event, executionId'
      });
    }

    // 这里我们直接导入 sendWebhook 来测试
    const { sendWebhook } = await import('../lib/webhook');
    
    const payload = {
      event: event as WebhookEvent,
      timestamp: new Date().toISOString(),
      executionId,
      workflowId: 'test',
      data: data || {}
    };

    const success = await sendWebhook(url, payload, secret);

    res.json({
      success,
      message: success ? 'Webhook sent successfully' : 'Webhook delivery failed'
    });
  } catch (error) {
    console.error('Failed to send test webhook:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to send test webhook'
    });
  }
});

export default router;
