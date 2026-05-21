import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';
import { executeWorkflow, buildNodeExecutionRecords } from '../lib/engine';
import { WorkflowInterpreter } from '../lib/interpreter';

const router = Router();

const CreateTriggerSchema = z.object({
  workflowId: z.string().min(1),
  type: z.enum(['webhook', 'schedule', 'polling']),
  name: z.string().min(1),
  config: z.record(z.any()),
});

// 获取工作流的所有触发器
router.get('/workflow/:workflowId', async (req: Request, res: Response) => {
  try {
    const triggers = await prisma.trigger.findMany({
      where: { workflowId: req.params.workflowId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(triggers.map(t => ({
      ...t,
      config: JSON.parse(t.config),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch triggers' });
  }
});

// 创建新触发器
router.post('/', async (req: Request, res: Response) => {
  try {
    const data = CreateTriggerSchema.parse(req.body);
    const trigger = await prisma.trigger.create({
      data: {
        ...data,
        config: JSON.stringify(data.config),
      },
    });
    res.status(201).json({
      ...trigger,
      config: JSON.parse(trigger.config),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to create trigger' });
  }
});

// 更新触发器
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const data = CreateTriggerSchema.partial().parse(req.body);
    const trigger = await prisma.trigger.update({
      where: { id: req.params.id },
      data: data.config
        ? { ...data, config: JSON.stringify(data.config) }
        : data,
    });
    res.json({
      ...trigger,
      config: JSON.parse(trigger.config),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to update trigger' });
  }
});

// 删除触发器
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await prisma.trigger.delete({
      where: { id: req.params.id },
    });
    res.json({ message: 'Trigger deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete trigger' });
  }
});

// 切换触发器激活状态
router.patch('/:id/toggle', async (req: Request, res: Response) => {
  try {
    const trigger = await prisma.trigger.findUnique({
      where: { id: req.params.id },
    });
    if (!trigger) {
      return res.status(404).json({ error: 'Trigger not found' });
    }
    const updated = await prisma.trigger.update({
      where: { id: req.params.id },
      data: { isActive: !trigger.isActive },
    });
    res.json({
      ...updated,
      config: JSON.parse(updated.config),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to toggle trigger' });
  }
});

// Webhook 接收端点 - 动态路径
router.all('/webhook/:workflowId/*', async (req: Request, res: Response) => {
  try {
    const { workflowId } = req.params;
    const path = req.params[0] || '';

    // 查找匹配的 Webhook 触发器
    const trigger = await prisma.trigger.findFirst({
      where: {
        workflowId,
        type: 'webhook',
        isActive: true,
      },
      include: { workflow: true },
    });

    if (!trigger) {
      return res.status(404).json({ error: 'Webhook not found' });
    }

    const config = JSON.parse(trigger.config);

    // 验证请求方法
    if (config.method && config.method !== req.method) {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    // 构建输入数据
    let input: Record<string, unknown> = {
      headers: req.headers,
      query: req.query,
      body: req.body,
      params: req.params,
      rawBody: JSON.stringify(req.body),
    };

    // 应用输入映射
    if (config.inputMapping) {
      const mappedInput: Record<string, unknown> = {};
      Object.entries(config.inputMapping).forEach(([key, value]) => {
        if (typeof value === 'string') {
          if (value.startsWith('headers.')) {
            mappedInput[key] = req.headers[value.replace('headers.', '')];
          } else if (value.startsWith('query.')) {
            mappedInput[key] = req.query[value.replace('query.', '')];
          } else if (value.startsWith('body.')) {
            mappedInput[key] = (req.body as any)[value.replace('body.', '')];
          } else {
            mappedInput[key] = value;
          }
        }
      });
      input = mappedInput;
    }

    // 更新最后触发时间
    await prisma.trigger.update({
      where: { id: trigger.id },
      data: { lastTriggered: new Date() },
    });

    // 启动工作流执行
    const execution = await prisma.execution.create({
      data: {
        workflowId,
        input: JSON.stringify(input),
        status: 'pending',
      },
    });

    const definition = WorkflowInterpreter.parseDefinition(trigger.workflow.definition);
    const interpreter = new WorkflowInterpreter(definition);
    const validation = interpreter.validate();

    if (!validation.valid) {
      await prisma.execution.update({
        where: { id: execution.id },
        data: {
          status: 'failed',
          error: `Workflow validation failed: ${validation.errors.join(', ')}`,
          completedAt: new Date(),
        },
      });
      return res.status(400).json({ 
        error: `Workflow validation failed: ${validation.errors.join(', ')}` 
      });
    }

    const nodes = interpreter.getAllNodes();
    const nodeExecutions = buildNodeExecutionRecords(execution.id, nodes);
    await prisma.nodeExecution.createMany({
      data: nodeExecutions.map(ne => ({
        ...ne,
        input: ne.input || '{}',
      })),
    });

    await prisma.execution.update({
      where: { id: execution.id },
      data: { status: 'running', startedAt: new Date() },
    });

    executeWorkflow(execution.id, definition, input)
      .then(async (context) => {
        const finalOutput = Object.values(context.results).pop()?.output;
        await prisma.execution.update({
          where: { id: execution.id },
          data: {
            status: 'completed',
            output: JSON.stringify(finalOutput),
            completedAt: new Date(),
          },
        });
      })
      .catch(async (error) => {
        await prisma.execution.update({
          where: { id: execution.id },
          data: {
            status: 'failed',
            error: error.message || 'Execution failed',
            completedAt: new Date(),
          },
        });
      });

    res.json({ 
      message: 'Webhook received, workflow started',
      executionId: execution.id,
      status: 'running',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to process webhook' });
  }
});

export default router;
