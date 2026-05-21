export interface WorkflowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: {
    label: string;
    color?: string;
    icon?: string;
    status?: string;
    config: NodeConfig;
  };
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface WorkflowDefinition {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface NodeConfig {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  prompt?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  parameters?: ParameterDefinition[];
  branches?: ConditionBranch[];
  defaultBranch?: string;
  loopConfig?: LoopConfig;
  timeoutConfig?: TimeoutConfig;
  retryConfig?: RetryConfig;
  [key: string]: unknown;
}

export interface TimeoutConfig {
  timeout?: number; // 超时时间（秒）
}

export interface RetryConfig {
  maxRetries?: number; // 最大重试次数
  initialDelay?: number; // 初始延迟（毫秒）
  maxDelay?: number; // 最大延迟（毫秒）
  backoffMultiplier?: number; // 退避倍数
  retryableErrors?: string[]; // 可重试的错误类型
}

export interface ConditionBranch {
  id: string;
  label: string;
  variable?: string;
  operator?: ConditionOperator;
  value?: string;
}

export interface ParallelBranch {
  id: string;
  label: string;
}

export interface LoopConfig {
  loopType: 'for_each' | 'count' | 'while';
  arrayVariable?: string;
  iterationCount?: number;
  whileCondition?: string;
  maxIterations?: number;
  currentItemVariable?: string;
  currentIndexVariable?: string;
  continueOnError?: boolean;
}

export type ConditionOperator = 
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'greater_than'
  | 'less_than'
  | 'greater_than_or_equals'
  | 'less_than_or_equals'
  | 'is_empty'
  | 'is_not_empty'
  | 'regex_match';

export interface ParameterDefinition {
  name: string;
  type: string;
  required?: boolean;
  description?: string;
  defaultValue?: unknown;
}

export interface ExecutionContext {
  executionId: string;
  input: Record<string, unknown>;
  variables: Record<string, unknown>;
  results: Record<string, NodeExecutionResult>;
  startedAt: Date;
}

export interface NodeExecutionResult {
  nodeId: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input?: unknown;
  output?: unknown;
  error?: string;
  startedAt?: Date;
  completedAt?: Date;
  duration?: number;
}

export interface LLMCallParams {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  model: string;
  prompt: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
}

export interface AIProvider {
  id: string;
  name: string;
  type: 'openai' | 'anthropic' | 'azure' | 'google' | 'custom';
  baseUrl?: string;
  apiKey: string;
  models: string[];
  isActive: boolean;
}

export interface SubWorkflowConfig {
  workflowId: string;
  workflowName?: string;
  version?: number;
  inputMapping?: Record<string, string>;
  outputMapping?: Record<string, string>;
  timeout?: number;
}

export interface SubWorkflowResult {
  status: 'success' | 'failed';
  output?: unknown;
  error?: string;
  duration: number;
  version?: number;
}

export interface Trigger {
  id: string;
  workflowId: string;
  type: 'webhook' | 'schedule' | 'polling';
  name: string;
  config: WebhookTriggerConfig | ScheduleTriggerConfig | PollingTriggerConfig;
  isActive: boolean;
  lastTriggered?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebhookTriggerConfig {
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  secret?: string;
  inputMapping?: Record<string, string>;
}

export interface ScheduleTriggerConfig {
  cronExpression: string;
  timezone?: string;
  input?: Record<string, unknown>;
}

export interface PollingTriggerConfig {
  url: string;
  method: 'GET' | 'POST';
  interval: number; // 秒
  headers?: Record<string, string>;
  condition?: string; // 触发条件
}
