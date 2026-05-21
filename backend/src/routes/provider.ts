import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { z } from 'zod';
import crypto from 'crypto';

const router = Router();

const ProviderSchema = z.object({
  name: z.string().min(1),
  type: z.enum(['openai', 'anthropic', 'azure', 'google', 'custom']),
  baseUrl: z.string().url().optional(),
  apiKey: z.string().min(1),
  models: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

function encryptApiKey(apiKey: string): string {
  const key = Buffer.from(process.env.ENCRYPTION_KEY || 'default-key-32-chars-here!!!').slice(0, 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(apiKey, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decryptApiKey(encrypted: string): string {
  const key = Buffer.from(process.env.ENCRYPTION_KEY || 'default-key-32-chars-here!!!').slice(0, 32);
  const [ivHex, encryptedData] = encrypted.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

router.get('/', async (_req: Request, res: Response) => {
  try {
    const providers = await prisma.aIProvider.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json(providers.map(p => ({
      ...p,
      apiKey: decryptApiKey(p.apiKey),
    })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch providers' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const provider = await prisma.aIProvider.findUnique({
      where: { id: req.params.id },
    });
    if (!provider) {
      return res.status(404).json({ error: 'Provider not found' });
    }
    res.json({
      ...provider,
      apiKey: decryptApiKey(provider.apiKey),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch provider' });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const data = ProviderSchema.parse(req.body);
    const encryptedApiKey = encryptApiKey(data.apiKey);
    const provider = await prisma.aIProvider.create({
      data: {
        name: data.name,
        type: data.type,
        baseUrl: data.baseUrl,
        apiKey: encryptedApiKey,
        models: JSON.stringify(data.models || []),
        isActive: data.isActive ?? true,
      },
    });
    res.status(201).json({
      ...provider,
      apiKey: data.apiKey,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to create provider' });
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const data = ProviderSchema.partial().parse(req.body);
    const updateData: Record<string, unknown> = {};
    if (data.name) updateData.name = data.name;
    if (data.type) updateData.type = data.type;
    if (data.baseUrl !== undefined) updateData.baseUrl = data.baseUrl;
    if (data.models) updateData.models = JSON.stringify(data.models);
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.apiKey) updateData.apiKey = encryptApiKey(data.apiKey);

    const provider = await prisma.aIProvider.update({
      where: { id: req.params.id },
      data: updateData,
    });
    res.json({
      ...provider,
      apiKey: data.apiKey || decryptApiKey(provider.apiKey),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(500).json({ error: 'Failed to update provider' });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await prisma.aIProvider.delete({
      where: { id: req.params.id },
    });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete provider' });
  }
});

router.post('/:id/test', async (req: Request, res: Response) => {
  try {
    const provider = await prisma.aIProvider.findUnique({
      where: { id: req.params.id },
    });
    if (!provider) {
      return res.status(404).json({ error: 'Provider not found' });
    }

    const key = Buffer.from(process.env.ENCRYPTION_KEY || 'default-key-32-chars-here!!!').slice(0, 32);
    const [ivHex, encryptedData] = provider.apiKey.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    const apiKey = decrypted;

    let testResult: { success: boolean; message: string };

    switch (provider.type) {
      case 'openai':
      case 'custom':
        testResult = await testOpenAICompatible(provider.baseUrl || 'https://api.openai.com/v1', apiKey, provider.models);
        break;
      case 'anthropic':
        testResult = await testAnthropic(provider.baseUrl || 'https://api.anthropic.com/v1', apiKey, provider.models);
        break;
      case 'azure':
        testResult = await testAzureOpenAI(provider.baseUrl || '', apiKey, provider.models);
        break;
      case 'google':
        testResult = await testGoogleAI(provider.baseUrl || 'https://generativelanguage.googleapis.com/v1', apiKey, provider.models);
        break;
      default:
        testResult = { success: false, message: 'Unknown provider type' };
    }

    res.json(testResult);
  } catch (error) {
    res.status(500).json({ error: 'Failed to test connection', message: error instanceof Error ? error.message : 'Unknown error' });
  }
});

async function testOpenAICompatible(baseUrl: string, apiKey: string, modelsStr: string): Promise<{ success: boolean; message: string }> {
  try {
    const models = JSON.parse(modelsStr) as string[];
    const testModel = models[0] || 'gpt-3.5-turbo';
    const url = `${baseUrl}/chat/completions`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: testModel,
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, message: `API error: ${response.status} - ${errorText}` };
    }
    return { success: true, message: 'Connection successful!' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

async function testAnthropic(baseUrl: string, apiKey: string, modelsStr: string): Promise<{ success: boolean; message: string }> {
  try {
    const models = JSON.parse(modelsStr) as string[];
    const testModel = models[0] || 'claude-3-haiku-20240307';
    const url = `${baseUrl}/messages`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: testModel,
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, message: `API error: ${response.status} - ${errorText}` };
    }
    return { success: true, message: 'Connection successful!' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

async function testAzureOpenAI(baseUrl: string, apiKey: string, modelsStr: string): Promise<{ success: boolean; message: string }> {
  try {
    const models = JSON.parse(modelsStr) as string[];
    const testModel = models[0] || 'gpt-35-turbo';
    const url = `${baseUrl}/chat/completions?api-version=2024-02-01`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        model: testModel,
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, message: `API error: ${response.status} - ${errorText}` };
    }
    return { success: true, message: 'Connection successful!' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

async function testGoogleAI(baseUrl: string, apiKey: string, modelsStr: string): Promise<{ success: boolean; message: string }> {
  try {
    const models = JSON.parse(modelsStr) as string[];
    const testModel = models[0] || 'gemini-1.5-flash';
    const url = `${baseUrl}/models/${testModel}:generateContent?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Hi' }] }],
        generationConfig: { maxOutputTokens: 5 },
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, message: `API error: ${response.status} - ${errorText}` };
    }
    return { success: true, message: 'Connection successful!' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export default router;
