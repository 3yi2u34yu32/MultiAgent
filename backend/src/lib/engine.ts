import prisma from './prisma';
import { WorkflowInterpreter } from './interpreter';
import { callLLM, interpolatePrompt, calculateCost } from './llm-adapter';
import { 
  WorkflowDefinition, 
  ExecutionContext, 
  NodeExecutionResult,
  WorkflowNode,
  NodeConfig,
  ParallelBranch,
  LoopConfig,
  SubWorkflowConfig,
  RetryConfig,
  TimeoutConfig
} from './types';

// 全局执行取消控制
const executionCancelSet = new Set<string>();

// 限流计数器
const executionRateLimit: Record<string, { count: number; lastReset: number }> = {};

// 默认限流配置
const RATE_LIMIT_MAX = 10; // 每分钟最多执行次数
const RATE_LIMIT_WINDOW = 60000; // 1分钟

export function cancelExecution(executionId: string) {
  executionCancelSet.add(executionId);
}

export function isExecutionCancelled(executionId: string): boolean {
  return executionCancelSet.has(executionId);
}

export function clearExecutionCancel(executionId: string) {
  executionCancelSet.delete(executionId);
}

// 限流检查
export function checkRateLimit(workflowId: string): boolean {
  const now = Date.now();
  if (!executionRateLimit[workflowId]) {
    executionRateLimit[workflowId] = { count: 0, lastReset: now };
  }
  
  const limit = executionRateLimit[workflowId];
  if (now - limit.lastReset > RATE_LIMIT_WINDOW) {
    limit.count = 0;
    limit.lastReset = now;
  }
  
  if (limit.count >= RATE_LIMIT_MAX) {
    return false;
  }
  
  limit.count++;
  return true;
}

// 超时包装函数
function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error(errorMessage));
    }, timeoutMs);
    
    promise
      .then((result) => {
        clearTimeout(timeoutId);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        reject(error);
      });
  });
}

// 指数退避重试函数
async function withRetry<T>(
  fn: () => Promise<T>,
  retryConfig: RetryConfig = {},
  onRetry?: (attempt: number, error: Error) => void
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelay = 1000,
    maxDelay = 30000,
    backoffMultiplier = 2,
    retryableErrors = ['timeout', 'network', '5xx']
  } = retryConfig;

  let lastError: Error | null = null;
  let currentDelay = initialDelay;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      
      // 检查是否可重试
      const isRetryable = attempt < maxRetries && (
        retryableErrors.length === 0 || 
        retryableErrors.some(err => lastError!.message.toLowerCase().includes(err.toLowerCase()))
      );
      
      if (!isRetryable) {
        break;
      }
      
      // 调用重试回调
      if (onRetry) {
        onRetry(attempt, lastError);
      }
      
      // 等待指数退避时间
      await new Promise(resolve => setTimeout(resolve, currentDelay));
      
      // 计算下一次延迟
      currentDelay = Math.min(currentDelay * backoffMultiplier, maxDelay);
    }
  }
  
  throw lastError;
}

export class WorkflowEngine {
  private executionId: string;
  private context: ExecutionContext;
  private visitedNodes: Set<string> = new Set();
  private checkpointInterval: NodeJS.Timeout | null = null;

  constructor(executionId: string, input: Record<string, unknown>) {
    this.executionId = executionId;
    this.context = {
      executionId,
      input,
      variables: { ...input },
      results: {},
      startedAt: new Date(),
    };
  }

  getContext(): ExecutionContext {
    return this.context;
  }

  // 保存检查点
  private async saveCheckpoint(currentNodeId?: string): Promise<void> {
    try {
      await prisma.checkpoint.create({
        data: {
          executionId: this.executionId,
          nodeId: currentNodeId,
          variables: JSON.stringify(this.context.variables),
          results: JSON.stringify(this.context.results),
          visitedNodes: JSON.stringify(Array.from(this.visitedNodes)),
        },
      });
    } catch (error) {
      console.error('Failed to save checkpoint:', error);
    }
  }

  // 恢复检查点
  async restoreCheckpoint(): Promise<WorkflowNode | null> {
    try {
      const checkpoint = await prisma.checkpoint.findFirst({
        where: { executionId: this.executionId },
        orderBy: { createdAt: 'desc' },
      });

      if (checkpoint) {
        this.context.variables = JSON.parse(checkpoint.variables);
        this.context.results = JSON.parse(checkpoint.results);
        this.visitedNodes = new Set(JSON.parse(checkpoint.visitedNodes));
        
        if (checkpoint.nodeId) {
          return { id: checkpoint.nodeId } as WorkflowNode;
        }
      }
    } catch (error) {
      console.error('Failed to restore checkpoint:', error);
    }
    return null;
  }

  // 启动检查点定时保存
  private startCheckpointInterval(): void {
    this.checkpointInterval = setInterval(() => {
      const lastNode = Object.keys(this.context.results).pop();
      this.saveCheckpoint(lastNode);
    }, 30000); // 每30秒保存一次检查点
  }

  // 停止检查点定时保存
  private stopCheckpointInterval(): void {
    if (this.checkpointInterval) {
      clearInterval(this.checkpointInterval);
      this.checkpointInterval = null;
    }
  }

  // 检查执行是否已取消
  private checkCancelled(): void {
    if (isExecutionCancelled(this.executionId)) {
      clearExecutionCancel(this.executionId);
      throw new Error('Execution cancelled by user');
    }
  }

  private async executeNode(node: WorkflowNode, fullDefinition?: WorkflowDefinition): Promise<NodeExecutionResult> {
    this.checkCancelled();
    
    const config = node.data.config || {};
    const timeoutConfig: TimeoutConfig = config.timeoutConfig || {};
    const retryConfig: RetryConfig = config.retryConfig || {};
    const timeoutMs = timeoutConfig.timeout ? timeoutConfig.timeout * 1000 : 300000; // 默认5分钟超时
    
    const result: NodeExecutionResult = {
      nodeId: node.id,
      status: 'running',
      startedAt: new Date(),
    };

    await prisma.nodeExecution.updateMany({
      where: { executionId: this.executionId, nodeId: node.id },
      data: {
        status: 'running',
        startedAt: result.startedAt,
        input: JSON.stringify(this.context.variables),
      },
    });

    let retryCount = 0;

    try {
      const nodeOutput = await withRetry(
        () => withTimeout(
          this.processNode(node, fullDefinition),
          timeoutMs,
          `Node ${node.id} execution timed out after ${timeoutConfig.timeout || 300} seconds`
        ),
        retryConfig,
        async (attempt, error) => {
          retryCount = attempt + 1;
          console.log(`Retrying node ${node.id}, attempt ${attempt + 1}, error: ${error.message}`);
          
          // 更新 nodeExecution 的重试计数
          await prisma.nodeExecution.updateMany({
            where: { executionId: this.executionId, nodeId: node.id },
            data: {
              retryCount,
              error: `Retry ${attempt + 1}: ${error.message}`,
            },
          });
        }
      );
      
      result.status = 'completed';
      result.output = nodeOutput;
      result.completedAt = new Date();
      result.duration = result.completedAt.getTime() - result.startedAt!.getTime();

      this.context.results[node.id] = result;
      this.context.variables[`node_${node.id}_output`] = nodeOutput;

      await prisma.nodeExecution.updateMany({
        where: { executionId: this.executionId, nodeId: node.id },
        data: {
          status: 'completed',
          output: JSON.stringify(nodeOutput),
          completedAt: result.completedAt,
          duration: result.duration,
          retryCount,
          error: null,
        },
      });

      return result;
    } catch (error) {
      result.status = 'failed';
      result.error = error instanceof Error ? error.message : String(error);
      result.completedAt = new Date();
      result.duration = result.completedAt.getTime() - result.startedAt!.getTime();

      await prisma.nodeExecution.updateMany({
        where: { executionId: this.executionId, nodeId: node.id },
        data: {
          status: 'failed',
          error: result.error,
          completedAt: result.completedAt,
          duration: result.duration,
          retryCount,
        },
      });

      throw error;
    }
  }

  private async processNode(node: WorkflowNode, fullDefinition?: WorkflowDefinition): Promise<unknown> {
    switch (node.type) {
      case 'start':
        return this.processStartNode(node);
      case 'end':
        return this.processEndNode(node);
      case 'llm':
        return this.processLLMNode(node);
      case 'condition':
        return this.processConditionNode(node);
      case 'parallel':
        return this.processParallelNode(node, fullDefinition);
      case 'loop':
        return this.processLoopNode(node, fullDefinition);
      case 'subWorkflow':
        return this.processSubWorkflowNode(node);
      case 'webhook':
        return this.processWebhookNode(node);
      case 'schedule':
        return this.processScheduleNode(node);
      case 'polling':
        return this.processPollingNode(node);
      case 'variable':
        return this.processVariableNode(node);
      case 'json':
        return this.processJsonNode(node);
      case 'string':
        return this.processStringNode(node);
      case 'array':
        return this.processArrayNode(node);
      case 'transform':
        return this.processTransformNode(node);
      case 'http':
        return this.processHttpNode(node);
      case 'code':
        return this.processCodeNode(node);
      case 'file':
        return this.processFileNode(node);
      default:
        return { message: `节点类型 ${node.type} 暂不支持` };
    }
  }

  private processVariableNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const { variableName, variableValue, operation = 'set' } = config;

    if (!variableName) {
      throw new Error('变量名不能为空');
    }

    let result: unknown;
    const currentValue = this.context.variables[variableName];

    switch (operation) {
      case 'set':
        result = this.interpolateValue(variableValue as string);
        this.context.variables[variableName] = result;
        break;
      case 'append':
        const appendValue = this.interpolateValue(variableValue as string);
        result = String(currentValue || '') + String(appendValue || '');
        this.context.variables[variableName] = result;
        break;
      case 'prepend':
        const prependValue = this.interpolateValue(variableValue as string);
        result = String(prependValue || '') + String(currentValue || '');
        this.context.variables[variableName] = result;
        break;
      case 'increment':
        result = Number(currentValue || 0) + 1;
        this.context.variables[variableName] = result;
        break;
      case 'decrement':
        result = Number(currentValue || 0) - 1;
        this.context.variables[variableName] = result;
        break;
      default:
        throw new Error(`不支持的变量操作: ${operation}`);
    }

    return {
      message: '变量操作完成',
      variableName,
      operation,
      newValue: result,
    };
  }

  private processJsonNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const { operation = 'parse', jsonPath, defaultValue } = config;

    const getValueByPath = (obj: unknown, path: string): unknown => {
      if (!path) return obj;
      const parts = path.split('.');
      let current: any = obj;
      for (const part of parts) {
        if (current === null || current === undefined) {
          return defaultValue !== undefined ? defaultValue : undefined;
        }
        current = current[part];
      }
      return current;
    };

    let result: unknown;
    const input = Object.values(this.context.variables).find(v => v !== undefined) || this.context.input;

    switch (operation) {
      case 'parse':
        if (typeof input === 'string') {
          result = JSON.parse(input);
        } else {
          result = input;
        }
        break;
      case 'stringify':
        result = JSON.stringify(input, null, 2);
        break;
      case 'get':
        result = getValueByPath(input, jsonPath as string);
        break;
      case 'set':
        throw new Error('JSON set 操作暂不支持');
      case 'delete':
        throw new Error('JSON delete 操作暂不支持');
      default:
        throw new Error(`不支持的 JSON 操作: ${operation}`);
    }

    return {
      message: 'JSON 操作完成',
      operation,
      result,
    };
  }

  private processStringNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const {
      operation = 'trim',
      separator = ',',
      searchValue,
      replaceValue,
      startIndex = 0,
      endIndex,
    } = config;

    const input = String(Object.values(this.context.variables).find(v => v !== undefined) || '');
    let result: unknown;

    switch (operation) {
      case 'concat':
        result = input + String(replaceValue || '');
        break;
      case 'substring':
        result = input.substring(startIndex as number, endIndex ? (endIndex as number) : undefined);
        break;
      case 'replace':
        result = input.replace(new RegExp(String(searchValue || ''), 'g'), String(replaceValue || ''));
        break;
      case 'split':
        result = input.split(separator as string);
        break;
      case 'trim':
        result = input.trim();
        break;
      case 'toUpper':
        result = input.toUpperCase();
        break;
      case 'toLower':
        result = input.toLowerCase();
        break;
      case 'length':
        result = input.length;
        break;
      default:
        throw new Error(`不支持的字符串操作: ${operation}`);
    }

    return {
      message: '字符串操作完成',
      operation,
      result,
    };
  }

  private processArrayNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const {
      operation = 'length',
      separator = ',',
      startIndex = 0,
      endIndex,
    } = config;

    let input = Object.values(this.context.variables).find(v => Array.isArray(v)) || this.context.input;
    if (!Array.isArray(input)) {
      if (typeof input === 'string') {
        try {
          input = JSON.parse(input);
        } catch {
          // 保持原样
        }
      }
      if (!Array.isArray(input)) {
        throw new Error('输入不是数组类型');
      }
    }

    let result: unknown;

    switch (operation) {
      case 'map':
        result = [...input];
        break;
      case 'filter':
        result = [...input];
        break;
      case 'reduce':
        result = input;
        break;
      case 'find':
        result = input[0];
        break;
      case 'sort':
        result = [...input].sort();
        break;
      case 'join':
        result = input.join(separator as string);
        break;
      case 'slice':
        result = input.slice(startIndex as number, endIndex ? (endIndex as number) : undefined);
        break;
      case 'length':
        result = input.length;
        break;
      default:
        throw new Error(`不支持的数组操作: ${operation}`);
    }

    return {
      message: '数组操作完成',
      operation,
      result,
    };
  }

  private processTransformNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const { fromType, toType, format, template } = config;

    const input = Object.values(this.context.variables).find(v => v !== undefined) || this.context.input;
    let result: unknown = input;

    if (fromType && toType) {
      switch (toType) {
        case 'string':
          result = String(input);
          break;
        case 'number':
          result = Number(input);
          break;
        case 'boolean':
          result = Boolean(input);
          break;
        case 'object':
          if (typeof input === 'string') {
            result = JSON.parse(input);
          } else {
            result = Object(input);
          }
          break;
        case 'array':
          if (typeof input === 'string') {
            try {
              result = JSON.parse(input);
            } catch {
              result = [input];
            }
          } else if (Array.isArray(input)) {
            result = input;
          } else {
            result = [input];
          }
          break;
        default:
          break;
      }
    }

    if (template) {
      let interpolated = template as string;
      for (const [key, value] of Object.entries(this.context.variables)) {
        interpolated = interpolated.replace(new RegExp(`{{${key}}}`, 'g'), String(value));
      }
      result = interpolated;
    }

    return {
      message: '数据转换完成',
      fromType,
      toType,
      result,
    };
  }

  private interpolateValue(value: string): unknown {
    if (typeof value !== 'string') return value;

    let result = value;
    for (const [key, val] of Object.entries(this.context.variables)) {
      const pattern = new RegExp(`{{${key}}}`, 'g');
      result = result.replace(pattern, String(val));
    }

    if (result === 'true') return true;
    if (result === 'false') return false;
    if (result === 'null') return null;
    if (!isNaN(Number(result))) return Number(result);
    try {
      return JSON.parse(result);
    } catch {
      return result;
    }
  }

  private processWebhookNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    return {
      message: 'Webhook 触发器节点',
      triggerType: 'webhook',
      path: config.path || '',
      method: config.method || 'POST',
      input: this.context.input,
    };
  }

  private processScheduleNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    return {
      message: '定时触发器节点',
      triggerType: 'schedule',
      cronExpression: config.cronExpression || '',
      timezone: config.timezone || 'UTC',
      triggerTime: new Date().toISOString(),
    };
  }

  private async processPollingNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    return {
      message: 'HTTP 轮询触发器节点',
      triggerType: 'polling',
      url: config.url || '',
      method: config.method || 'GET',
      interval: config.interval || 60,
      lastChecked: new Date().toISOString(),
    };
  }

  private processStartNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const parameters = config.parameters || [];

    const result: Record<string, unknown> = {
      message: '工作流已开始',
    };

    for (const param of parameters) {
      if (param.required && this.context.variables[param.name] === undefined) {
        throw new Error(`缺少必需参数: ${param.name}`);
      }
      result[param.name] = this.context.variables[param.name] ?? param.defaultValue;
    }

    return result;
  }

  private async processSubWorkflowNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config: SubWorkflowConfig = node.data.config || {};
    
    if (!config.workflowId) {
      throw new Error('子工作流节点缺少工作流 ID 配置');
    }

    const startTime = Date.now();
    
    try {
      const subWorkflow = await prisma.workflow.findUnique({
        where: { id: config.workflowId },
      });

      if (!subWorkflow) {
        throw new Error(`未找到子工作流: ${config.workflowId}`);
      }

      if (!subWorkflow.isSubWorkflow || subWorkflow.status !== 'published') {
        throw new Error(`子工作流 "${subWorkflow.name}" 未发布或不存在`);
      }

      let inputData: Record<string, unknown> = {};
      if (config.inputMapping) {
        for (const [targetKey, sourceKey] of Object.entries(config.inputMapping)) {
          inputData[targetKey] = this.context.variables[sourceKey] ?? this.context.input[sourceKey];
        }
      } else {
        inputData = { ...this.context.input };
      }

      const definition = JSON.parse(subWorkflow.definition) as WorkflowDefinition;
      const inputParams = JSON.parse(subWorkflow.inputParams || '[]') as Array<{ name: string }>;
      
      const filteredInput: Record<string, unknown> = {};
      for (const param of inputParams) {
        if (inputData[param.name] !== undefined) {
          filteredInput[param.name] = inputData[param.name];
        }
      }

      const subExecution = await prisma.execution.create({
        data: {
          workflowId: subWorkflow.id,
          status: 'pending',
          input: JSON.stringify(filteredInput),
        },
      });

      const subEngine = new WorkflowEngine(subExecution.id, filteredInput);
      const subContext = await subEngine.execute(definition);

      await prisma.execution.update({
        where: { id: subExecution.id },
        data: {
          status: 'completed',
          output: JSON.stringify(subContext.results),
          completedAt: new Date(),
        },
      });

      let outputData = subContext.results;
      if (config.outputMapping) {
        const mappedOutput: Record<string, unknown> = {};
        for (const [targetKey, sourceKey] of Object.entries(config.outputMapping)) {
          mappedOutput[targetKey] = (outputData as Record<string, unknown>)?.[sourceKey] ?? 
                                     this.context.variables[sourceKey];
        }
        outputData = mappedOutput;
      }

      const duration = Date.now() - startTime;

      return {
        message: `子工作流 "${subWorkflow.name}" 执行成功`,
        subWorkflowId: subWorkflow.id,
        subWorkflowName: subWorkflow.name,
        subWorkflowVersion: subWorkflow.version,
        input: filteredInput,
        output: outputData,
        duration,
        status: 'success',
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      return {
        message: `子工作流执行失败`,
        subWorkflowId: config.workflowId,
        subWorkflowName: config.workflowName,
        error: errorMessage,
        duration,
        status: 'failed',
      };
    }
  }

  private processEndNode(node: WorkflowNode): Record<string, unknown> {
    const lastOutput = Object.values(this.context.results).pop()?.output;
    return {
      message: '工作流已结束',
      finalOutput: lastOutput,
    };
  }

  private async processLLMNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config: NodeConfig = node.data.config || {};

    if (!config.providerId && (!config.baseUrl || !config.apiKey)) {
      throw new Error('LLM 节点缺少 AI 提供商配置（请选择提供商或直接输入 Base URL 和 API Key）');
    }

    if (!config.model) {
      throw new Error('LLM 节点缺少模型配置');
    }

    let prompt = config.prompt || '';
    prompt = interpolatePrompt(prompt, this.context.variables);

    const response = await callLLM({
      providerId: config.providerId,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      prompt,
      temperature: config.temperature,
      topP: config.topP,
      maxTokens: config.maxTokens,
    });

    const promptTokens = response.usage?.promptTokens || 0;
    const completionTokens = response.usage?.completionTokens || 0;
    const totalTokens = response.usage?.totalTokens || 0;
    const cost = calculateCost(config.model, promptTokens, completionTokens);

    // 更新节点执行记录，保存 token 和成本信息
    await prisma.nodeExecution.updateMany({
      where: { executionId: this.executionId, nodeId: node.id },
      data: {
        promptTokens,
        completionTokens,
        totalTokens,
        cost,
        model: config.model,
      },
    });

    return {
      response: response.content,
      usage: response.usage,
      model: config.model,
      promptTokens,
      completionTokens,
      totalTokens,
      cost,
    };
  }

  private processConditionNode(node: WorkflowNode): Record<string, unknown> {
    const config = node.data.config || {};
    const branches = config.branches || [];
    
    const result: Record<string, unknown> = {
      message: '条件分支节点执行',
      evaluatedBranches: [],
      selectedBranch: null,
    };

    for (const branch of branches) {
      const matched = WorkflowInterpreter.evaluateCondition(branch, this.context.variables);
      (result.evaluatedBranches as Array<{ id: string; label: string; matched: boolean }>).push({
        id: branch.id,
        label: branch.label,
        matched,
      });
      
      if (matched && result.selectedBranch === null) {
        result.selectedBranch = branch.id;
      }
    }

    if (result.selectedBranch === null && config.defaultBranch) {
      result.selectedBranch = config.defaultBranch;
    }

    return result;
  }

  private async processParallelNode(
    node: WorkflowNode,
    fullDefinition?: WorkflowDefinition
  ): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    const branches: ParallelBranch[] = config.branches || [];
    const timeout = config.timeout ? Number(config.timeout) * 1000 : 30000;
    const continueOnError = config.continueOnError === true;

    const result: Record<string, unknown> = {
      message: '并行执行节点',
      branchResults: {},
      completedCount: 0,
      totalCount: branches.length,
      allCompleted: false,
      errors: [] as string[],
    };

    if (branches.length === 0) {
      return { ...result, message: '并行执行节点 - 无分支', allCompleted: true };
    }

    const interpreter = new WorkflowInterpreter(fullDefinition || {
      nodes: [],
      edges: [],
    });

    const branchPromises = branches.map(async (branch) => {
      const branchNodeId = `${node.id}_${branch.id}`;
      const startTime = Date.now();
      let branchResult: NodeExecutionResult;

      try {
        const nextNode = interpreter.getNextNodeForBranch(node.id, branch.id);
        
        if (!nextNode) {
          return {
            branchId: branch.id,
            branchLabel: branch.label,
            status: 'completed',
            output: { message: '分支无后续节点' },
            duration: Date.now() - startTime,
          };
        }

        const visitedNodes = new Set<string>();
        let currentNode: WorkflowNode | null = nextNode;
        let lastOutput: unknown;

        while (currentNode) {
          if (visitedNodes.has(currentNode.id)) {
            throw new Error(`检测到循环引用，节点 "${currentNode.id}" 已被访问`);
          }
          visitedNodes.add(currentNode.id);

          const nodeResult = await this.executeNode(currentNode, fullDefinition);
          lastOutput = nodeResult.output;

          if (currentNode.type === 'end') {
            break;
          }

          if (currentNode.type === 'condition') {
            const selectedBranchId = nodeResult.output as { selectedBranch?: string } | undefined;
            if (selectedBranchId?.selectedBranch) {
              currentNode = interpreter.getNextNodeForBranch(currentNode.id, selectedBranchId.selectedBranch);
            } else {
              currentNode = null;
            }
          } else if (currentNode.type === 'parallel') {
            const parallelResult = await this.processParallelNode(currentNode);
            lastOutput = parallelResult;
            const nextNodes = interpreter.getNextNodes(currentNode.id);
            currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          } else {
            const nextNodes = interpreter.getNextNodes(currentNode.id);
            currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          }
        }

        return {
          branchId: branch.id,
          branchLabel: branch.label,
          status: 'completed',
          output: lastOutput,
          duration: Date.now() - startTime,
        };
      } catch (error) {
        if (continueOnError) {
          return {
            branchId: branch.id,
            branchLabel: branch.label,
            status: 'failed',
            error: error instanceof Error ? error.message : String(error),
            duration: Date.now() - startTime,
          };
        }
        throw error;
      }
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`并行执行超时 (${timeout / 1000}s)`)), timeout);
    });

    try {
      const results = await Promise.race([
        Promise.all(branchPromises),
        timeoutPromise,
      ]) as Array<{
        branchId: string;
        branchLabel: string;
        status: string;
        output?: unknown;
        error?: string;
        duration: number;
      }>;

      let completedCount = 0;
      const branchResults: Record<string, unknown> = {};
      const errors: string[] = [];

      for (const r of results) {
        branchResults[r.branchId] = {
          label: r.branchLabel,
          status: r.status,
          output: r.output,
          error: r.error,
          duration: r.duration,
        };
        if (r.status === 'completed') {
          completedCount++;
        }
        if (r.error) {
          errors.push(`${r.branchLabel}: ${r.error}`);
        }
      }

      return {
        ...result,
        branchResults,
        completedCount,
        allCompleted: completedCount === branches.length,
        errors,
      };
    } catch (error) {
      if (continueOnError) {
        return {
          ...result,
          errors: [error instanceof Error ? error.message : String(error)],
          allCompleted: false,
        };
      }
      throw error;
    }
  }

  private async processLoopNode(
    node: WorkflowNode,
    fullDefinition?: WorkflowDefinition
  ): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    const loopConfig: LoopConfig = config.loopConfig || {
      loopType: 'count',
      iterationCount: 5,
      maxIterations: 100,
    };
    const continueOnError = loopConfig.continueOnError === true;
    const maxIterations = loopConfig.maxIterations || 100;

    const result: Record<string, unknown> = {
      message: '循环执行节点',
      loopType: loopConfig.loopType,
      iterationResults: [],
      completedIterations: 0,
      totalIterations: 0,
      errors: [] as string[],
      stoppedEarly: false,
    };

    const interpreter = new WorkflowInterpreter(fullDefinition || {
      nodes: [],
      edges: [],
    });

    const loopBodyNode = interpreter.getNextNodeForBranch(node.id, 'loop-body');
    
    if (!loopBodyNode) {
      return { ...result, message: '循环执行节点 - 无循环体', completedIterations: 0 };
    }

    let iterations: Array<{ index: number; item?: unknown }> = [];
    
    switch (loopConfig.loopType) {
      case 'count':
        const count = loopConfig.iterationCount || 5;
        iterations = Array.from({ length: Math.min(count, maxIterations) }, (_, i) => ({ index: i }));
        break;
      
      case 'for_each':
        const arrayVar = loopConfig.arrayVariable;
        if (!arrayVar) {
          throw new Error('for_each 循环缺少数组变量配置');
        }
        let arrayData = this.context.variables[arrayVar];
        if (typeof arrayData === 'string') {
          try {
            arrayData = JSON.parse(arrayData);
          } catch {
            // 保持原样
          }
        }
        if (!Array.isArray(arrayData)) {
          throw new Error(`变量 "${arrayVar}" 不是数组类型`);
        }
        const limitedArray = arrayData.slice(0, maxIterations);
        iterations = limitedArray.map((item, i) => ({ index: i, item }));
        break;
      
      case 'while':
        // 对于 while 循环，我们最多执行 maxIterations 次
        iterations = Array.from({ length: maxIterations }, (_, i) => ({ index: i }));
        break;
    }

    result.totalIterations = iterations.length;
    const iterationResults: Array<{ index: number; item?: unknown; output?: unknown; error?: string; duration: number }> = [];

    for (const iteration of iterations) {
      const iterationStartTime = Date.now();
      
      try {
        // 保存原始变量，以便在每次迭代后恢复
        const originalVariables = { ...this.context.variables };
        
        // 设置循环变量
        if (loopConfig.currentIndexVariable) {
          this.context.variables[loopConfig.currentIndexVariable] = iteration.index;
        }
        if (loopConfig.currentItemVariable && iteration.item !== undefined) {
          this.context.variables[loopConfig.currentItemVariable] = iteration.item;
        }

        // 对于 while 循环，检查条件（这里简化处理，实际可以更复杂）
        if (loopConfig.loopType === 'while') {
          // 这里可以添加更复杂的条件判断逻辑
        }

        // 执行循环体
        const visitedNodes = new Set<string>();
        let currentNode: WorkflowNode | null = loopBodyNode;
        let lastOutput: unknown;
        let iterationError: string | null = null;

        while (currentNode) {
          if (visitedNodes.has(currentNode.id)) {
            throw new Error(`检测到循环引用，节点 "${currentNode.id}" 已被访问`);
          }
          visitedNodes.add(currentNode.id);

          const nodeResult = await this.executeNode(currentNode, fullDefinition);
          lastOutput = nodeResult.output;

          if (currentNode.type === 'end') {
            break;
          }

          if (currentNode.type === 'condition') {
            const selectedBranchId = nodeResult.output as { selectedBranch?: string } | undefined;
            if (selectedBranchId?.selectedBranch) {
              currentNode = interpreter.getNextNodeForBranch(currentNode.id, selectedBranchId.selectedBranch);
            } else {
              currentNode = null;
            }
          } else if (currentNode.type === 'parallel') {
            const parallelResult = await this.processParallelNode(currentNode);
            lastOutput = parallelResult;
            const nextNodes = interpreter.getNextNodes(currentNode.id);
            currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          } else if (currentNode.type === 'loop') {
            const loopResult = await this.processLoopNode(currentNode, fullDefinition);
            lastOutput = loopResult;
            const nextNodes = interpreter.getNextNodes(currentNode.id);
            currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          } else {
            const nextNodes = interpreter.getNextNodes(currentNode.id);
            currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          }
        }

        iterationResults.push({
          index: iteration.index,
          item: iteration.item,
          output: lastOutput,
          duration: Date.now() - iterationStartTime,
        });

        // 恢复原始变量，除了我们想要保留的
        this.context.variables = originalVariables;
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        
        if (continueOnError) {
          iterationResults.push({
            index: iteration.index,
            item: iteration.item,
            error: errorMsg,
            duration: Date.now() - iterationStartTime,
          });
          (result.errors as string[]).push(`迭代 ${iteration.index}: ${errorMsg}`);
        } else {
          // 如果没有启用容错模式，抛出错误
          throw error;
        }
      }
    }

    result.iterationResults = iterationResults;
    result.completedIterations = iterationResults.filter(r => !r.error).length;
    
    return result;
  }

  private async processHttpNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    const { 
      url, 
      method = 'GET', 
      headers = '{}', 
      body,
      timeout = 30000 
    } = config;

    if (!url) {
      throw new Error('HTTP 节点缺少 URL 配置');
    }

    const interpolatedUrl = typeof url === 'string' ? this.interpolateValue(url) as string : String(url);
    
    let parsedHeaders: Record<string, string> = {};
    try {
      parsedHeaders = typeof headers === 'string' ? JSON.parse(headers) : headers;
    } catch {
      // 使用默认空对象
    }

    const interpolatedHeaders: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsedHeaders)) {
      interpolatedHeaders[key] = String(this.interpolateValue(String(val)));
    }

    let interpolatedBody: unknown = body;
    if (body && typeof body === 'string') {
      interpolatedBody = this.interpolateValue(body);
    }

    const startTime = Date.now();
    
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), Number(timeout));

      const fetchOptions: RequestInit = {
        method: String(method).toUpperCase(),
        headers: {
          'Content-Type': 'application/json',
          ...interpolatedHeaders,
        },
        signal: controller.signal,
      };

      if (interpolatedBody && ['POST', 'PUT', 'PATCH'].includes(fetchOptions.method || '')) {
        fetchOptions.body = typeof interpolatedBody === 'string' 
          ? interpolatedBody 
          : JSON.stringify(interpolatedBody);
      }

      const response = await fetch(interpolatedUrl, fetchOptions);
      clearTimeout(timeoutId);

      let responseData: unknown;
      const contentType = response.headers.get('content-type') || '';
      
      if (contentType.includes('application/json')) {
        responseData = await response.json();
      } else {
        responseData = await response.text();
      }

      const duration = Date.now() - startTime;

      return {
        message: 'HTTP 请求完成',
        url: interpolatedUrl,
        method: fetchOptions.method,
        status: response.status,
        statusText: response.statusText,
        data: responseData,
        duration,
        success: response.ok,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      throw new Error(`HTTP 请求失败: ${errorMessage}`);
    }
  }

  private async processCodeNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    const { code, language = 'javascript', timeout = 5000 } = config;

    if (!code || typeof code !== 'string') {
      throw new Error('代码执行节点缺少代码配置');
    }

    const interpolatedCode = String(this.interpolateValue(code));
    const startTime = Date.now();

    try {
      const variables = { ...this.context.variables };
      
      const asyncFn = new Function(
        'variables',
        `
          return (async () => {
            ${interpolatedCode}
          })();
        `
      );

      const result = await withTimeout(
        asyncFn(variables),
        Number(timeout),
        '代码执行超时'
      );

      const duration = Date.now() - startTime;

      return {
        message: '代码执行完成',
        result,
        duration,
        language,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      throw new Error(`代码执行失败: ${errorMessage}`);
    }
  }

  private async processFileNode(node: WorkflowNode): Promise<Record<string, unknown>> {
    const config = node.data.config || {};
    const { 
      operation = 'read', 
      filePath, 
      content, 
      encoding = 'utf-8' 
    } = config;

    if (!filePath || typeof filePath !== 'string') {
      throw new Error('文件节点缺少文件路径配置');
    }

    const interpolatedPath = String(this.interpolateValue(filePath));
    const startTime = Date.now();

    try {
      const fs = await import('fs/promises');
      let result: unknown;

      switch (operation) {
        case 'read':
          result = await fs.readFile(interpolatedPath, encoding as BufferEncoding);
          break;
        case 'write':
        case 'append':
          const interpolatedContent = content !== undefined 
            ? String(this.interpolateValue(String(content)))
            : '';
          
          if (operation === 'write') {
            await fs.writeFile(interpolatedPath, interpolatedContent, encoding as BufferEncoding);
          } else {
            await fs.appendFile(interpolatedPath, interpolatedContent, encoding as BufferEncoding);
          }
          result = interpolatedContent;
          break;
        case 'delete':
          await fs.unlink(interpolatedPath);
          result = interpolatedPath;
          break;
        default:
          throw new Error(`不支持的文件操作: ${operation}`);
      }

      const duration = Date.now() - startTime;

      return {
        message: `文件${operation}操作完成`,
        operation,
        filePath: interpolatedPath,
        result,
        duration,
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      throw new Error(`文件操作失败: ${errorMessage}`);
    }
  }

  async execute(definition: WorkflowDefinition, resumeFromCheckpoint = false): Promise<ExecutionContext> {
    const interpreter = new WorkflowInterpreter(definition);
    const validation = interpreter.validate();

    if (!validation.valid) {
      throw new Error(`工作流验证失败: ${validation.errors.join(', ')}`);
    }

    let currentNode: WorkflowNode | null;
    
    // 如果是从检查点恢复
    if (resumeFromCheckpoint) {
      const checkpointNode = await this.restoreCheckpoint();
      if (checkpointNode) {
        currentNode = interpreter.getNode(checkpointNode.id);
        if (!currentNode) {
          throw new Error('Failed to resume: checkpoint node not found');
        }
      } else {
        currentNode = interpreter.getStartNode();
      }
    } else {
      currentNode = interpreter.getStartNode();
    }
    
    if (!currentNode) {
      throw new Error('未找到开始节点');
    }

    // 启动检查点定时保存
    this.startCheckpointInterval();

    try {
      while (currentNode) {
        this.checkCancelled();
        
        // 检查节点是否已访问（避免重复执行）
        if (this.visitedNodes.has(currentNode.id)) {
          const nextNodes = interpreter.getNextNodes(currentNode.id);
          currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
          continue;
        }
        
        this.visitedNodes.add(currentNode.id);

      if (currentNode.type === 'end') {
        const endResult = await this.executeNode(currentNode);
        this.context.results[currentNode.id] = endResult;
        break;
      }

      try {
        const nodeResult = await this.executeNode(currentNode, definition);
        
        // 保存检查点
        await this.saveCheckpoint(currentNode.id);
        
        if (currentNode.type === 'condition') {
          const selectedBranchId = nodeResult.output as { selectedBranch?: string } | undefined;
          if (selectedBranchId?.selectedBranch) {
            const nextNode = interpreter.getNextNodeForBranch(currentNode.id, selectedBranchId.selectedBranch);
            currentNode = nextNode;
          } else {
            currentNode = null;
          }
        } else if (currentNode.type === 'parallel') {
          const nextNodes = interpreter.getNextNodes(currentNode.id);
          currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
        } else if (currentNode.type === 'loop') {
          const nextNodes = interpreter.getNextNodes(currentNode.id);
          currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
        } else {
          const nextNodes = interpreter.getNextNodes(currentNode.id);
          currentNode = nextNodes.length > 0 ? nextNodes[0] : null;
        }
      } catch (error) {
        const errorResult: NodeExecutionResult = {
          nodeId: currentNode.id,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
          completedAt: new Date(),
        };
        this.context.results[currentNode.id] = errorResult;
        throw error;
      }
    }
    } finally {
      // 停止检查点定时保存
      this.stopCheckpointInterval();
      // 保存最终检查点
      await this.saveCheckpoint();
    }

    return this.context;
  }
}

export async function executeWorkflow(
  executionId: string,
  workflowDefinition: WorkflowDefinition,
  input: Record<string, unknown>
): Promise<ExecutionContext> {
  const engine = new WorkflowEngine(executionId, input);
  return await engine.execute(workflowDefinition);
}

export function buildNodeExecutionRecords(
  executionId: string,
  nodes: WorkflowNode[]
): Array<{
  executionId: string;
  nodeId: string;
  status: string;
  input?: string;
}> {
  return nodes.map(node => ({
    executionId,
    nodeId: node.id,
    status: 'pending',
    input: JSON.stringify({}),
  }));
}
