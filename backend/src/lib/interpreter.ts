import { WorkflowDefinition, WorkflowNode, WorkflowEdge, ConditionBranch, ConditionOperator } from './types';

export class WorkflowInterpreter {
  private definition: WorkflowDefinition;
  private adjacencyList: Map<string, string[]>;
  private nodeMap: Map<string, WorkflowNode>;
  private edgeMap: Map<string, WorkflowEdge>;

  constructor(definition: WorkflowDefinition) {
    this.definition = definition;
    this.adjacencyList = new Map();
    this.nodeMap = new Map();
    this.edgeMap = new Map();
    this.buildGraph();
  }

  private buildGraph(): void {
    for (const node of this.definition.nodes) {
      this.nodeMap.set(node.id, node);
      this.adjacencyList.set(node.id, []);
    }

    for (const edge of this.definition.edges) {
      this.edgeMap.set(edge.id, edge);
      const neighbors = this.adjacencyList.get(edge.source);
      if (neighbors) {
        neighbors.push(edge.target);
      }
    }
  }

  validate(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!this.definition.nodes || this.definition.nodes.length === 0) {
      errors.push('工作流必须包含至少一个节点');
    }

    const startNodes = this.definition.nodes.filter(n => n.type === 'start');
    if (startNodes.length === 0) {
      errors.push('工作流必须包含一个开始节点');
    }
    if (startNodes.length > 1) {
      errors.push('工作流只能包含一个开始节点');
    }

    const endNodes = this.definition.nodes.filter(n => n.type === 'end');
    if (endNodes.length === 0) {
      errors.push('工作流必须包含至少一个结束节点');
    }

    for (const node of this.definition.nodes) {
      if (node.type === 'llm') {
        const config = node.data.config || {};
        if (!config.providerId && (!config.baseUrl || !config.apiKey)) {
          errors.push(`LLM 节点 "${node.id}" 缺少 AI 提供商配置（请选择提供商或直接输入 Base URL 和 API Key）`);
        }
        if (!config.model) {
          errors.push(`LLM 节点 "${node.id}" 缺少模型配置`);
        }
      }
    }

    const orphanNodes = this.findOrphanNodes();
    if (orphanNodes.length > 0) {
      errors.push(`孤立节点（未连接到任何边）: ${orphanNodes.join(', ')}`);
    }

    return { valid: errors.length === 0, errors };
  }

  private findOrphanNodes(): string[] {
    const connectedNodes = new Set<string>();
    
    for (const edge of this.definition.edges) {
      connectedNodes.add(edge.source);
      connectedNodes.add(edge.target);
    }

    const orphanNodes: string[] = [];
    for (const node of this.definition.nodes) {
      if (!connectedNodes.has(node.id)) {
        orphanNodes.push(node.id);
      }
    }
    return orphanNodes;
  }

  getStartNode(): WorkflowNode | null {
    const startNodes = this.definition.nodes.filter(n => n.type === 'start');
    return startNodes.length > 0 ? startNodes[0] : null;
  }

  getEndNodes(): WorkflowNode[] {
    return this.definition.nodes.filter(n => n.type === 'end');
  }

  getNode(nodeId: string): WorkflowNode | undefined {
    return this.nodeMap.get(nodeId);
  }

  getNextNodes(nodeId: string): WorkflowNode[] {
    const nextIds = this.adjacencyList.get(nodeId) || [];
    return nextIds
      .map(id => this.nodeMap.get(id))
      .filter((n): n is WorkflowNode => n !== undefined);
  }

  getNextNodeForBranch(nodeId: string, branchId: string): WorkflowNode | null {
    const edge = this.definition.edges.find(
      e => e.source === nodeId && e.sourceHandle === branchId
    );
    if (edge) {
      return this.nodeMap.get(edge.target) || null;
    }
    return null;
  }

  getBranchEdges(nodeId: string): Array<{ edge: WorkflowEdge; targetNode: WorkflowNode | undefined }> {
    return this.definition.edges
      .filter(e => e.source === nodeId)
      .map(edge => ({
        edge,
        targetNode: this.nodeMap.get(edge.target),
      }));
  }

  getTopologicalOrder(): WorkflowNode[] {
    const visited = new Set<string>();
    const result: WorkflowNode[] = [];
    const startNode = this.getStartNode();

    if (!startNode) {
      return this.definition.nodes;
    }

    const visit = (nodeId: string) => {
      if (visited.has(nodeId)) return;
      visited.add(nodeId);

      const node = this.nodeMap.get(nodeId);
      if (node) {
        result.push(node);
      }

      const neighbors = this.adjacencyList.get(nodeId) || [];
      for (const neighborId of neighbors) {
        visit(neighborId);
      }
    };

    visit(startNode.id);

    for (const node of this.definition.nodes) {
      visit(node.id);
    }

    return result;
  }

  getAllNodes(): WorkflowNode[] {
    return this.definition.nodes;
  }

  getEdges(): WorkflowEdge[] {
    return this.definition.edges;
  }

  static parseDefinition(definitionJson: string): WorkflowDefinition {
    const parsed = JSON.parse(definitionJson);
    
    return {
      nodes: parsed.nodes || [],
      edges: parsed.edges || [],
    };
  }

  static evaluateCondition(
    branch: ConditionBranch,
    variables: Record<string, unknown>
  ): boolean {
    const { variable, operator, value } = branch;
    
    if (!variable) {
      return false;
    }
    
    const actualValue = variables[variable];
    const compareValue = value;
    
    switch (operator) {
      case 'equals':
        return String(actualValue) === compareValue;
      case 'not_equals':
        return String(actualValue) !== compareValue;
      case 'contains':
        return String(actualValue).includes(compareValue || '');
      case 'not_contains':
        return !String(actualValue).includes(compareValue || '');
      case 'starts_with':
        return String(actualValue).startsWith(compareValue || '');
      case 'ends_with':
        return String(actualValue).endsWith(compareValue || '');
      case 'greater_than':
        return Number(actualValue) > Number(compareValue);
      case 'less_than':
        return Number(actualValue) < Number(compareValue);
      case 'greater_than_or_equals':
        return Number(actualValue) >= Number(compareValue);
      case 'less_than_or_equals':
        return Number(actualValue) <= Number(compareValue);
      case 'is_empty':
        return actualValue === undefined || actualValue === null || actualValue === '';
      case 'is_not_empty':
        return actualValue !== undefined && actualValue !== null && actualValue !== '';
      case 'regex_match':
        try {
          const regex = new RegExp(compareValue || '');
          return regex.test(String(actualValue));
        } catch {
          return false;
        }
      default:
        return Boolean(actualValue);
    }
  }
}
