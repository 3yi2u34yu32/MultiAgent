import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';
import { callLLM, interpolatePrompt } from '../lib/llm-adapter';

const router = Router();

const TemplateSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  content: z.string().min(1),
  variables: z.array(z.object({
    name: z.string(),
    type: z.enum(['string', 'number', 'boolean', 'array', 'object']),
    required: z.boolean(),
    defaultValue: z.unknown().optional(),
  })).optional(),
});

router.get('/', async (_req: Request, res: Response) => {
  try {
    const templates = await prisma.promptTemplate.findMany({
      where: { status: 'current' },
      orderBy: { updatedAt: 'desc' },
    });
    res.json(templates.map(t => ({
      ...t,
      variables: JSON.parse(t.variables),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const template = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });
    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }
    res.json({
      ...template,
      variables: JSON.parse(template.variables),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch template' });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data = TemplateSchema.parse(req.body);
    const template = await prisma.promptTemplate.create({
      data: {
        name: data.name,
        description: data.description,
        content: data.content,
        variables: JSON.stringify(data.variables || []),
      },
    });
    res.status(201).json({
      ...template,
      variables: JSON.parse(template.variables),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to create template' });
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const data = TemplateSchema.partial().parse(req.body);
    const currentTemplate = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });
    
    if (!currentTemplate) {
      return res.status(404).json({ error: 'Template not found' });
    }

    // Archive the current template
    await prisma.promptTemplate.update({
      where: { id: req.params.id },
      data: { status: 'archived' },
    });

    // Create a new version
    const newVersion = currentTemplate.version + 1;
    const template = await prisma.promptTemplate.create({
      data: {
        name: data.name || currentTemplate.name,
        description: data.description !== undefined ? data.description : currentTemplate.description,
        content: data.content || currentTemplate.content,
        variables: JSON.stringify(data.variables || JSON.parse(currentTemplate.variables)),
        version: newVersion,
        status: 'current',
        parentId: currentTemplate.parentId || currentTemplate.id,
        usageCount: currentTemplate.usageCount,
      },
    });

    res.json({
      ...template,
      variables: JSON.parse(template.variables),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to update template' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await prisma.promptTemplate.deleteMany({
      where: { 
        OR: [
          { id: req.params.id },
          { parentId: req.params.id },
        ],
      },
    });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete template' });
  }
});

router.post('/:id/test', async (req: Request, res: Response) => {
  try {
    const TestSchema = z.object({
      providerId: z.string(),
      model: z.string(),
      variables: z.record(z.unknown()),
    });

    const data = TestSchema.parse(req.body);
    const template = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });

    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }

    // Increment usage count
    await prisma.promptTemplate.update({
      where: { id: req.params.id },
      data: { usageCount: { increment: 1 } },
    });

    // Interpolate prompt
    const renderedPrompt = interpolatePrompt(template.content, data.variables);

    // Call LLM
    const result = await callLLM({
      providerId: data.providerId,
      model: data.model,
      prompt: renderedPrompt,
    });

    res.json({ output: result.content });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    if (error instanceof Error) {
      return res.status(500).json({ error: error.message });
    }
    res.status(500).json({ error: '测试失败' });
  }
});

// Version history
router.get('/:id/versions', async (req: Request, res: Response) => {
  try {
    const template = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });
    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }

    const parentId = template.parentId || template.id;
    const versions = await prisma.promptTemplate.findMany({
      where: {
        OR: [
          { id: parentId },
          { parentId: parentId },
        ],
      },
      orderBy: { version: 'desc' },
    });
    
    res.json(versions.map(v => ({
      ...v,
      variables: JSON.parse(v.variables),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch versions' });
  }
});

// Rollback to a version
router.post('/:id/rollback/:version', async (req: Request, res: Response) => {
  try {
    const targetVersion = parseInt(req.params.version);
    const template = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });
    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }

    const parentId = template.parentId || template.id;
    const targetTemplate = await prisma.promptTemplate.findFirst({
      where: { 
        OR: [
          { id: parentId, version: targetVersion },
          { parentId: parentId, version: targetVersion },
        ],
      },
    });
    
    if (!targetTemplate) {
      return res.status(404).json({ error: 'Version not found' });
    }

    // Archive current template
    await prisma.promptTemplate.update({
      where: { id: template.id },
      data: { status: 'archived' },
    });

    const latestVersion = await prisma.promptTemplate.findFirst({
      where: { parentId },
      orderBy: { version: 'desc' },
    });
    const newVersion = (latestVersion?.version || 1) + 1;

    // Create new version from target
    const newTemplate = await prisma.promptTemplate.create({
      data: {
        name: targetTemplate.name,
        description: targetTemplate.description,
        content: targetTemplate.content,
        variables: targetTemplate.variables,
        version: newVersion,
        status: 'current',
        parentId: parentId,
        usageCount: template.usageCount,
      },
    });

    res.json({
      ...newTemplate,
      variables: JSON.parse(newTemplate.variables),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to rollback' });
  }
});

// Usage statistics
router.get('/stats/usage', async (_req: Request, res: Response) => {
  try {
    const templates = await prisma.promptTemplate.findMany({
      where: { status: 'current' },
      orderBy: { usageCount: 'desc' },
    });
    res.json(templates.map(t => ({
      id: t.id,
      name: t.name,
      usageCount: t.usageCount,
      version: t.version,
      updatedAt: t.updatedAt,
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

// Export template
router.get('/:id/export', async (req: Request, res: Response) => {
  try {
    const template = await prisma.promptTemplate.findUnique({
      where: { id: req.params.id },
    });
    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }

    const exportData = {
      name: template.name,
      description: template.description,
      content: template.content,
      variables: JSON.parse(template.variables),
      version: template.version,
      exportedAt: new Date().toISOString(),
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="template-${template.id}.json"`);
    res.json(exportData);
  } catch (error) {
    res.status(500).json({ error: 'Failed to export template' });
  }
});

// Import template
router.post('/import', async (req: Request, res: Response) => {
  try {
    const ImportSchema = z.object({
      name: z.string().min(1),
      description: z.string().optional(),
      content: z.string().min(1),
      variables: z.array(z.object({
        name: z.string(),
        type: z.enum(['string', 'number', 'boolean', 'array', 'object']),
        required: z.boolean(),
        defaultValue: z.unknown().optional(),
      })),
      version: z.number().optional(),
    });

    const data = ImportSchema.parse(req.body);
    const template = await prisma.promptTemplate.create({
      data: {
        name: data.name,
        description: data.description,
        content: data.content,
        variables: JSON.stringify(data.variables),
      },
    });
    res.status(201).json({
      ...template,
      variables: JSON.parse(template.variables),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to import template' });
  }
});

export default router;
