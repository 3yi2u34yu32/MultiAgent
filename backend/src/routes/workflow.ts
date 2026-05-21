import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';

const router = Router();

const WorkflowSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  definition: z.object({
    nodes: z.array(z.object({
      id: z.string(),
      type: z.string(),
      position: z.object({ x: z.number(), y: z.number() }),
      data: z.object({ label: z.string(), config: z.record(z.unknown()) }),
    })),
    edges: z.array(z.object({
      id: z.string(),
      source: z.string(),
      target: z.string(),
      label: z.string().optional(),
    })),
  }),
  status: z.enum(['draft', 'published', 'archived']).optional(),
});

router.get('/', async (_req: Request, res: Response) => {
  try {
    const workflows = await prisma.workflow.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    res.json(workflows);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch workflows' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const workflow = await prisma.workflow.findUnique({
      where: { id: req.params.id },
    });
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' });
    }
    res.json(workflow);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch workflow' });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data = WorkflowSchema.parse(req.body);
    const workflow = await prisma.workflow.create({
      data: {
        name: data.name,
        description: data.description,
        definition: JSON.stringify(data.definition),
        status: data.status || 'draft',
      },
    });
    res.status(201).json(workflow);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to create workflow' });
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const data = WorkflowSchema.partial().parse(req.body);
    const workflow = await prisma.workflow.update({
      where: { id: req.params.id },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.definition && { definition: JSON.stringify(data.definition) }),
        ...(data.status && { status: data.status }),
      },
    });
    res.json(workflow);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to update workflow' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await prisma.workflow.delete({
      where: { id: req.params.id },
    });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete workflow' });
  }
});

router.get('/sub-workflows', async (_req: Request, res: Response) => {
  try {
    const workflows = await prisma.workflow.findMany({
      where: { 
        isSubWorkflow: true,
        status: 'published',
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json(workflows.map(w => ({
      ...w,
      inputParams: JSON.parse(w.inputParams || '[]'),
      outputParams: JSON.parse(w.outputParams || '[]'),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch sub-workflows' });
  }
});

router.post('/:id/publish', async (req: Request, res: Response) => {
  try {
    const workflow = await prisma.workflow.findUnique({
      where: { id: req.params.id },
    });
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' });
    }

    const { inputParams, outputParams } = req.body || {};
    const startNode = JSON.parse(workflow.definition).nodes?.find((n: any) => n.type === 'start');
    const endNode = JSON.parse(workflow.definition).nodes?.find((n: any) => n.type === 'end');
    
    const inferredInputParams = inputParams || (startNode?.data?.config?.parameters || []);
    const inferredOutputParams = outputParams || (endNode?.data?.config?.outputParameters || []);

    if (workflow.isSubWorkflow) {
      const latestVersion = await prisma.workflow.findFirst({
        where: { parentId: workflow.parentId || workflow.id },
        orderBy: { version: 'desc' },
      });
      const newVersion = (latestVersion?.version || workflow.version) + 1;
      
      const newWorkflow = await prisma.workflow.create({
        data: {
          name: workflow.name,
          description: workflow.description,
          definition: workflow.definition,
          status: 'published',
          isSubWorkflow: true,
          inputParams: JSON.stringify(inferredInputParams),
          outputParams: JSON.stringify(inferredOutputParams),
          version: newVersion,
          parentId: workflow.parentId || workflow.id,
        },
      });
      
      await prisma.workflow.update({
        where: { id: workflow.id },
        data: { status: 'archived' },
      });
      
      return res.json({
        ...newWorkflow,
        inputParams: JSON.parse(newWorkflow.inputParams || '[]'),
        outputParams: JSON.parse(newWorkflow.outputParams || '[]'),
      });
    } else {
      const updated = await prisma.workflow.update({
        where: { id: req.params.id },
        data: {
          status: 'published',
          isSubWorkflow: true,
          inputParams: JSON.stringify(inferredInputParams),
          outputParams: JSON.stringify(inferredOutputParams),
        },
      });
      
      return res.json({
        ...updated,
        inputParams: JSON.parse(updated.inputParams || '[]'),
        outputParams: JSON.parse(updated.outputParams || '[]'),
      });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to publish workflow' });
  }
});

router.get('/:id/versions', async (req: Request, res: Response) => {
  try {
    const workflow = await prisma.workflow.findUnique({
      where: { id: req.params.id },
    });
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' });
    }

    const parentId = workflow.parentId || workflow.id;
    const versions = await prisma.workflow.findMany({
      where: {
        OR: [
          { id: parentId },
          { parentId: parentId },
        ],
        isSubWorkflow: true,
      },
      orderBy: { version: 'desc' },
    });
    
    res.json(versions.map(v => ({
      ...v,
      inputParams: JSON.parse(v.inputParams || '[]'),
      outputParams: JSON.parse(v.outputParams || '[]'),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch versions' });
  }
});

router.post('/:id/rollback/:version', async (req: Request, res: Response) => {
  try {
    const targetVersion = parseInt(req.params.version);
    const workflow = await prisma.workflow.findUnique({
      where: { id: req.params.id },
    });
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' });
    }

    const parentId = workflow.parentId || workflow.id;
    const targetWorkflow = await prisma.workflow.findFirst({
      where: { 
        OR: [
          { id: parentId, version: targetVersion },
          { parentId: parentId, version: targetVersion },
        ],
      },
    });
    
    if (!targetWorkflow) {
      return res.status(404).json({ error: 'Version not found' });
    }

    const latestVersion = await prisma.workflow.findFirst({
      where: { parentId },
      orderBy: { version: 'desc' },
    });
    const newVersion = (latestVersion?.version || 1) + 1;

    const newWorkflow = await prisma.workflow.create({
      data: {
        name: targetWorkflow.name,
        description: targetWorkflow.description,
        definition: targetWorkflow.definition,
        status: 'published',
        isSubWorkflow: true,
        inputParams: targetWorkflow.inputParams,
        outputParams: targetWorkflow.outputParams,
        version: newVersion,
        parentId: parentId,
      },
    });

    await prisma.workflow.update({
      where: { id: workflow.id },
      data: { status: 'archived' },
    });

    res.json({
      ...newWorkflow,
      inputParams: JSON.parse(newWorkflow.inputParams || '[]'),
      outputParams: JSON.parse(newWorkflow.outputParams || '[]'),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to rollback' });
  }
});

router.post('/:id/unpublish', async (req: Request, res: Response) => {
  try {
    const workflow = await prisma.workflow.findUnique({
      where: { id: req.params.id },
    });
    if (!workflow) {
      return res.status(404).json({ error: 'Workflow not found' });
    }

    const updated = await prisma.workflow.update({
      where: { id: req.params.id },
      data: {
        status: 'draft',
        isSubWorkflow: false,
      },
    });
    
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: 'Failed to unpublish workflow' });
  }
});

export default router;
