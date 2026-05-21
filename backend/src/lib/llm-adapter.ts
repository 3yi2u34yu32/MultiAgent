import crypto from 'crypto';
import prisma from './prisma';
import { LLMCallParams, AIProvider } from './types';

function encryptApiKey(apiKey: string): string {
  const key = Buffer.from(process.env.ENCRYPTION_KEY || 'default-key-32-chars-here!!!').slice(0, 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(apiKey, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decryptApiKey(encrypted: string): string {
  try {
    const key = Buffer.from(process.env.ENCRYPTION_KEY || 'default-key-32-chars-here!!!').slice(0, 32);
    const [ivHex, encryptedData] = encrypted.split(':');
    if (!ivHex || !encryptedData) {
      return encrypted;
    }
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return encrypted;
  }
}

export async function getProvider(providerId: string): Promise<AIProvider | null> {
  const provider = await prisma.aIProvider.findUnique({
    where: { id: providerId },
  });

  if (!provider || !provider.isActive) {
    return null;
  }

  return {
    id: provider.id,
    name: provider.name,
    type: provider.type as AIProvider['type'],
    baseUrl: provider.baseUrl || undefined,
    apiKey: decryptApiKey(provider.apiKey),
    models: JSON.parse(provider.models),
    isActive: provider.isActive,
  };
}

export interface LLMResponse {
  content: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  rawResponse?: unknown;
}

export async function callLLM(params: LLMCallParams): Promise<LLMResponse> {
  let baseUrl: string;
  let apiKey: string;

  if (params.baseUrl && params.apiKey) {
    baseUrl = params.baseUrl;
    apiKey = params.apiKey;
  } else if (params.providerId) {
    const provider = await getProvider(params.providerId);

    if (!provider) {
      throw new Error(`AI 提供商 ${params.providerId} 未找到或未启用`);
    }

    if (!provider.models.includes(params.model) && provider.models.length > 0) {
      throw new Error(`模型 ${params.model} 不在提供商 ${provider.name} 的可用模型列表中`);
    }

    baseUrl = provider.baseUrl || getDefaultBaseUrl(provider.type);
    apiKey = provider.apiKey;
  } else {
    throw new Error('请提供 AI 提供商 ID 或直接输入 Base URL 和 API Key');
  }

  return callOpenAICompatible(baseUrl, apiKey, params);
}

// 模型定价配置（美元/1K token）
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  // OpenAI
  'gpt-4o': { input: 0.005, output: 0.015 },
  'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
  'gpt-4': { input: 0.03, output: 0.06 },
  'gpt-4-turbo': { input: 0.01, output: 0.03 },
  'gpt-3.5-turbo': { input: 0.0005, output: 0.0015 },
  // Anthropic
  'claude-3-5-sonnet-20241022': { input: 0.003, output: 0.015 },
  'claude-3-opus-20240229': { input: 0.015, output: 0.075 },
  'claude-3-sonnet-20240229': { input: 0.003, output: 0.015 },
  'claude-3-haiku-20240307': { input: 0.00025, output: 0.00125 },
  // Google
  'gemini-2.0-flash-exp': { input: 0.000075, output: 0.0003 },
  'gemini-2.0-pro-exp': { input: 0.001, output: 0.004 },
  'gemini-1.5-flash': { input: 0.000075, output: 0.0003 },
  'gemini-1.5-pro': { input: 0.0035, output: 0.0105 },
};

// 默认定价（当模型不在列表中时使用）
const DEFAULT_PRICING = { input: 0.001, output: 0.003 };

// 计算成本
export function calculateCost(model: string, promptTokens: number, completionTokens: number): number {
  const pricing = MODEL_PRICING[model] || DEFAULT_PRICING;
  const inputCost = (promptTokens / 1000) * pricing.input;
  const outputCost = (completionTokens / 1000) * pricing.output;
  return inputCost + outputCost;
}

function getDefaultBaseUrl(type: string): string {
  switch (type) {
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'anthropic':
      return 'https://api.anthropic.com/v1';
    case 'google':
      return 'https://generativelanguage.googleapis.com/v1';
    default:
      return 'https://api.openai.com/v1';
  }
}

async function callOpenAICompatible(baseUrl: string, apiKey: string, params: LLMCallParams): Promise<LLMResponse> {
  const url = `${baseUrl}/chat/completions`;

  const requestBody: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'user', content: params.prompt },
    ],
  };

  if (params.temperature !== undefined) {
    requestBody.temperature = params.temperature;
  }
  if (params.topP !== undefined) {
    requestBody.top_p = params.topP;
  }
  if (params.maxTokens !== undefined) {
    requestBody.max_tokens = params.maxTokens;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI API 错误 (${response.status}): ${errorText}`);
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };

  const content = data.choices?.[0]?.message?.content || '';

  return {
    content,
    usage: data.usage ? {
      promptTokens: data.usage.prompt_tokens || 0,
      completionTokens: data.usage.completion_tokens || 0,
      totalTokens: data.usage.total_tokens || 0,
    } : undefined,
    rawResponse: data,
  };
}

async function callAnthropic(baseUrl: string, apiKey: string, params: LLMCallParams): Promise<LLMResponse> {
  const url = `${baseUrl}/messages`;

  const requestBody: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'user', content: params.prompt },
    ],
    max_tokens: params.maxTokens || 1024,
  };

  if (params.temperature !== undefined) {
    requestBody.temperature = params.temperature;
  }
  if (params.topP !== undefined) {
    requestBody.top_p = params.topP;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Anthropic API 错误 (${response.status}): ${errorText}`);
  }

  const data = await response.json() as {
    content?: Array<{ text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  const content = data.content?.[0]?.text || '';

  return {
    content,
    usage: data.usage ? {
      promptTokens: data.usage.input_tokens || 0,
      completionTokens: data.usage.output_tokens || 0,
      totalTokens: (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
    } : undefined,
    rawResponse: data,
  };
}

async function callAzureOpenAI(baseUrl: string, apiKey: string, params: LLMCallParams): Promise<LLMResponse> {
  const url = `${baseUrl}/chat/completions?api-version=2024-02-01`;

  const requestBody: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'user', content: params.prompt },
    ],
  };

  if (params.temperature !== undefined) {
    requestBody.temperature = params.temperature;
  }
  if (params.topP !== undefined) {
    requestBody.top_p = params.topP;
  }
  if (params.maxTokens !== undefined) {
    requestBody.max_tokens = params.maxTokens;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Azure OpenAI API 错误 (${response.status}): ${errorText}`);
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };

  const content = data.choices?.[0]?.message?.content || '';

  return {
    content,
    usage: data.usage ? {
      promptTokens: data.usage.prompt_tokens || 0,
      completionTokens: data.usage.completion_tokens || 0,
      totalTokens: data.usage.total_tokens || 0,
    } : undefined,
    rawResponse: data,
  };
}

async function callGoogleAI(baseUrl: string, apiKey: string, params: LLMCallParams): Promise<LLMResponse> {
  const url = `${baseUrl}/models/${params.model}:generateContent?key=${apiKey}`;

  const requestBody: Record<string, unknown> = {
    contents: [
      {
        parts: [{ text: params.prompt }],
      },
    ],
    generationConfig: {},
  };

  if (params.temperature !== undefined) {
    (requestBody.generationConfig as Record<string, unknown>).temperature = params.temperature;
  }
  if (params.topP !== undefined) {
    (requestBody.generationConfig as Record<string, unknown>).topP = params.topP;
  }
  if (params.maxTokens !== undefined) {
    (requestBody.generationConfig as Record<string, unknown>).maxOutputTokens = params.maxTokens;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Google AI API 错误 (${response.status}): ${errorText}`);
  }

  const data = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  const content = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

  return {
    content,
    usage: data.usageMetadata ? {
      promptTokens: data.usageMetadata.promptTokenCount || 0,
      completionTokens: data.usageMetadata.candidatesTokenCount || 0,
      totalTokens: data.usageMetadata.totalTokenCount || 0,
    } : undefined,
    rawResponse: data,
  };
}

export function interpolatePrompt(prompt: string, variables: Record<string, unknown>): string {
  let result = prompt;

  for (const [key, value] of Object.entries(variables)) {
    const placeholder = `{{${key}}}`;
    const stringValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
    result = result.split(placeholder).join(stringValue);
  }

  return result;
}
