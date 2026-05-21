import prisma from './prisma';
import crypto from 'crypto';

export type WebhookEvent = 
  | 'execution.started'
  | 'execution.completed'
  | 'execution.failed'
  | 'execution.cancelled'
  | 'node.completed'
  | 'node.failed';

export interface WebhookPayload {
  event: WebhookEvent;
  timestamp: string;
  executionId: string;
  workflowId: string;
  data: Record<string, unknown>;
}

// 发送 Webhook 通知
export async function sendWebhook(
  url: string,
  payload: WebhookPayload,
  secret?: string
): Promise<boolean> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'Agent-Workflow-Webhook/1.0'
    };

    const body = JSON.stringify(payload);

    // 如果有 secret，添加签名
    if (secret) {
      const signature = crypto
        .createHmac('sha256', secret)
        .update(body)
        .digest('hex');
      headers['X-Webhook-Signature'] = signature;
      headers['X-Webhook-Timestamp'] = payload.timestamp;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(10000) // 10 秒超时
    });

    return response.ok;
  } catch (error) {
    console.error('Failed to send webhook:', error);
    return false;
  }
}

// 触发 Webhook 事件
export async function triggerWebhookEvent(
  executionId: string,
  event: WebhookEvent,
  data: Record<string, unknown>
) {
  try {
    const subscriptions = await prisma.webhookSubscription.findMany({
      where: {
        executionId,
        isActive: true
      }
    });

    if (subscriptions.length === 0) return;

    const execution = await prisma.execution.findUnique({
      where: { id: executionId },
      select: { workflowId: true }
    });

    if (!execution) return;

    const payload: WebhookPayload = {
      event,
      timestamp: new Date().toISOString(),
      executionId,
      workflowId: execution.workflowId,
      data
    };

    // 并行发送所有 webhook
    await Promise.allSettled(
      subscriptions.map(sub => {
        const events = JSON.parse(sub.events || '[]');
        if (events.length === 0 || events.includes(event) || events.includes('*')) {
          return sendWebhook(sub.url, payload, sub.secret);
        }
        return Promise.resolve(true);
      })
    );
  } catch (error) {
    console.error('Failed to trigger webhook event:', error);
  }
}
