import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';
import { callLLM, interpolatePrompt, calculateCost } from '../lib/llm-adapter';

const router = Router();

// 创建测试记录 schema
const CreateTestSchema = z.object({
  templateId: z.string().optional(),
  name: z.string().min(1),
  prompt: z.string().min(1),
  variables: z.record(z.any()).default({}),
  providerId: z.string().min(1),
  model: z.string().min(1),
});

// 获取所有测试记录
router.get('/', async (_req: Request, res: Response) => {
  try {
    const tests = await prisma.promptTest.findMany({
      orderBy: { createdAt: 'desc' },
      include: { template: true },
    });
    res.json(tests.map(t => ({
      ...t,
      variables: JSON.parse(t.variables),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch tests' });
  }
});

// 获取单个测试记录
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const test = await prisma.promptTest.findUnique({
      where: { id: req.params.id },
      include: { template: true },
    });
    if (!test) {
      return res.status(404).json({ error: 'Test not found' });
    }
    res.json({
      ...test,
      variables: JSON.parse(test.variables),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch test' });
  }
});

// 获取某个模板的所有测试记录
router.get('/template/:templateId', async (req: Request, res: Response) => {
  try {
    const tests = await prisma.promptTest.findMany({
      where: { templateId: req.params.templateId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(tests.map(t => ({
      ...t,
      variables: JSON.parse(t.variables),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch tests' });
  }
});

// 执行单个测试并保存
router.post('/', async (req: Request, res: Response) => {
  try {
    const data = CreateTestSchema.parse(req.body);
    const startTime = Date.now();

    // 渲染 prompt
    const renderedPrompt = data.templateId 
      ? data.prompt  // 如果是模板测试，prompt 已经在前端渲染好了
      : data.prompt;

    let output: string | null = null;
    let error: string | null = null;
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;

    try {
      const result = await callLLM({
        providerId: data.providerId,
        model: data.model,
        prompt: renderedPrompt,
      });

      output = result.content;
      promptTokens = result.usage?.promptTokens || 0;
      completionTokens = result.usage?.completionTokens || 0;
      totalTokens = result.usage?.totalTokens || 0;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Test failed';
    }

    const duration = Date.now() - startTime;
    const cost = calculateCost(data.model, promptTokens, completionTokens);

    // 保存测试记录
    const test = await prisma.promptTest.create({
      data: {
        templateId: data.templateId,
        name: data.name,
        prompt: renderedPrompt,
        variables: JSON.stringify(data.variables),
        providerId: data.providerId,
        model: data.model,
        output,
        error,
        promptTokens,
        completionTokens,
        totalTokens,
        cost,
        duration,
      },
    });

    res.json({
      ...test,
      variables: JSON.parse(test.variables),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to run test' });
  }
});

// 批量对比测试（同时测试多个模型）
router.post('/compare', async (req: Request, res: Response) => {
  try {
    const CompareSchema = z.object({
      templateId: z.string().optional(),
      name: z.string().min(1),
      prompt: z.string().min(1),
      variables: z.record(z.any()).default({}),
      models: z.array(z.object({
        providerId: z.string().min(1),
        model: z.string().min(1),
      })),
    });

    const data = CompareSchema.parse(req.body);
    const results: any[] = [];

    // 并行执行所有测试
    const testPromises = data.models.map(async (modelConfig) => {
      const startTime = Date.now();
      const testName = `${data.name} - ${modelConfig.model}`;

      let output: string | null = null;
      let error: string | null = null;
      let promptTokens = 0;
      let completionTokens = 0;
      let totalTokens = 0;

      try {
        const result = await callLLM({
          providerId: modelConfig.providerId,
          model: modelConfig.model,
          prompt: data.prompt,
        });

        output = result.content;
        promptTokens = result.usage?.promptTokens || 0;
        completionTokens = result.usage?.completionTokens || 0;
        totalTokens = result.usage?.totalTokens || 0;
      } catch (err) {
        error = err instanceof Error ? err.message : 'Test failed';
      }

      const duration = Date.now() - startTime;
      const cost = calculateCost(modelConfig.model, promptTokens, completionTokens);

      // 保存测试记录
      const test = await prisma.promptTest.create({
        data: {
          templateId: data.templateId,
          name: testName,
          prompt: data.prompt,
          variables: JSON.stringify(data.variables),
          providerId: modelConfig.providerId,
          model: modelConfig.model,
          output,
          error,
          promptTokens,
          completionTokens,
          totalTokens,
          cost,
          duration,
        },
      });

      return {
        ...test,
        variables: JSON.parse(test.variables),
      };
    });

    const allResults = await Promise.all(testPromises);
    res.json(allResults);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to run comparison' });
  }
});

// 删除测试记录
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await prisma.promptTest.delete({
      where: { id: req.params.id },
    });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete test' });
  }
});

export default router;
