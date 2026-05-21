export interface Workflow {
  id: string;
  name: string;
  description?: string;
  definition: WorkflowDefinition;
  status: 'draft' | 'published' | 'archived';
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkflowDefinition {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowNode {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: NodeData;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export type NodeType =
  | 'start'
  | 'end'
  | 'llm'
  | 'condition'
  | 'loop'
  | 'parallel'
  | 'http'
  | 'code'
  | 'file'
  | 'variable'
  | 'json'
  | 'string'
  | 'array'
  | 'transform'
  | 'webhook'
  | 'schedule'
  | 'polling'
  | 'subWorkflow';

export interface NodeData {
  label: string;
  config: Record<string, unknown>;
}

export interface Execution {
  id: string;
  workflowId: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt?: Date;
  completedAt?: Date;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
  nodeExecutions: NodeExecution[];
}

export interface NodeExecution {
  nodeId: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt?: Date;
  completedAt?: Date;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
  duration?: number;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description?: string;
  content: string;
  variables: TemplateVariable[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TemplateVariable {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  required: boolean;
  defaultValue?: unknown;
}

export interface AIProvider {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl?: string;
  apiKey: string;
  models: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ProviderType = 'openai' | 'anthropic' | 'azure' | 'google' | 'custom';

export interface NodeLibraryItem {
  type: NodeType;
  label: string;
  description: string;
  color: string;
  icon: string;
}

export interface NodeCategory {
  id: string;
  label: string;
  icon: string;
  items: NodeLibraryItem[];
}

export const NODE_LIBRARY_CATEGORIES: NodeCategory[] = [
  {
    id: 'trigger',
    label: '触发器',
    icon: '⚡',
    items: [
      { type: 'webhook', label: 'Webhook', description: '接收外部 HTTP 请求触发', color: '#ff6b6b', icon: '🔗' },
      { type: 'schedule', label: '定时触发', description: '按 Cron 表达式定时执行', color: '#ffa94d', icon: '⏰' },
    ],
  },
  {
    id: 'llm',
    label: 'LLM',
    icon: '🤖',
    items: [
      { type: 'llm', label: 'LLM 调用', description: '调用 AI 大语言模型', color: '#4dabf7', icon: '🧠' },
    ],
  },
  {
    id: 'logic',
    label: '逻辑控制',
    icon: '🔀',
    items: [
      { type: 'condition', label: '条件分支', description: '根据条件选择执行路径', color: '#ffd43b', icon: '❓' },
      { type: 'loop', label: '循环', description: '对集合重复执行处理', color: '#ff8787', icon: '🔄' },
      { type: 'parallel', label: '并行执行', description: '多个任务同时执行', color: '#da77f2', icon: '⚡' },
    ],
  },
  {
    id: 'data',
    label: '数据处理',
    icon: '📊',
    items: [
      { type: 'variable', label: '变量赋值', description: '设置或修改变量值', color: '#69db7c', icon: '📝' },
      { type: 'json', label: 'JSON 解析', description: '解析和提取 JSON 数据', color: '#74c0fc', icon: '{ }' },
      { type: 'string', label: '字符串处理', description: '字符串拼接、截取、替换', color: '#a9e34b', icon: '📃' },
      { type: 'array', label: '数组处理', description: '映射、过滤、聚合操作', color: '#f783ac', icon: '📋' },
      { type: 'transform', label: '数据转换', description: '类型和格式转换', color: '#4ecdc4', icon: '🔧' },
    ],
  },
  {
    id: 'integration',
    label: '集成',
    icon: '🔌',
    items: [
      { type: 'http', label: 'HTTP 请求', description: '发送 HTTP 请求到外部服务', color: '#845ef7', icon: '🌐' },
      { type: 'code', label: '代码执行', description: '执行 JavaScript 代码片段', color: '#20c997', icon: '💻' },
      { type: 'file', label: '文件读写', description: '读取或写入文件内容', color: '#5c7cfa', icon: '📄' },
      { type: 'subWorkflow', label: '子工作流', description: '调用其他工作流', color: '#e599f7', icon: '📦' },
    ],
  },
  {
    id: 'io',
    label: '输入输出',
    icon: '📥',
    items: [
      { type: 'start', label: '开始', description: '定义工作流输入参数', color: '#51cf66', icon: '▶️' },
      { type: 'end', label: '结束', description: '定义工作流输出结果', color: '#ff6b6b', icon: '⏹️' },
    ],
  },
];
