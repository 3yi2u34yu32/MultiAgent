const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:3001/api';

export interface AIProvider {
  id: string;
  name: string;
  type: 'openai' | 'anthropic' | 'azure' | 'google' | 'custom';
  baseUrl?: string;
  apiKey: string;
  models: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function fetchProviders(): Promise<AIProvider[]> {
  const response = await fetch(`${API_BASE}/providers`);
  if (!response.ok) throw new Error('Failed to fetch providers');
  const providers = await response.json();
  return providers.map((p: any) => ({
    ...p,
    models: typeof p.models === 'string' ? JSON.parse(p.models) : (p.models || []),
  }));
}

export async function createProvider(data: Omit<AIProvider, 'id' | 'createdAt' | 'updatedAt'>): Promise<AIProvider> {
  const response = await fetch(`${API_BASE}/providers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Failed to create provider');
  const provider = await response.json();
  return {
    ...provider,
    models: typeof provider.models === 'string' ? JSON.parse(provider.models) : (provider.models || []),
  };
}

export async function updateProvider(id: string, data: Partial<Omit<AIProvider, 'id' | 'createdAt' | 'updatedAt'>>): Promise<AIProvider> {
  const response = await fetch(`${API_BASE}/providers/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Failed to update provider');
  const provider = await response.json();
  return {
    ...provider,
    models: typeof provider.models === 'string' ? JSON.parse(provider.models) : (provider.models || []),
  };
}

export async function deleteProvider(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/providers/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete provider');
}

export async function testProviderConnection(id: string): Promise<{ success: boolean; message: string }> {
  const response = await fetch(`${API_BASE}/providers/${id}/test`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to test connection');
  return response.json();
}

export interface NodeExecution {
  id: string;
  executionId: string;
  nodeId: string;
  nodeType: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input: any;
  output: any;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  duration: number | null;
}

export interface Execution {
  id: string;
  workflowId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  input: any;
  output: any;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  workflow?: { id: string; name: string };
  nodeExecutions?: NodeExecution[];
}

export async function executeDirect(
  nodes: any[],
  edges: any[],
  input: Record<string, unknown>
): Promise<{ executionId: string; status: string }> {
  const response = await fetch(`${API_BASE}/executions/execute-direct`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nodes, edges, input }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || '执行失败');
  }
  return response.json();
}

export async function fetchExecution(id: string): Promise<Execution> {
  const response = await fetch(`${API_BASE}/executions/${id}`);
  if (!response.ok) throw new Error('Failed to fetch execution');
  return response.json();
}

export async function fetchExecutions(params?: {
  workflowId?: string;
  status?: string;
}): Promise<Execution[]> {
  const queryParams = new URLSearchParams();
  if (params?.workflowId) queryParams.append('workflowId', params.workflowId);
  if (params?.status) queryParams.append('status', params.status);
  
  const response = await fetch(`${API_BASE}/executions?${queryParams.toString()}`);
  if (!response.ok) throw new Error('Failed to fetch executions');
  return response.json();
}

export interface PromptTemplate {
  id: string;
  name: string;
  description?: string;
  content: string;
  variables: Array<{
    name: string;
    type: 'string' | 'number' | 'boolean' | 'array' | 'object';
    required: boolean;
    defaultValue?: unknown;
  }>;
  version: number;
  status: string;
  parentId?: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export async function fetchTemplates(): Promise<PromptTemplate[]> {
  const response = await fetch(`${API_BASE}/templates`);
  if (!response.ok) throw new Error('Failed to fetch templates');
  return response.json();
}

export async function fetchTemplate(id: string): Promise<PromptTemplate> {
  const response = await fetch(`${API_BASE}/templates/${id}`);
  if (!response.ok) throw new Error('Failed to fetch template');
  return response.json();
}

export async function createTemplate(data: Omit<PromptTemplate, 'id' | 'createdAt' | 'updatedAt' | 'version'>): Promise<PromptTemplate> {
  const response = await fetch(`${API_BASE}/templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to create template');
  }
  return response.json();
}

export async function updateTemplate(id: string, data: Partial<Omit<PromptTemplate, 'id' | 'createdAt' | 'updatedAt' | 'version'>>): Promise<PromptTemplate> {
  const response = await fetch(`${API_BASE}/templates/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to update template');
  }
  return response.json();
}

export async function deleteTemplate(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/templates/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete template');
}

export async function testPromptTemplate({
  templateId,
  providerId,
  model,
  variables,
}: {
  templateId: string;
  providerId: string;
  model: string;
  variables: Record<string, any>;
}): Promise<{ output: string }> {
  const response = await fetch(`${API_BASE}/templates/${templateId}/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId, model, variables }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || '测试失败');
  }
  return response.json();
}

export async function fetchTemplateVersions(id: string): Promise<PromptTemplate[]> {
  const response = await fetch(`${API_BASE}/templates/${id}/versions`);
  if (!response.ok) throw new Error('Failed to fetch versions');
  return response.json();
}

export async function rollbackTemplate(id: string, version: number): Promise<PromptTemplate> {
  const response = await fetch(`${API_BASE}/templates/${id}/rollback/${version}`, {
    method: 'POST',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to rollback');
  }
  return response.json();
}

export interface TemplateStats {
  id: string;
  name: string;
  usageCount: number;
  version: number;
  updatedAt: string;
}

export async function fetchTemplateStats(): Promise<TemplateStats[]> {
  const response = await fetch(`${API_BASE}/templates/stats/usage`);
  if (!response.ok) throw new Error('Failed to fetch stats');
  return response.json();
}

export async function exportTemplate(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/templates/${id}/export`);
  if (!response.ok) throw new Error('Failed to export template');
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `template-${id}.json`;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

export async function importTemplate(data: any): Promise<PromptTemplate> {
  const response = await fetch(`${API_BASE}/templates/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to import template');
  }
  return response.json();
}

export interface SubWorkflow {
  id: string;
  name: string;
  description?: string;
  definition?: any;
  status: string;
  isSubWorkflow: boolean;
  inputParams: Array<{
    name: string;
    type: string;
    required?: boolean;
    description?: string;
    defaultValue?: unknown;
  }>;
  outputParams: Array<{
    name: string;
    type: string;
    description?: string;
  }>;
  version: number;
  parentId?: string;
  createdAt: string;
  updatedAt: string;
}

export async function fetchSubWorkflows(): Promise<SubWorkflow[]> {
  const response = await fetch(`${API_BASE}/workflows/sub-workflows`);
  if (!response.ok) throw new Error('Failed to fetch sub-workflows');
  return response.json();
}

export async function fetchWorkflowVersions(id: string): Promise<SubWorkflow[]> {
  const response = await fetch(`${API_BASE}/workflows/${id}/versions`);
  if (!response.ok) throw new Error('Failed to fetch workflow versions');
  return response.json();
}

export async function publishWorkflow(
  id: string,
  inputParams?: SubWorkflow['inputParams'],
  outputParams?: SubWorkflow['outputParams']
): Promise<SubWorkflow> {
  const response = await fetch(`${API_BASE}/workflows/${id}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputParams, outputParams }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to publish workflow');
  }
  return response.json();
}

export async function rollbackWorkflow(id: string, version: number): Promise<SubWorkflow> {
  const response = await fetch(`${API_BASE}/workflows/${id}/rollback/${version}`, {
    method: 'POST',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to rollback workflow');
  }
  return response.json();
}

export async function unpublishWorkflow(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/workflows/${id}/unpublish`, {
    method: 'POST',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to unpublish workflow');
  }
}

export async function fetchWorkflows(): Promise<any[]> {
  const response = await fetch(`${API_BASE}/workflows`);
  if (!response.ok) throw new Error('Failed to fetch workflows');
  return response.json();
}

export async function fetchWorkflow(id: string): Promise<any> {
  const response = await fetch(`${API_BASE}/workflows/${id}`);
  if (!response.ok) throw new Error('Failed to fetch workflow');
  return response.json();
}

export async function createWorkflow(data: {
  name: string;
  description?: string;
  definition: any;
  status?: string;
}): Promise<any> {
  const response = await fetch(`${API_BASE}/workflows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to create workflow');
  }
  return response.json();
}

export async function updateWorkflow(id: string, data: Partial<{
  name: string;
  description: string;
  definition: any;
  status: string;
}>): Promise<any> {
  const response = await fetch(`${API_BASE}/workflows/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to update workflow');
  }
  return response.json();
}

export async function deleteWorkflow(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/workflows/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete workflow');
}

export async function cancelExecution(id: string): Promise<{ message: string; executionId: string; status: string }> {
  const response = await fetch(`${API_BASE}/executions/${id}/cancel`, {
    method: 'POST',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to cancel execution');
  }
  return response.json();
}

export async function resumeExecution(id: string): Promise<{ message: string; executionId: string; status: string }> {
  const response = await fetch(`${API_BASE}/executions/${id}/resume`, {
    method: 'POST',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to resume execution');
  }
  return response.json();
}

// Performance Analysis Types
export interface NodePerformanceStat {
  nodeId: string;
  status: string;
  duration: number | null;
  startedAt: string | null;
  completedAt: string | null;
  retryCount: number;
  error: string | null;
}

export interface PerformanceReport {
  executionId: string;
  workflowId: string;
  status: string;
  totalDuration: number;
  totalNodes: number;
  completedNodes: number;
  failedNodes: number;
  avgNodeDuration: number;
  slowNodes: NodePerformanceStat[];
  failedNodesList: NodePerformanceStat[];
  highRetryNodes: NodePerformanceStat[];
  nodeStats: NodePerformanceStat[];
}

export interface ExecutionHistoryStat {
  executionId: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  totalDuration: number;
  totalNodes: number;
  completedNodes: number;
  failedNodes: number;
  avgNodeDuration: number;
}

export interface ExecutionHistoryReport {
  workflowId: string;
  executionsCount: number;
  historyStats: ExecutionHistoryStat[];
  avgDurationTrend: number;
}

export async function fetchPerformanceReport(executionId: string): Promise<PerformanceReport> {
  const response = await fetch(`${API_BASE}/executions/${executionId}/performance`);
  if (!response.ok) throw new Error('Failed to fetch performance report');
  return response.json();
}

export async function fetchExecutionHistory(workflowId: string): Promise<ExecutionHistoryReport> {
  const response = await fetch(`${API_BASE}/executions/workflow/${workflowId}/history`);
  if (!response.ok) throw new Error('Failed to fetch execution history');
  return response.json();
}

// Prompt Test Types
export interface PromptTest {
  id: string;
  templateId?: string;
  template?: PromptTemplate;
  name: string;
  prompt: string;
  variables: Record<string, any>;
  providerId: string;
  model: string;
  output?: string;
  error?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
  duration?: number;
  createdAt: string;
}

export async function fetchTests(): Promise<PromptTest[]> {
  const response = await fetch(`${API_BASE}/tests`);
  if (!response.ok) throw new Error('Failed to fetch tests');
  return response.json();
}

export async function fetchTestsByTemplate(templateId: string): Promise<PromptTest[]> {
  const response = await fetch(`${API_BASE}/tests/template/${templateId}`);
  if (!response.ok) throw new Error('Failed to fetch tests');
  return response.json();
}

export async function fetchTest(id: string): Promise<PromptTest> {
  const response = await fetch(`${API_BASE}/tests/${id}`);
  if (!response.ok) throw new Error('Failed to fetch test');
  return response.json();
}

export async function runTest(data: {
  templateId?: string;
  name: string;
  prompt: string;
  variables: Record<string, any>;
  providerId: string;
  model: string;
}): Promise<PromptTest> {
  const response = await fetch(`${API_BASE}/tests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to run test');
  }
  return response.json();
}

export async function runComparison(data: {
  templateId?: string;
  name: string;
  prompt: string;
  variables: Record<string, any>;
  models: Array<{ providerId: string; model: string }>;
}): Promise<PromptTest[]> {
  const response = await fetch(`${API_BASE}/tests/compare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to run comparison');
  }
  return response.json();
}

export async function deleteTest(id: string): Promise<void> {
  const response = await fetch(`${API_BASE}/tests/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete test');
}

// Cost Statistics Types
export interface CostNodeExecution {
  nodeId: string;
  status: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
  duration: number | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface CostModelStat {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
  count: number;
}

export interface CostWorkflowStat {
  workflowId: string;
  workflowName: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
  count: number;
}

export interface CostReport {
  executionId: string;
  workflowId: string;
  workflowName: string;
  status: string;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCost: number;
  modelStats: CostModelStat[];
  nodeExecutions: CostNodeExecution[];
}

export interface CostOverviewStats {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCost: number;
  modelStats: CostModelStat[];
  workflowStats: CostWorkflowStat[];
  totalLLMCalls: number;
}

export async function fetchCostReport(executionId: string): Promise<CostReport> {
  const response = await fetch(`${API_BASE}/executions/${executionId}/cost`);
  if (!response.ok) throw new Error('Failed to fetch cost report');
  return response.json();
}

export async function fetchCostOverview(params?: {
  startDate?: string;
  endDate?: string;
  workflowId?: string;
}): Promise<CostOverviewStats> {
  const queryParams = new URLSearchParams();
  if (params?.startDate) queryParams.append('startDate', params.startDate);
  if (params?.endDate) queryParams.append('endDate', params.endDate);
  if (params?.workflowId) queryParams.append('workflowId', params.workflowId);
  
  const response = await fetch(`${API_BASE}/executions/stats/overview?${queryParams.toString()}`);
  if (!response.ok) throw new Error('Failed to fetch cost overview');
  return response.json();
}
