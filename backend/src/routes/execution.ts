import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';
import { WorkflowInterpreter } from '../lib/interpreter';
import { 
  executeWorkflow, 
  buildNodeExecutionRecords, 
  cancelExecution, 
  checkRateLimit 
} from '../lib/engine';

const router = Router();

const ExecutionSchema = z.object({
  workflowId: z.string().min(1),
  input: z.record(z.unknown()).optional(),
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const where: Record<string, unknown> = {};
    if (req.query.workflowId) {
      where.workflowId = req.query.workflowId;
    }
    if (req.query.status) {
      where.status = req.query.status;
    }

    const executions = await prisma.execution.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        workflow: {
          select: { id: true, name: true },
        },
      },
    });
    res.json(executions.map(e => ({
      ...e,
      input: JSON.parse(e.input),
      output: e.output ? JSON.parse(e.output) : null,
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch executions' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
      include: {
        workflow: {
          select: { id: true, name: true, definition: true },
        },
        nodeExecutions: true,
      },
    });
    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }
    res.json({
      ...execution,
      input: JSON.parse(execution.input),
      output: execution.output ? JSON.parse(execution.output) : null,
      nodeExecutions: execution.nodeExecutions.map(ne => ({
        ...ne,
        input: ne.input ? JSON.parse(ne.input) : null,
        output: ne.output ? JSON.parse(ne.output) : null,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch execution' });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data = ExecutionSchema.parse(req.body);
    const execution = await prisma.execution.create({
      data: {
        workflowId: data.workflowId,
        input: JSON.stringify(data.input || {}),
        status: 'pending',
      },
    });
    res.status(201).json({
      ...execution,
      input: JSON.parse(execution.input),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to create execution' });
  }
});

router.post('/:id/start', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: 'running',
        startedAt: new Date(),
      },
    });
    res.json(execution);
  } catch (error) {
    res.status(500).json({ error: 'Failed to start execution' });
  }
});

router.post('/:id/complete', async (req: Request, res: Response) => {
  try {
    const data = z.object({
      output: z.record(z.unknown()).optional(),
      error: z.string().optional(),
    }).parse(req.body);

    const execution = await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: data.error ? 'failed' : 'completed',
        output: data.output ? JSON.stringify(data.output) : null,
        error: data.error,
        completedAt: new Date(),
      },
    });
    res.json(execution);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to complete execution' });
  }
});

router.post('/:id/execute', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
      include: {
        workflow: true,
      },
    });

    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    if (execution.status !== 'pending' && execution.status !== 'failed') {
      return res.status(400).json({ 
        error: `无法执行状态为 ${execution.status} 的工作流` 
      });
    }

    // 检查限流
    if (!checkRateLimit(execution.workflowId)) {
      return res.status(429).json({ 
        error: '执行请求过于频繁，请稍后再试' 
      });
    }

    await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: 'running',
        startedAt: new Date(),
        error: null,
      },
    });

    const definition = WorkflowInterpreter.parseDefinition(execution.workflow.definition);
    const interpreter = new WorkflowInterpreter(definition);
    const validation = interpreter.validate();

    if (!validation.valid) {
      await prisma.execution.update({
        where: { id: req.params.id },
        data: {
          status: 'failed',
          error: `工作流验证失败: ${validation.errors.join(', ')}`,
          completedAt: new Date(),
        },
      });
      return res.status(400).json({ 
        error: `工作流验证失败: ${validation.errors.join(', ')}` 
      });
    }

    const nodes = interpreter.getAllNodes();
    const nodeExecutions = buildNodeExecutionRecords(req.params.id, nodes);
    await prisma.nodeExecution.createMany({
      data: nodeExecutions.map(ne => ({
        ...ne,
        input: ne.input || '{}',
      })),
    });

    const input = JSON.parse(execution.input) as Record<string, unknown>;

    executeWorkflow(req.params.id, definition, input)
      .then(async (context) => {
        const finalOutput = Object.values(context.results).pop()?.output;
        await prisma.execution.update({
          where: { id: req.params.id },
          data: {
            status: 'completed',
            output: JSON.stringify(finalOutput),
            completedAt: new Date(),
          },
        });
      })
      .catch(async (error) => {
        await prisma.execution.update({
          where: { id: req.params.id },
          data: {
            status: 'failed',
            error: error.message || '执行失败',
            completedAt: new Date(),
          },
        });
      });

    res.json({ 
      message: '工作流执行已启动',
      executionId: req.params.id,
      status: 'running',
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    
    await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: 'failed',
        error: error instanceof Error ? error.message : '执行失败',
        completedAt: new Date(),
      },
    });

    res.status(500).json({ error: 'Failed to execute workflow' });
  }
});

const ExecuteDirectSchema = z.object({
  nodes: z.array(z.any()),
  edges: z.array(z.any()),
  input: z.record(z.unknown()).optional(),
});

router.post('/execute-direct', async (req: Request, res: Response) => {
  try {
    const data = ExecuteDirectSchema.parse(req.body);

    const definition = {
      nodes: data.nodes.map((node: any) => ({
        id: node.id,
        type: node.type,
        config: node.data.config || {},
        position: node.position,
      })),
      edges: data.edges.map((edge: any) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
    };

    const interpreter = new WorkflowInterpreter(definition);
    const validation = interpreter.validate();

    if (!validation.valid) {
      return res.status(400).json({ 
        error: `工作流验证失败: ${validation.errors.join(', ')}` 
      });
    }

    const execution = await prisma.execution.create({
      data: {
        workflowId: 'direct-execution',
        input: JSON.stringify(data.input || {}),
        status: 'running',
        startedAt: new Date(),
      },
    });

    const nodes = interpreter.getAllNodes();
    const nodeExecutions = buildNodeExecutionRecords(execution.id, nodes);
    await prisma.nodeExecution.createMany({
      data: nodeExecutions.map(ne => ({
        ...ne,
        input: ne.input || '{}',
      })),
    });

    executeWorkflow(execution.id, definition, data.input || {})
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
            error: error.message || '执行失败',
            completedAt: new Date(),
          },
        });
      });

    res.json({ 
      message: '工作流执行已启动',
      executionId: execution.id,
      status: 'running',
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to execute workflow' });
  }
});

// 取消执行
router.post('/:id/cancel', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
    });

    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    if (execution.status !== 'running') {
      return res.status(400).json({ 
        error: '只能取消正在运行的执行' 
      });
    }

    // 调用取消函数
    cancelExecution(req.params.id);

    // 更新数据库状态
    await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: 'cancelled',
        isCancelled: true,
        completedAt: new Date(),
      },
    });

    res.json({ 
      message: '执行已取消',
      executionId: req.params.id,
      status: 'cancelled',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to cancel execution' });
  }
});

// 从检查点恢复执行
router.post('/:id/resume', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
      include: { workflow: true },
    });

    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    // 检查是否有检查点
    const checkpoint = await prisma.checkpoint.findFirst({
      where: { executionId: req.params.id },
      orderBy: { createdAt: 'desc' },
    });

    if (!checkpoint) {
      return res.status(400).json({ 
        error: '没有找到检查点，无法恢复执行' 
      });
    }

    // 重置执行状态
    await prisma.execution.update({
      where: { id: req.params.id },
      data: {
        status: 'running',
        isCancelled: false,
        startedAt: new Date(),
        completedAt: null,
        error: null,
      },
    });

    const definition = WorkflowInterpreter.parseDefinition(execution.workflow.definition);
    const interpreter = new WorkflowInterpreter(definition);
    const validation = interpreter.validate();

    if (!validation.valid) {
      return res.status(400).json({ 
        error: `工作流验证失败: ${validation.errors.join(', ')}` 
      });
    }

    const input = JSON.parse(execution.input) as Record<string, unknown>;
    const { WorkflowEngine } = await import('../lib/engine');
    const engine = new WorkflowEngine(req.params.id, input);

    // 从检查点恢复并执行
    engine.execute(definition, true)
      .then(async (context) => {
        const finalOutput = Object.values(context.results).pop()?.output;
        await prisma.execution.update({
          where: { id: req.params.id },
          data: {
            status: 'completed',
            output: JSON.stringify(finalOutput),
            completedAt: new Date(),
          },
        });
      })
      .catch(async (error) => {
        await prisma.execution.update({
          where: { id: req.params.id },
          data: {
            status: 'failed',
            error: error.message || '执行失败',
            completedAt: new Date(),
          },
        });
      });

    res.json({ 
      message: '执行已从检查点恢复',
      executionId: req.params.id,
      status: 'running',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to resume execution' });
  }
});

// 性能分析 - 获取单个执行的性能报告
router.get('/:id/performance', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
      include: { 
        nodeExecutions: {
          orderBy: { startedAt: 'asc' }
        }
      },
    });

    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    const nodeExecutions = execution.nodeExecutions;
    
    // 计算总执行时间
    let totalDuration = 0;
    if (execution.startedAt && execution.completedAt) {
      totalDuration = new Date(execution.completedAt).getTime() - new Date(execution.startedAt).getTime();
    }

    // 计算节点统计数据
    const nodeStats = nodeExecutions
      .filter(ne => ne.duration !== null && ne.duration !== undefined)
      .map(ne => ({
        nodeId: ne.nodeId,
        status: ne.status,
        duration: ne.duration,
        startedAt: ne.startedAt,
        completedAt: ne.completedAt,
        retryCount: ne.retryCount,
        error: ne.error,
      }));

    // 找出慢节点（耗时超过平均的节点）
    const avgNodeDuration = nodeStats.length > 0 
      ? nodeStats.reduce((sum, n) => sum + (n.duration || 0), 0) / nodeStats.length 
      : 0;
    
    const slowNodes = nodeStats.filter(n => (n.duration || 0) > avgNodeDuration * 1.5);
    
    // 找出失败节点
    const failedNodes = nodeStats.filter(n => n.status === 'failed');

    // 找出重试次数多的节点
    const highRetryNodes = nodeStats.filter(n => (n.retryCount || 0) > 0);

    const performanceReport = {
      executionId: execution.id,
      workflowId: execution.workflowId,
      status: execution.status,
      totalDuration,
      totalNodes: nodeExecutions.length,
      completedNodes: nodeExecutions.filter(n => n.status === 'completed').length,
      failedNodes: failedNodes.length,
      avgNodeDuration,
      slowNodes,
      failedNodesList: failedNodes,
      highRetryNodes,
      nodeStats,
    };

    res.json(performanceReport);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch performance report' });
  }
});

// 性能分析 - 获取工作流的历史执行对比
router.get('/workflow/:workflowId/history', async (req: Request, res: Response) => {
  try {
    const executions = await prisma.execution.findMany({
      where: { workflowId: req.params.workflowId },
      include: { nodeExecutions: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    const historyStats = executions.map(execution => {
      const nodeExecutions = execution.nodeExecutions;
      const totalDuration = (execution.startedAt && execution.completedAt)
        ? new Date(execution.completedAt).getTime() - new Date(execution.startedAt).getTime()
        : 0;
      
      const completedNodes = nodeExecutions.filter(n => n.status === 'completed').length;
      const failedNodes = nodeExecutions.filter(n => n.status === 'failed').length;
      
      const avgNodeDuration = nodeExecutions.length > 0
        ? nodeExecutions.reduce((sum, n) => sum + (n.duration || 0), 0) / nodeExecutions.length
        : 0;

      return {
        executionId: execution.id,
        status: execution.status,
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
        totalDuration,
        totalNodes: nodeExecutions.length,
        completedNodes,
        failedNodes,
        avgNodeDuration,
      };
    });

    // 计算趋势数据
    const completedExecutions = historyStats.filter(e => e.status === 'completed');
    const avgDurationTrend = completedExecutions.length > 1 
      ? (completedExecutions[0].totalDuration - completedExecutions[completedExecutions.length - 1].totalDuration) / 1000 
      : 0;

    res.json({
      workflowId: req.params.workflowId,
      executionsCount: executions.length,
      historyStats,
      avgDurationTrend, // 正数表示变慢，负数表示变快
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch execution history' });
  }
});

// 成本统计 - 获取单个执行的成本报告
router.get('/:id/cost', async (req: Request, res: Response) => {
  try {
    const execution = await prisma.execution.findUnique({
      where: { id: req.params.id },
      include: { 
        nodeExecutions: {
          orderBy: { startedAt: 'asc' }
        },
        workflow: true,
      },
    });

    if (!execution) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    const nodeExecutions = execution.nodeExecutions;
    
    // 计算总 token 和成本
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let totalCost = 0;
    
    // 按模型统计
    const modelStats: Record<string, {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      cost: number;
      count: number;
    }> = {};

    for (const ne of nodeExecutions) {
      if (ne.model) {
        totalPromptTokens += ne.promptTokens || 0;
        totalCompletionTokens += ne.completionTokens || 0;
        totalTokens += ne.totalTokens || 0;
        totalCost += ne.cost || 0;

        if (!modelStats[ne.model]) {
          modelStats[ne.model] = {
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            cost: 0,
            count: 0,
          };
        }
        modelStats[ne.model].promptTokens += ne.promptTokens || 0;
        modelStats[ne.model].completionTokens += ne.completionTokens || 0;
        modelStats[ne.model].totalTokens += ne.totalTokens || 0;
        modelStats[ne.model].cost += ne.cost || 0;
        modelStats[ne.model].count += 1;
      }
    }

    const costReport = {
      executionId: execution.id,
      workflowId: execution.workflowId,
      workflowName: execution.workflow.name,
      status: execution.status,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      totalCost,
      modelStats: Object.entries(modelStats).map(([model, stats]) => ({
        model,
        ...stats,
      })),
      nodeExecutions: nodeExecutions
        .filter(ne => ne.model)
        .map(ne => ({
          nodeId: ne.nodeId,
          status: ne.status,
          model: ne.model,
          promptTokens: ne.promptTokens,
          completionTokens: ne.completionTokens,
          totalTokens: ne.totalTokens,
          cost: ne.cost,
          duration: ne.duration,
          startedAt: ne.startedAt,
          completedAt: ne.completedAt,
        })),
    };

    res.json(costReport);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch cost report' });
  }
});

// 成本统计 - 获取所有执行的总览（按时间范围）
router.get('/stats/overview', async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, workflowId } = req.query;
    
    const where: any = {};
    
    if (startDate) {
      where.createdAt = { ...where.createdAt, gte: new Date(startDate as string) };
    }
    if (endDate) {
      where.createdAt = { ...where.createdAt, lte: new Date(endDate as string) };
    }
    if (workflowId) {
      where.workflowId = workflowId as string;
    }

    const nodeExecutions = await prisma.nodeExecution.findMany({
      where: {
        execution: where,
        model: { not: null },
      },
      include: {
        execution: {
          include: {
            workflow: true,
          },
        },
      },
    });

    // 计算总 token 和成本
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let totalCost = 0;
    
    // 按模型统计
    const modelStats: Record<string, {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      cost: number;
      count: number;
    }> = {};

    // 按工作流统计
    const workflowStats: Record<string, {
      workflowId: string;
      workflowName: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      cost: number;
      count: number;
    }> = {};

    for (const ne of nodeExecutions) {
      if (ne.model) {
        totalPromptTokens += ne.promptTokens || 0;
        totalCompletionTokens += ne.completionTokens || 0;
        totalTokens += ne.totalTokens || 0;
        totalCost += ne.cost || 0;

        // 模型统计
        if (!modelStats[ne.model]) {
          modelStats[ne.model] = {
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            cost: 0,
            count: 0,
          };
        }
        modelStats[ne.model].promptTokens += ne.promptTokens || 0;
        modelStats[ne.model].completionTokens += ne.completionTokens || 0;
        modelStats[ne.model].totalTokens += ne.totalTokens || 0;
        modelStats[ne.model].cost += ne.cost || 0;
        modelStats[ne.model].count += 1;

        // 工作流统计
        const workflowId = ne.execution.workflowId;
        const workflowName = ne.execution.workflow.name;
        if (!workflowStats[workflowId]) {
          workflowStats[workflowId] = {
            workflowId,
            workflowName,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            cost: 0,
            count: 0,
          };
        }
        workflowStats[workflowId].promptTokens += ne.promptTokens || 0;
        workflowStats[workflowId].completionTokens += ne.completionTokens || 0;
        workflowStats[workflowId].totalTokens += ne.totalTokens || 0;
        workflowStats[workflowId].cost += ne.cost || 0;
        workflowStats[workflowId].count += 1;
      }
    }

    const overviewStats = {
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      totalCost,
      modelStats: Object.entries(modelStats).map(([model, stats]) => ({
        model,
        ...stats,
      })),
      workflowStats: Object.values(workflowStats),
      totalLLMCalls: nodeExecutions.length,
    };

    res.json(overviewStats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch cost overview' });
  }
});

export default router;
