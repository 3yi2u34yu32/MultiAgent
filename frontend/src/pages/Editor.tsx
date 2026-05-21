import { useState, useCallback, useRef, useEffect } from 'react';
import {
  ReactFlow,
  useNodesState,
  useEdgesState,
  addEdge,
  Controls,
  Background,
  MiniMap,
  Panel,
  Connection,
  MarkerType,
  Node,
  Edge,
  useReactFlow,
  ReactFlowProvider,
  NodeChange,
  EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import NodeLibrary from '../components/NodeLibrary';
import { StartNode, EndNode, LLMNode, ConditionNode, ParallelNode, LoopNode, SubWorkflowNode, WebhookNode, ScheduleNode, PollingNode, VariableNode, JsonNode, StringNode, ArrayNode, TransformNode, HttpNode, CodeNode, FileNode } from '../components/nodes';
import { NodeLibraryItem } from '../types';
import { fetchProviders, AIProvider, executeDirect, fetchExecution, Execution, NodeExecution, fetchSubWorkflows, SubWorkflow, cancelExecution, resumeExecution } from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';

interface HistoryState {
  nodes: Node[];
  edges: Edge[];
}

interface ReactFlowInstanceType {
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
}

const nodeTypes = {
  start: StartNode,
  end: EndNode,
  llm: LLMNode,
  condition: ConditionNode,
  parallel: ParallelNode,
  loop: LoopNode,
  subWorkflow: SubWorkflowNode,
  webhook: WebhookNode,
  schedule: ScheduleNode,
  polling: PollingNode,
  variable: VariableNode,
  json: JsonNode,
  string: StringNode,
  array: ArrayNode,
  transform: TransformNode,
  http: HttpNode,
  code: CodeNode,
  file: FileNode,
};

const DRAFT_KEY = 'workflow_draft';
const MAX_HISTORY = 50;

function loadDraft(): { nodes: Node[]; edges: Edge[] } | null {
  try {
    const draft = localStorage.getItem(DRAFT_KEY);
    if (draft) {
      return JSON.parse(draft);
    }
  } catch (e) {
    console.error('Failed to load draft', e);
  }
  return null;
}

function saveDraft(nodes: Node[], edges: Edge[]) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ nodes, edges }));
  } catch (e) {
    console.error('Failed to save draft', e);
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch (e) {
    console.error('Failed to clear draft', e);
  }
}

const loadInitialState = (): { nodes: Node[]; edges: Edge[] } => {
  const draft = loadDraft();
  if (draft) {
    return draft;
  }
  return {
    nodes: [
      {
        id: 'start-1',
        type: 'start',
        position: { x: 100, y: 200 },
        data: {
          label: '开始',
          color: '#51cf66',
          icon: '▶️',
          status: 'default',
          config: {
            parameters: [
              { name: 'user_input', type: 'string', required: true, description: '用户输入' },
            ],
          },
        },
      },
      {
        id: 'end-1',
        type: 'end',
        position: { x: 600, y: 200 },
        data: {
          label: '结束',
          color: '#ff6b6b',
          icon: '⏹️',
          status: 'default',
          config: {},
        },
      },
    ],
    edges: [],
  };
};

function EditorContent() {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, setCenter, zoomIn, zoomOut, fitView, getNodes, getEdges } = useReactFlow();
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstanceType | null>(null);
  
  const initialState = loadInitialState();
  const [nodes, setNodes, onNodesChange] = useNodesState(initialState.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialState.edges);
  const { darkMode, toggleDarkMode } = useTheme();
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);
  const [selectedNodes, setSelectedNodes] = useState<Node[]>([]);

  const [showInputDialog, setShowInputDialog] = useState(false);
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [currentExecutionId, setCurrentExecutionId] = useState<string | null>(null);
  const [execution, setExecution] = useState<Execution | null>(null);
  const [showResultsPanel, setShowResultsPanel] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<HistoryState[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryState[]>([]);
  const [copiedNodes, setCopiedNodes] = useState<Node[]>([]);
  const [showSaveToast, setShowSaveToast] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [excludeSensitive, setExcludeSensitive] = useState(true);
  const [subWorkflows, setSubWorkflows] = useState<SubWorkflow[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const pushHistory = useCallback(() => {
    const currentState: HistoryState = { nodes: getNodes(), edges: getEdges() };
    setUndoStack((prev) => {
      const newStack = [...prev, currentState];
      if (newStack.length > MAX_HISTORY) {
        return newStack.slice(-MAX_HISTORY);
      }
      return newStack;
    });
    setRedoStack([]);
  }, [getNodes, getEdges]);

  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    
    const currentState: HistoryState = { nodes: getNodes(), edges: getEdges() };
    const previousState = undoStack[undoStack.length - 1];
    
    setRedoStack((prev) => [...prev, currentState]);
    setUndoStack((prev) => prev.slice(0, -1));
    
    setNodes(previousState.nodes);
    setEdges(previousState.edges);
  }, [undoStack, getNodes, getEdges, setNodes, setEdges]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    
    const currentState: HistoryState = { nodes: getNodes(), edges: getEdges() };
    const nextState = redoStack[redoStack.length - 1];
    
    setUndoStack((prev) => [...prev, currentState]);
    setRedoStack((prev) => prev.slice(0, -1));
    
    setNodes(nextState.nodes);
    setEdges(nextState.edges);
  }, [redoStack, getNodes, getEdges, setNodes, setEdges]);

  const copySelectedNodes = useCallback(() => {
    if (selectedNodes.length === 0) return;
    
    const nodesToCopy = selectedNodes.map((node) => ({
      ...node,
      selected: false,
    }));
    setCopiedNodes(nodesToCopy);
  }, [selectedNodes]);

  const pasteNodes = useCallback(() => {
    if (copiedNodes.length === 0 || !reactFlowInstance) return;
    
    pushHistory();
    
    const bounds = copiedNodes.reduce(
      (acc, node) => ({
        minX: Math.min(acc.minX, node.position.x),
        minY: Math.min(acc.minY, node.position.y),
        maxX: Math.max(acc.maxX, node.position.x + 150),
        maxY: Math.max(acc.maxY, node.position.y + 80),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    );
    
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const viewportCenter = reactFlowInstance.screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });
    
    const offsetX = viewportCenter.x - centerX + 50;
    const offsetY = viewportCenter.y - centerY + 50;
    
    const idMap = new Map<string, string>();
    const newNodes = copiedNodes.map((node) => {
      const newId = `${node.type}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      idMap.set(node.id, newId);
      return {
        ...node,
        id: newId,
        position: {
          x: node.position.x + offsetX,
          y: node.position.y + offsetY,
        },
        selected: false,
      };
    });
    
    const selectedEdges = getEdges().filter((edge) => {
      const sourceSelected = newNodes.some((n) => n.id === idMap.get(edge.source));
      const targetSelected = newNodes.some((n) => n.id === idMap.get(edge.target));
      return sourceSelected && targetSelected;
    });
    
    const newEdges = selectedEdges.map((edge) => ({
      ...edge,
      id: `e${idMap.get(edge.source)}-${idMap.get(edge.target)}-${Date.now()}`,
      source: idMap.get(edge.source) || edge.source,
      target: idMap.get(edge.target) || edge.target,
    }));
    
    setNodes((nds) => [...nds, ...newNodes]);
    setEdges((eds) => [...eds, ...newEdges]);
    setCopiedNodes(newNodes.map((n) => ({ ...n, selected: false })));
  }, [copiedNodes, reactFlowInstance, pushHistory, getEdges, setNodes, setEdges]);

  const deleteSelectedNodes = useCallback(() => {
    if (selectedNodes.length === 0) return;
    
    pushHistory();
    
    const selectedIds = new Set(selectedNodes.map((n) => n.id));
    const connectedEdgeIds = getEdges()
      .filter((e) => selectedIds.has(e.source) || selectedIds.has(e.target))
      .map((e) => e.id);
    
    setNodes((nds) => nds.filter((n) => !selectedIds.has(n.id)));
    setEdges((eds) => eds.filter((e) => !connectedEdgeIds.includes(e.id)));
    setSelectedNodes([]);
    setSelectedNode(null);
  }, [selectedNodes, pushHistory, getEdges, setNodes, setEdges]);

  const saveWorkflow = useCallback(() => {
    saveDraft(getNodes(), getEdges());
    setShowSaveToast(true);
    setTimeout(() => setShowSaveToast(false), 2000);
  }, [getNodes, getEdges]);

  const exportWorkflow = useCallback(() => {
    const currentNodes = getNodes();
    const currentEdges = getEdges();
    
    // 处理节点，根据需要排除敏感配置
    let processedNodes = currentNodes;
    if (excludeSensitive) {
      processedNodes = currentNodes.map(node => {
        const newNode = { ...node, data: { ...node.data } };
        if (newNode.data.config) {
          const config = { ...newNode.data.config };
          // 清除敏感配置，如API密钥等
          if ('apiKey' in config) {
            delete config.apiKey;
          }
          if ('providerId' in config) {
            delete config.providerId;
          }
          newNode.data.config = config;
        }
        return newNode;
      });
    }

    const workflowData = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      nodes: processedNodes,
      edges: currentEdges,
    };

    const dataStr = JSON.stringify(workflowData, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const exportFileDefaultName = `workflow-export-${new Date().toISOString().split('T')[0]}.json`;

    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
    setShowExportModal(false);
  }, [getNodes, getEdges, excludeSensitive]);

  const importWorkflow = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const data = JSON.parse(content);
        
        // 验证数据格式
        if (!data.nodes || !Array.isArray(data.nodes)) {
          throw new Error('Invalid workflow file: missing or invalid nodes array');
        }
        if (!data.edges || !Array.isArray(data.edges)) {
          throw new Error('Invalid workflow file: missing or invalid edges array');
        }

        pushHistory();
        setNodes(data.nodes);
        setEdges(data.edges);
        setShowImportModal(false);
        setShowSaveToast(true);
        setTimeout(() => setShowSaveToast(false), 2000);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to import workflow');
      }
    };
    reader.readAsText(file);
    
    // 重置文件输入
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [pushHistory, setNodes, setEdges]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      
      if (isCtrlOrCmd && e.key === 'c') {
        e.preventDefault();
        copySelectedNodes();
      }
      
      if (isCtrlOrCmd && e.key === 'v') {
        e.preventDefault();
        pasteNodes();
      }
      
      if (isCtrlOrCmd && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      
      if (isCtrlOrCmd && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
      
      if (isCtrlOrCmd && e.key === 's') {
        e.preventDefault();
        saveWorkflow();
      }
      
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodes.length > 0) {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault();
          deleteSelectedNodes();
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [copySelectedNodes, pasteNodes, undo, redo, saveWorkflow, deleteSelectedNodes, selectedNodes]);

  useEffect(() => {
    const interval = setInterval(() => {
      saveDraft(getNodes(), getEdges());
    }, 30000);
    
    return () => clearInterval(interval);
  }, [getNodes, getEdges]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      saveDraft(getNodes(), getEdges());
    };
    
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [getNodes, getEdges]);

  useEffect(() => {
    async function loadProviders() {
      try {
        setLoadingProviders(true);
        const data = await fetchProviders();
        setProviders(data);
      } catch (error) {
        console.error('Failed to load providers', error);
      } finally {
        setLoadingProviders(false);
      }
    }
    loadProviders();
  }, []);

  useEffect(() => {
    async function loadSubWorkflows() {
      try {
        const data = await fetchSubWorkflows();
        setSubWorkflows(data);
      } catch (error) {
        console.error('Failed to load sub-workflows', error);
      }
    }
    loadSubWorkflows();
  }, []);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (currentExecutionId && isRunning) {
      interval = setInterval(async () => {
        try {
          const data = await fetchExecution(currentExecutionId);
          setExecution(data);

          setNodes((nds) =>
            nds.map((node) => {
              const nodeExec = data.nodeExecutions?.find((ne) => ne.nodeId === node.id);
              let status: 'default' | 'running' | 'completed' | 'failed' = 'default';
              if (nodeExec) {
                if (nodeExec.status === 'running') status = 'running';
                if (nodeExec.status === 'completed') status = 'completed';
                if (nodeExec.status === 'failed') status = 'failed';
              }
              return {
                ...node,
                data: { ...node.data, status },
              };
            })
          );

          if (data.status === 'completed' || data.status === 'failed') {
            setIsRunning(false);
            setShowResultsPanel(true);
          }
        } catch (error) {
          console.error('Failed to poll execution', error);
        }
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [currentExecutionId, isRunning, setNodes]);

  const onNodesChangeWithHistory = useCallback(
    (changes: NodeChange[]) => {
      const hasPositionChange = changes.some(
        (c) => c.type === 'position' && c.dragging === false
      );
      
      if (hasPositionChange) {
        pushHistory();
      }
      
      onNodesChange(changes);
    },
    [onNodesChange, pushHistory]
  );

  const onEdgesChangeWithHistory = useCallback(
    (changes: EdgeChange[]) => {
      const hasChange = changes.some(
        (c) => c.type === 'remove'
      );
      
      if (hasChange) {
        pushHistory();
      }
      
      onEdgesChange(changes);
    },
    [onEdgesChange, pushHistory]
  );

  const updateNodeConfig = useCallback((nodeId: string, newConfig: Record<string, unknown>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === nodeId
          ? { ...n, data: { ...n.data, config: newConfig } }
          : n
      )
    );
    setSelectedNode((n) =>
      n && n.id === nodeId
        ? { ...n, data: { ...n.data, config: newConfig } }
        : n
    );
  }, [setNodes]);

  const onConnect = useCallback(
    (params: Connection) => {
      pushHistory();
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            animated: true,
            markerEnd: { type: MarkerType.ArrowClosed },
            style: { stroke: '#4dabf7', strokeWidth: 2 },
          },
          eds
        )
      );
    },
    [setEdges, pushHistory]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node);
  }, []);

  const onSelectionChange = useCallback(({ nodes: selected }: { nodes: Node[] }) => {
    setSelectedNodes(selected);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
  }, []);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const dataStr = event.dataTransfer.getData('application/reactflow');
      if (!dataStr) return;

      pushHistory();
      
      const nodeData: NodeLibraryItem = JSON.parse(dataStr);
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode: Node = {
        id: `${nodeData.type}-${Date.now()}`,
        type: nodeData.type,
        position,
        data: {
          label: nodeData.label,
          color: nodeData.color,
          icon: nodeData.icon,
          status: 'default',
          config: {},
        },
      };

      setNodes((nds) => [...nds, newNode]);
    },
    [screenToFlowPosition, setNodes, pushHistory]
  );

  const runWorkflow = useCallback(() => {
    setErrorMessage(null);
    const startNode = nodes.find((n) => n.type === 'start');
    const parameters = (startNode?.data?.config as any)?.parameters || [];
    
    if (parameters.length > 0) {
      const initialInputs: Record<string, string> = {};
      parameters.forEach((p: any) => {
        initialInputs[p.name] = '';
      });
      setInputValues(initialInputs);
      setShowInputDialog(true);
    } else {
      startExecution({});
    }
  }, [nodes]);

  const startExecution = useCallback(async (input: Record<string, unknown>) => {
    setShowInputDialog(false);
    setIsRunning(true);
    setExecution(null);
    setErrorMessage(null);

    try {
      setNodes((nds) =>
        nds.map((node) => ({
          ...node,
          data: { ...node.data, status: 'default' as const },
        }))
      );

      const result = await executeDirect(nodes, edges, input);
      setCurrentExecutionId(result.executionId);
    } catch (error: any) {
      setIsRunning(false);
      setErrorMessage(error.message || '执行失败');
    }
  }, [nodes, edges, setNodes]);

  const handleCancelExecution = useCallback(async () => {
    if (!currentExecutionId) return;

    try {
      await cancelExecution(currentExecutionId);
      setIsRunning(false);
      // 刷新执行状态
      if (currentExecutionId) {
        fetchExecution(currentExecutionId).then(setExecution);
      }
    } catch (error: any) {
      setErrorMessage(error.message || '取消执行失败');
    }
  }, [currentExecutionId]);

  const handleResumeExecution = useCallback(async () => {
    if (!currentExecutionId) return;

    try {
      setIsRunning(true);
      await resumeExecution(currentExecutionId);
      // 刷新执行状态
      fetchExecution(currentExecutionId).then(setExecution);
    } catch (error: any) {
      setIsRunning(false);
      setErrorMessage(error.message || '恢复执行失败');
    }
  }, [currentExecutionId]);

  const closeResultsPanel = useCallback(() => {
    setShowResultsPanel(false);
    setExecution(null);
    setCurrentExecutionId(null);
    setNodes((nds) =>
      nds.map((node) => ({
        ...node,
        data: { ...node.data, status: 'default' as const },
      }))
    );
  }, [setNodes]);

  return (
    <div className={`editor-layout ${darkMode ? 'dark' : ''}`}>
      <header className="editor-header">
        <div className="header-left">
          <h1>工作流编辑器</h1>
        </div>
        <div className="header-actions">
          <div className="editor-actions-group">
            <button 
              className="action-btn icon-btn" 
              onClick={undo}
              disabled={undoStack.length === 0}
              title="撤销 (Ctrl+Z)"
            >
              ↩️
            </button>
            <button 
              className="action-btn icon-btn" 
              onClick={redo}
              disabled={redoStack.length === 0}
              title="重做 (Ctrl+Y)"
            >
              ↪️
            </button>
            <button 
              className="action-btn icon-btn" 
              onClick={saveWorkflow}
              title="保存 (Ctrl+S)"
            >
              💾
            </button>
            <button 
              className="action-btn icon-btn" 
              onClick={() => setShowImportModal(true)}
              title="导入工作流"
            >
              📥
            </button>
            <button 
              className="action-btn icon-btn" 
              onClick={() => setShowExportModal(true)}
              title="导出工作流"
            >
              📤
            </button>
            {selectedNodes.length > 0 && (
              <>
                <button 
                  className="action-btn icon-btn" 
                  onClick={copySelectedNodes}
                  title="复制 (Ctrl+C)"
                >
                  📋
                </button>
                <button 
                  className="action-btn icon-btn" 
                  onClick={pasteNodes}
                  disabled={copiedNodes.length === 0}
                  title="粘贴 (Ctrl+V)"
                >
                  📄
                </button>
                <button 
                  className="action-btn icon-btn danger" 
                  onClick={deleteSelectedNodes}
                  title="删除 (Delete)"
                >
                  🗑️
                </button>
              </>
            )}
          </div>
          {isRunning ? (
            <button 
              className="action-btn cancel-btn" 
              onClick={handleCancelExecution}
            >
              ⛔ 取消
            </button>
          ) : (
            <button 
              className="action-btn run-btn" 
              onClick={runWorkflow}
            >
              ▶️ 运行
            </button>
          )}
          <button className="theme-toggle" onClick={toggleDarkMode}>
            {darkMode ? '☀️ 浅色' : '🌙 深色'}模式
          </button>
        </div>
      </header>
      <main className="editor-main">
        <NodeLibrary darkMode={darkMode} />
        <section className="canvas" ref={reactFlowWrapper} onDragOver={onDragOver} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChangeWithHistory}
            onEdgesChange={onEdgesChangeWithHistory}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onSelectionChange={onSelectionChange}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            fitView
            className={darkMode ? 'dark-flow' : ''}
            defaultEdgeOptions={{
              animated: true,
              style: { stroke: '#4dabf7', strokeWidth: 2 },
            }}
            nodesDraggable
            nodesConnectable
            elementsSelectable
            onInit={setReactFlowInstance}
          >
            <Background gap={16} size={1} />
            <Controls />
            <MiniMap
              nodeColor={(node) => {
                const data = node.data as { color?: string };
                return data.color || '#4dabf7';
              }}
              maskColor={darkMode ? 'rgba(0, 0, 0, 0.5)' : 'rgba(0, 0, 0, 0.1)'}
            />
            <Panel position="top-left" className="panel-info">
              <span>拖拽节点 | 连接节点 | Ctrl+点击多选 | Ctrl+C/V 复制粘贴 | Ctrl+Z/Y 撤销重做 | Ctrl+S 保存</span>
            </Panel>
          </ReactFlow>
        </section>
        <aside className="config-panel">
          <h2>{selectedNode ? '节点配置' : '配置面板'}</h2>
          <div className="config-content">
            {selectedNode ? (
              <div className="node-config">
                <div className="config-field">
                  <label>节点类型</label>
                  <span className="node-type-badge" style={{ color: selectedNode.data.color as string }}>
                    {selectedNode.type?.toUpperCase()}
                  </span>
                </div>
                <div className="config-field">
                  <label>节点名称</label>
                  <input
                    type="text"
                    value={selectedNode.data.label as string}
                    onChange={(e) => {
                      setNodes((nds) =>
                        nds.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, data: { ...n.data, label: e.target.value } }
                            : n
                        )
                      );
                      setSelectedNode((n) =>
                        n ? { ...n, data: { ...n.data, label: e.target.value } } : n
                      );
                    }}
                    placeholder="输入节点名称"
                  />
                </div>
                {selectedNode.type === 'llm' && (
                  <div className="llm-config-section">
                    <div className="config-section-header">
                      <h3>LLM 配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>Base URL</label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { baseUrl?: string })?.baseUrl || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, baseUrl: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: https://api.openai.com/v1"
                      />
                    </div>

                    <div className="config-field">
                      <label>API Key</label>
                      <input
                        type="password"
                        value={(selectedNode.data.config as { apiKey?: string })?.apiKey || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, apiKey: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="输入你的 API Key"
                      />
                    </div>

                    <div className="config-field">
                      <label>模型</label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { model?: string })?.model || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, model: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: gpt-4, gpt-3.5-turbo"
                      />
                    </div>

                    <div className="config-field">
                      <label>Prompt</label>
                      <textarea
                        value={(selectedNode.data.config as { prompt?: string })?.prompt || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, prompt: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="输入你的 prompt，支持使用 {{variable}} 引用变量"
                        rows={6}
                        className="config-textarea"
                      />
                    </div>

                    <div className="config-divider" />

                    <div className="config-section-header">
                      <h3>参数配置</h3>
                    </div>

                    <div className="config-field">
                      <label>
                        温度 (Temperature)
                        <span className="field-hint">控制输出随机性</span>
                      </label>
                      <div className="slider-container">
                        <input
                          type="range"
                          min="0"
                          max="2"
                          step="0.1"
                          value={(selectedNode.data.config as { temperature?: number })?.temperature ?? 0.7}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, temperature: parseFloat(e.target.value) };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          className="config-slider"
                        />
                        <span className="slider-value">
                          {(selectedNode.data.config as { temperature?: number })?.temperature ?? 0.7}
                        </span>
                      </div>
                    </div>

                    <div className="config-field">
                      <label>
                        Top P
                        <span className="field-hint">核采样参数</span>
                      </label>
                      <div className="slider-container">
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={(selectedNode.data.config as { topP?: number })?.topP ?? 1}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, topP: parseFloat(e.target.value) };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          className="config-slider"
                        />
                        <span className="slider-value">
                          {(selectedNode.data.config as { topP?: number })?.topP ?? 1}
                        </span>
                      </div>
                    </div>

                    <div className="config-field">
                      <label>
                        最大 Token 数
                        <span className="field-hint">限制输出长度</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="128000"
                        value={(selectedNode.data.config as { maxTokens?: number })?.maxTokens ?? 1024}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, maxTokens: parseInt(e.target.value) };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                      />
                    </div>
                  </div>
                )}
                {selectedNode.type === 'condition' && (
                  <div className="condition-config-section">
                    <div className="config-section-header">
                      <h3>条件分支配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        条件分支
                        <span className="field-hint">定义分支逻辑，每条边对应一个分支</span>
                      </label>
                      <div className="branches-container">
                        {(() => {
                          const config = selectedNode.data.config as { branches?: Array<{ id: string; label: string; variable?: string; operator?: string; value?: string }> } || {};
                          const branches = config.branches || [
                            { id: 'true', label: '条件为真' },
                            { id: 'false', label: '条件为假' }
                          ];
                          
                          const updateBranches = (newBranches: Array<{ id: string; label: string; variable?: string; operator?: string; value?: string }>) => {
                            const newConfig = { ...selectedNode.data.config, branches: newBranches };
                            updateNodeConfig(selectedNode.id, newConfig);
                          };

                          return (
                            <div className="branches-list">
                              {branches.map((branch, index) => (
                                <div key={branch.id} className="branch-config-item">
                                  <div className="branch-header">
                                    <span className="branch-handle-label">Handle: {branch.id}</span>
                                  </div>
                                  <input
                                    type="text"
                                    value={branch.label}
                                    onChange={(e) => {
                                      const newBranches = [...branches];
                                      newBranches[index] = { ...newBranches[index], label: e.target.value };
                                      updateBranches(newBranches);
                                    }}
                                    placeholder="分支标签 (如: 条件为真)"
                                    className="branch-label-input"
                                  />
                                  <div className="branch-condition">
                                    <select
                                      value={branch.variable || ''}
                                      onChange={(e) => {
                                        const newBranches = [...branches];
                                        newBranches[index] = { ...newBranches[index], variable: e.target.value };
                                        updateBranches(newBranches);
                                      }}
                                      className="branch-var-select"
                                    >
                                      <option value="">选择变量</option>
                                      <option value="input">输入参数</option>
                                    </select>
                                    <select
                                      value={branch.operator || 'equals'}
                                      onChange={(e) => {
                                        const newBranches = [...branches];
                                        newBranches[index] = { ...newBranches[index], operator: e.target.value };
                                        updateBranches(newBranches);
                                      }}
                                      className="branch-op-select"
                                    >
                                      <option value="equals">等于</option>
                                      <option value="not_equals">不等于</option>
                                      <option value="contains">包含</option>
                                      <option value="not_contains">不包含</option>
                                      <option value="starts_with">开头是</option>
                                      <option value="ends_with">结尾是</option>
                                      <option value="greater_than">大于</option>
                                      <option value="less_than">小于</option>
                                      <option value="greater_than_or_equals">大于等于</option>
                                      <option value="less_than_or_equals">小于等于</option>
                                      <option value="is_empty">为空</option>
                                      <option value="is_not_empty">不为空</option>
                                      <option value="regex_match">正则匹配</option>
                                    </select>
                                    {!['is_empty', 'is_not_empty'].includes(branch.operator || '') && (
                                      <input
                                        type="text"
                                        value={branch.value || ''}
                                        onChange={(e) => {
                                          const newBranches = [...branches];
                                          newBranches[index] = { ...newBranches[index], value: e.target.value };
                                          updateBranches(newBranches);
                                        }}
                                        placeholder="比较值"
                                        className="branch-value-input"
                                      />
                                    )}
                                  </div>
                                </div>
                              ))}
                              <button
                                className="btn-add-branch"
                                onClick={() => {
                                  const newBranches = [...branches, {
                                    id: `branch-${Date.now()}`,
                                    label: `分支 ${branches.length + 1}`,
                                    variable: '',
                                    operator: 'equals',
                                    value: ''
                                  }];
                                  updateBranches(newBranches);
                                }}
                              >
                                + 添加分支
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>连接条件节点的多个 Handle 到不同目标节点，每个 Handle 对应一个分支出口。</p>
                    </div>
                  </div>
                )}
                {selectedNode.type === 'parallel' && (
                  <div className="parallel-config-section">
                    <div className="config-section-header">
                      <h3>并行执行配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        并行分支
                        <span className="field-hint">定义并行执行的分支，每个分支同时运行</span>
                      </label>
                      <div className="branches-container">
                        {(() => {
                          const config = selectedNode.data.config as { branches?: Array<{ id: string; label: string }>; timeout?: number; continueOnError?: boolean } || {};
                          const branches = config.branches || [
                            { id: 'branch-1', label: '分支 1' },
                            { id: 'branch-2', label: '分支 2' }
                          ];
                          
                          const updateBranches = (newBranches: Array<{ id: string; label: string }>) => {
                            const newConfig = { ...selectedNode.data.config, branches: newBranches };
                            updateNodeConfig(selectedNode.id, newConfig);
                          };

                          return (
                            <div className="branches-list">
                              {branches.map((branch, index) => (
                                <div key={branch.id} className="branch-config-item">
                                  <div className="branch-header">
                                    <span className="branch-handle-label">Handle: {branch.id}</span>
                                  </div>
                                  <input
                                    type="text"
                                    value={branch.label}
                                    onChange={(e) => {
                                      const newBranches = [...branches];
                                      newBranches[index] = { ...newBranches[index], label: e.target.value };
                                      updateBranches(newBranches);
                                    }}
                                    placeholder={`分支 ${index + 1}`}
                                    className="branch-label-input"
                                  />
                                </div>
                              ))}
                              <button
                                className="btn-add-branch"
                                onClick={() => {
                                  const newBranches = [...branches, {
                                    id: `branch-${Date.now()}`,
                                    label: `分支 ${branches.length + 1}`
                                  }];
                                  updateBranches(newBranches);
                                }}
                              >
                                + 添加分支
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="config-field">
                      <label>
                        超时时间 (秒)
                        <span className="field-hint">所有分支执行的最长时间限制</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="3600"
                        value={(selectedNode.data.config as { timeout?: number })?.timeout || 30}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, timeout: parseInt(e.target.value) || 30 };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="timeout-input"
                      />
                    </div>

                    <div className="config-field checkbox-field">
                      <label>
                        <input
                          type="checkbox"
                          checked={(selectedNode.data.config as { continueOnError?: boolean })?.continueOnError || false}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, continueOnError: e.target.checked };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                        />
                        <span>容错模式</span>
                        <span className="field-hint-inline">部分分支失败时继续执行其他分支</span>
                      </label>
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>并行节点的所有分支将同时执行。连接多个 Handle 到不同目标节点，每个 Handle 对应一个并行分支。</p>
                    </div>
                  </div>
                )}
                {selectedNode.type === 'loop' && (
                  <div className="loop-config-section">
                    <div className="config-section-header">
                      <h3>循环配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        循环类型
                        <span className="field-hint">选择循环执行的方式</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { loopConfig?: { loopType?: string } })?.loopConfig?.loopType || 'count'}
                        onChange={(e) => {
                          const currentConfig = (selectedNode.data.config as { loopConfig?: any })?.loopConfig || {};
                          const newLoopConfig = {
                            ...currentConfig,
                            loopType: e.target.value as 'for_each' | 'count' | 'while'
                          };
                          const newConfig = { ...selectedNode.data.config, loopConfig: newLoopConfig };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="count">次数循环</option>
                        <option value="for_each">遍历数组</option>
                        <option value="while">条件循环</option>
                      </select>
                    </div>

                    {(() => {
                      const loopConfig = (selectedNode.data.config as { loopConfig?: any })?.loopConfig || {};
                      const loopType = loopConfig.loopType || 'count';

                      return (
                        <>
                          {loopType === 'count' && (
                            <div className="config-field">
                              <label>
                                循环次数
                                <span className="field-hint">设置要执行的循环次数</span>
                              </label>
                              <input
                                type="number"
                                min="1"
                                max="10000"
                                value={loopConfig.iterationCount || 5}
                                onChange={(e) => {
                                  const newLoopConfig = {
                                    ...loopConfig,
                                    iterationCount: parseInt(e.target.value) || 5
                                  };
                                  updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                }}
                              />
                            </div>
                          )}

                          {loopType === 'for_each' && (
                            <>
                              <div className="config-field">
                                <label>
                                  数组变量名
                                  <span className="field-hint">要遍历的数组变量名称</span>
                                </label>
                                <input
                                  type="text"
                                  value={loopConfig.arrayVariable || ''}
                                  onChange={(e) => {
                                    const newLoopConfig = {
                                      ...loopConfig,
                                      arrayVariable: e.target.value
                                    };
                                    updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                  }}
                                  placeholder="例如: items, dataList"
                                />
                              </div>
                              <div className="config-field">
                                <label>
                                  当前项变量名
                                  <span className="field-hint">循环中当前项的变量名称</span>
                                </label>
                                <input
                                  type="text"
                                  value={loopConfig.currentItemVariable || 'item'}
                                  onChange={(e) => {
                                    const newLoopConfig = {
                                      ...loopConfig,
                                      currentItemVariable: e.target.value
                                    };
                                    updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                  }}
                                  placeholder="例如: item"
                                />
                              </div>
                              <div className="config-field">
                                <label>
                                  索引变量名
                                  <span className="field-hint">循环中当前索引的变量名称</span>
                                </label>
                                <input
                                  type="text"
                                  value={loopConfig.currentIndexVariable || 'index'}
                                  onChange={(e) => {
                                    const newLoopConfig = {
                                      ...loopConfig,
                                      currentIndexVariable: e.target.value
                                    };
                                    updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                  }}
                                  placeholder="例如: index"
                                />
                              </div>
                            </>
                          )}

                          {loopType === 'while' && (
                            <div className="config-field">
                              <label>
                                循环条件 (可选)
                                <span className="field-hint">简单条件表达式</span>
                              </label>
                              <input
                                type="text"
                                value={loopConfig.whileCondition || ''}
                                onChange={(e) => {
                                  const newLoopConfig = {
                                    ...loopConfig,
                                    whileCondition: e.target.value
                                  };
                                  updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                }}
                                placeholder="例如: count < 10"
                              />
                            </div>
                          )}

                          <div className="config-field">
                            <label>
                              最大迭代次数
                              <span className="field-hint">防止无限循环的安全限制</span>
                            </label>
                            <input
                              type="number"
                              min="1"
                              max="10000"
                              value={loopConfig.maxIterations || 100}
                              onChange={(e) => {
                                const newLoopConfig = {
                                  ...loopConfig,
                                  maxIterations: parseInt(e.target.value) || 100
                                };
                                updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                              }}
                            />
                          </div>

                          <div className="config-field checkbox-field">
                            <label>
                              <input
                                type="checkbox"
                                checked={loopConfig.continueOnError || false}
                                onChange={(e) => {
                                  const newLoopConfig = {
                                    ...loopConfig,
                                    continueOnError: e.target.checked
                                  };
                                  updateNodeConfig(selectedNode.id, { ...selectedNode.data.config, loopConfig: newLoopConfig });
                                }}
                              />
                              <span>容错模式</span>
                              <span className="field-hint-inline">部分迭代失败时继续执行</span>
                            </label>
                          </div>
                        </>
                      );
                    })()}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>连接循环节点的 Handle 到循环体内的第一个节点，循环结束后会继续执行后续节点。</p>
                    </div>
                  </div>
                )}
                {selectedNode.type === 'subWorkflow' && (
                  <div className="subworkflow-config-section">
                    <div className="config-section-header">
                      <h3>子工作流配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        选择子工作流
                        <span className="field-hint">选择一个已发布的子工作流</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { workflowId?: string })?.workflowId || ''}
                        onChange={(e) => {
                          const selectedWorkflow = subWorkflows.find(w => w.id === e.target.value);
                          const newConfig = {
                            ...selectedNode.data.config,
                            workflowId: e.target.value,
                            workflowName: selectedWorkflow?.name,
                            version: selectedWorkflow?.version,
                            inputMapping: {},
                            outputMapping: {},
                          };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="">选择子工作流...</option>
                        {subWorkflows.map((sw) => (
                          <option key={sw.id} value={sw.id}>
                            {sw.name} (v{sw.version})
                          </option>
                        ))}
                      </select>
                      {subWorkflows.length === 0 && (
                        <p className="field-hint">
                          暂无已发布的子工作流。请先在「模板」页面发布一个工作流作为子工作流。
                        </p>
                      )}
                    </div>

                    {(() => {
                      const config = selectedNode.data.config as { workflowId?: string; inputMapping?: Record<string, string>; outputMapping?: Record<string, string>; timeout?: number };
                      const selectedWorkflow = subWorkflows.find(w => w.id === config.workflowId);
                      
                      if (!selectedWorkflow) return null;

                      return (
                        <>
                          {selectedWorkflow.inputParams && selectedWorkflow.inputParams.length > 0 && (
                            <div className="config-field">
                              <label>
                                输入映射
                                <span className="field-hint">将当前工作流的变量映射到子工作流输入</span>
                              </label>
                              <div className="mapping-list">
                                {selectedWorkflow.inputParams.map((param) => (
                                  <div key={param.name} className="mapping-item-row">
                                    <span className="param-name">{param.name}</span>
                                    <select
                                      value={config.inputMapping?.[param.name] || ''}
                                      onChange={(e) => {
                                        const newInputMapping = {
                                          ...config.inputMapping,
                                          [param.name]: e.target.value,
                                        };
                                        updateNodeConfig(selectedNode.id, {
                                          ...selectedNode.data.config,
                                          inputMapping: newInputMapping,
                                        });
                                      }}
                                      className="mapping-select"
                                    >
                                      <option value="">使用输入值</option>
                                      <option value="input">input</option>
                                      {Object.keys(config.inputMapping || {}).map((key) => (
                                        <option key={key} value={key}>{key}</option>
                                      ))}
                                    </select>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {selectedWorkflow.outputParams && selectedWorkflow.outputParams.length > 0 && (
                            <div className="config-field">
                              <label>
                                输出映射
                                <span className="field-hint">将子工作流输出映射到当前工作流变量</span>
                              </label>
                              <div className="mapping-list">
                                {selectedWorkflow.outputParams.map((param) => (
                                  <div key={param.name} className="mapping-item-row">
                                    <span className="param-name">{param.name}</span>
                                    <input
                                      type="text"
                                      value={config.outputMapping?.[param.name] || `sub_${param.name}`}
                                      onChange={(e) => {
                                        const newOutputMapping = {
                                          ...config.outputMapping,
                                          [param.name]: e.target.value,
                                        };
                                        updateNodeConfig(selectedNode.id, {
                                          ...selectedNode.data.config,
                                          outputMapping: newOutputMapping,
                                        });
                                      }}
                                      placeholder={`输出变量名`}
                                      className="mapping-input"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="config-field">
                            <label>
                              超时时间 (秒)
                              <span className="field-hint">子工作流执行的最大超时时间</span>
                            </label>
                            <input
                              type="number"
                              min="1"
                              max="3600"
                              value={config.timeout || 300}
                              onChange={(e) => {
                                updateNodeConfig(selectedNode.id, {
                                  ...selectedNode.data.config,
                                  timeout: parseInt(e.target.value) || 300,
                                });
                              }}
                              className="timeout-input"
                            />
                          </div>

                          <div className="config-info-box">
                            <div className="info-row">
                              <span className="info-label">子工作流版本:</span>
                              <span className="info-value">v{selectedWorkflow.version}</span>
                            </div>
                            <div className="info-row">
                              <span className="info-label">输入参数:</span>
                              <span className="info-value">{selectedWorkflow.inputParams?.length || 0} 个</span>
                            </div>
                            <div className="info-row">
                              <span className="info-label">输出参数:</span>
                              <span className="info-value">{selectedWorkflow.outputParams?.length || 0} 个</span>
                            </div>
                          </div>
                        </>
                      );
                    })()}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>子工作流节点会执行选中的已发布工作流，并将结果返回到当前工作流。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'variable' && (
                  <div className="variable-config-section">
                    <div className="config-section-header">
                      <h3>变量配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        变量名
                        <span className="field-hint">要操作的变量名称</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { variableName?: string })?.variableName || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, variableName: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: result"
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        操作
                        <span className="field-hint">对变量执行的操作</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { operation?: string })?.operation || 'set'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, operation: e.target.value as 'set' | 'append' | 'prepend' | 'increment' | 'decrement' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="set">设置值</option>
                        <option value="append">追加</option>
                        <option value="prepend">前置</option>
                        <option value="increment">递增 (+1)</option>
                        <option value="decrement">递减 (-1)</option>
                      </select>
                    </div>

                    {(['set', 'append', 'prepend'] as const).includes((selectedNode.data.config as { operation?: string })?.operation as any) && (
                      <div className="config-field">
                        <label>
                          值
                          <span className="field-hint">变量值，支持 {{variable}} 引用</span>
                        </label>
                        <input
                          type="text"
                          value={(selectedNode.data.config as { variableValue?: string })?.variableValue || ''}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, variableValue: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="例如: hello {{name}}"
                        />
                      </div>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>变量操作可以设置、修改工作流中的变量，供后续节点使用。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'json' && (
                  <div className="json-config-section">
                    <div className="config-section-header">
                      <h3>JSON 配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        操作
                        <span className="field-hint">对 JSON 数据执行的操作</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { operation?: string })?.operation || 'parse'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, operation: e.target.value as 'parse' | 'stringify' | 'get' | 'set' | 'delete' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="parse">解析 JSON</option>
                        <option value="stringify">序列化为字符串</option>
                        <option value="get">获取值 (路径)</option>
                        <option value="set">设置值 (路径)</option>
                        <option value="delete">删除键 (路径)</option>
                      </select>
                    </div>

                    {(selectedNode.data.config as { operation?: string })?.operation === 'get' && (
                      <div className="config-field">
                        <label>
                          JSON 路径
                          <span className="field-hint">使用点号分隔的路径，例如: data.items[0]</span>
                        </label>
                        <input
                          type="text"
                          value={(selectedNode.data.config as { jsonPath?: string })?.jsonPath || ''}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, jsonPath: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="例如: data.result"
                        />
                      </div>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>JSON 节点可以解析、操作 JSON 数据，支持路径访问。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'string' && (
                  <div className="string-config-section">
                    <div className="config-section-header">
                      <h3>字符串配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        操作
                        <span className="field-hint">对字符串执行的操作</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { operation?: string })?.operation || 'trim'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, operation: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="concat">拼接</option>
                        <option value="substring">截取</option>
                        <option value="replace">替换</option>
                        <option value="split">分割为数组</option>
                        <option value="trim">去除空格</option>
                        <option value="toUpper">转大写</option>
                        <option value="toLower">转小写</option>
                        <option value="length">获取长度</option>
                      </select>
                    </div>

                    {((selectedNode.data.config as { operation?: string })?.operation === 'substring') && (
                      <>
                        <div className="config-field">
                          <label>
                            起始索引
                            <span className="field-hint">从 0 开始</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={(selectedNode.data.config as { startIndex?: number })?.startIndex || 0}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, startIndex: parseInt(e.target.value) || 0 };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                          />
                        </div>
                        <div className="config-field">
                          <label>
                            结束索引 (可选)
                            <span className="field-hint">不包含此位置</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={(selectedNode.data.config as { endIndex?: number })?.endIndex || ''}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, endIndex: e.target.value ? parseInt(e.target.value) : undefined };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                          />
                        </div>
                      </>
                    )}

                    {((selectedNode.data.config as { operation?: string })?.operation === 'replace') && (
                      <>
                        <div className="config-field">
                          <label>
                            搜索值
                            <span className="field-hint">要替换的字符串</span>
                          </label>
                          <input
                            type="text"
                            value={(selectedNode.data.config as { searchValue?: string })?.searchValue || ''}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, searchValue: e.target.value };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                            placeholder="例如: old"
                          />
                        </div>
                        <div className="config-field">
                          <label>
                            替换值
                            <span className="field-hint">新的字符串</span>
                          </label>
                          <input
                            type="text"
                            value={(selectedNode.data.config as { replaceValue?: string })?.replaceValue || ''}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, replaceValue: e.target.value };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                            placeholder="例如: new"
                          />
                        </div>
                      </>
                    )}

                    {((selectedNode.data.config as { operation?: string })?.operation === 'split') && (
                      <div className="config-field">
                        <label>
                          分隔符
                          <span className="field-hint">用于分割字符串</span>
                        </label>
                        <input
                          type="text"
                          value={(selectedNode.data.config as { separator?: string })?.separator || ','}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, separator: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="例如: ,"
                        />
                      </div>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>字符串节点提供常用的字符串操作功能。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'array' && (
                  <div className="array-config-section">
                    <div className="config-section-header">
                      <h3>数组配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        操作
                        <span className="field-hint">对数组执行的操作</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { operation?: string })?.operation || 'length'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, operation: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="map">映射</option>
                        <option value="filter">过滤</option>
                        <option value="reduce">归约</option>
                        <option value="find">查找</option>
                        <option value="sort">排序</option>
                        <option value="join">拼接为字符串</option>
                        <option value="slice">截取</option>
                        <option value="length">获取长度</option>
                      </select>
                    </div>

                    {(['join'] as const).includes((selectedNode.data.config as { operation?: string })?.operation as any) && (
                      <div className="config-field">
                        <label>
                          分隔符
                          <span className="field-hint">拼接时使用的分隔符</span>
                        </label>
                        <input
                          type="text"
                          value={(selectedNode.data.config as { separator?: string })?.separator || ','}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, separator: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="例如: ,"
                        />
                      </div>
                    )}

                    {(['slice'] as const).includes((selectedNode.data.config as { operation?: string })?.operation as any) && (
                      <>
                        <div className="config-field">
                          <label>
                            起始索引
                            <span className="field-hint">从 0 开始</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={(selectedNode.data.config as { startIndex?: number })?.startIndex || 0}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, startIndex: parseInt(e.target.value) || 0 };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                          />
                        </div>
                        <div className="config-field">
                          <label>
                            结束索引 (可选)
                            <span className="field-hint">不包含此位置</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={(selectedNode.data.config as { endIndex?: number })?.endIndex || ''}
                            onChange={(e) => {
                              const newConfig = { ...selectedNode.data.config, endIndex: e.target.value ? parseInt(e.target.value) : undefined };
                              updateNodeConfig(selectedNode.id, newConfig);
                            }}
                          />
                        </div>
                      </>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>数组节点提供常用的数组操作功能。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'transform' && (
                  <div className="transform-config-section">
                    <div className="config-section-header">
                      <h3>转换配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        源类型
                        <span className="field-hint">输入数据的类型</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { fromType?: string })?.fromType || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, fromType: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="">自动</option>
                        <option value="string">字符串</option>
                        <option value="number">数字</option>
                        <option value="boolean">布尔值</option>
                        <option value="object">对象</option>
                        <option value="array">数组</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        目标类型
                        <span className="field-hint">要转换为的类型</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { toType?: string })?.toType || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, toType: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="">保持原样</option>
                        <option value="string">字符串</option>
                        <option value="number">数字</option>
                        <option value="boolean">布尔值</option>
                        <option value="object">对象</option>
                        <option value="array">数组</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        模板 (可选)
                        <span className="field-hint">自定义输出模板，支持 {{variable}} 引用</span>
                      </label>
                      <textarea
                        value={(selectedNode.data.config as { template?: string })?.template || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, template: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: Hello {{name}}, your ID is {{id}}"
                        rows={4}
                        className="config-textarea"
                      />
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>数据转换节点可以转换数据类型或使用模板格式化输出。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'http' && (
                  <div className="http-config-section">
                    <div className="config-section-header">
                      <h3>HTTP 请求配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        URL
                        <span className="field-hint">请求的地址，支持 {{variable}} 引用</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { url?: string })?.url || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, url: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: https://api.example.com/data"
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        方法
                        <span className="field-hint">HTTP 请求方法</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { method?: string })?.method || 'GET'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, method: e.target.value as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="PATCH">PATCH</option>
                        <option value="DELETE">DELETE</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        请求头 (JSON)
                        <span className="field-hint">HTTP 请求头，JSON 格式</span>
                      </label>
                      <textarea
                        value={(selectedNode.data.config as { headers?: string })?.headers || '{}'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, headers: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder='例如: {"Authorization": "Bearer token"}'
                        rows={3}
                        className="config-textarea"
                      />
                    </div>

                    {(selectedNode.data.config as { method?: string })?.method !== 'GET' && 
                     (selectedNode.data.config as { method?: string })?.method !== 'DELETE' && (
                      <div className="config-field">
                        <label>
                          请求体
                          <span className="field-hint">请求的内容，支持 {{variable}} 引用</span>
                        </label>
                        <textarea
                          value={(selectedNode.data.config as { body?: string })?.body || ''}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, body: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="请求体内容"
                          rows={4}
                          className="config-textarea"
                        />
                      </div>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>HTTP 节点可以发送请求到外部服务，并将响应数据传递给后续节点。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'code' && (
                  <div className="code-config-section">
                    <div className="config-section-header">
                      <h3>代码执行配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        语言
                        <span className="field-hint">执行的代码语言</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { language?: string })?.language || 'javascript'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, language: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="javascript">JavaScript</option>
                        <option value="typescript">TypeScript</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        代码
                        <span className="field-hint">要执行的代码，可通过 variables 访问工作流变量</span>
                      </label>
                      <textarea
                        value={(selectedNode.data.config as { code?: string })?.code || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, code: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="// 示例:
const result = variables.input * 2;
return { result, timestamp: Date.now() };"
                        rows={10}
                        className="config-textarea"
                        style={{ fontFamily: 'monospace' }}
                      />
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>代码节点可以执行自定义 JavaScript 代码，通过 variables 对象访问工作流变量，返回值将作为节点输出。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'file' && (
                  <div className="file-config-section">
                    <div className="config-section-header">
                      <h3>文件操作配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        操作
                        <span className="field-hint">对文件执行的操作</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { operation?: string })?.operation || 'read'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, operation: e.target.value as 'read' | 'write' | 'append' | 'delete' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="read">读取文件</option>
                        <option value="write">写入文件</option>
                        <option value="append">追加到文件</option>
                        <option value="delete">删除文件</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        文件路径
                        <span className="field-hint">文件的路径，支持 {{variable}} 引用</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { filePath?: string })?.filePath || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, filePath: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: /data/output.json"
                      />
                    </div>

                    {(selectedNode.data.config as { operation?: string })?.operation === 'write' || 
                     (selectedNode.data.config as { operation?: string })?.operation === 'append' ? (
                      <div className="config-field">
                        <label>
                          内容
                          <span className="field-hint">要写入的内容，支持 {{variable}} 引用</span>
                        </label>
                        <textarea
                          value={(selectedNode.data.config as { content?: string })?.content || ''}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, content: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          placeholder="文件内容"
                          rows={5}
                          className="config-textarea"
                        />
                      </div>
                    ) : null}

                    {(selectedNode.data.config as { operation?: string })?.operation === 'read' && (
                      <div className="config-field">
                        <label>
                          编码
                          <span className="field-hint">读取文件的编码</span>
                        </label>
                        <select
                          value={(selectedNode.data.config as { encoding?: string })?.encoding || 'utf-8'}
                          onChange={(e) => {
                            const newConfig = { ...selectedNode.data.config, encoding: e.target.value };
                            updateNodeConfig(selectedNode.id, newConfig);
                          }}
                          className="config-select"
                        >
                          <option value="utf-8">UTF-8</option>
                          <option value="ascii">ASCII</option>
                          <option value="base64">Base64</option>
                        </select>
                      </div>
                    )}

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>文件节点可以读取、写入或删除文件。注意：文件操作仅限于服务器上配置的安全目录。</p>
                    </div>
                  </div>
                )}
                
                <div className="config-divider" />
                
                <div className="advanced-config-section">
                  <div className="config-section-header">
                    <h3>高级配置</h3>
                  </div>
                  
                  <div className="config-field">
                    <label>
                      超时时间 (秒)
                      <span className="field-hint">节点执行的最大超时时间</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="3600"
                      value={(selectedNode.data.config as { timeoutConfig?: { timeout?: number } })?.timeoutConfig?.timeout || 300}
                      onChange={(e) => {
                        const timeoutConfig = {
                          ...(selectedNode.data.config as any)?.timeoutConfig,
                          timeout: parseInt(e.target.value) || 300,
                        };
                        updateNodeConfig(selectedNode.id, {
                          ...selectedNode.data.config,
                          timeoutConfig,
                        });
                      }}
                      className="timeout-input"
                    />
                  </div>
                  
                  <div className="config-divider" />
                  
                  <div className="config-section-header">
                    <h4>重试配置</h4>
                  </div>
                  
                  <div className="config-field">
                    <label>
                      最大重试次数
                      <span className="field-hint">执行失败时的最大重试次数</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="10"
                      value={(selectedNode.data.config as { retryConfig?: { maxRetries?: number } })?.retryConfig?.maxRetries || 3}
                      onChange={(e) => {
                        const retryConfig = {
                          ...(selectedNode.data.config as any)?.retryConfig,
                          maxRetries: parseInt(e.target.value) || 3,
                        };
                        updateNodeConfig(selectedNode.id, {
                          ...selectedNode.data.config,
                          retryConfig,
                        });
                      }}
                    />
                  </div>
                  
                  <div className="config-field">
                    <label>
                      初始延迟 (毫秒)
                      <span className="field-hint">第一次重试前的等待时间</span>
                    </label>
                    <input
                      type="number"
                      min="100"
                      max="30000"
                      step="100"
                      value={(selectedNode.data.config as { retryConfig?: { initialDelay?: number } })?.retryConfig?.initialDelay || 1000}
                      onChange={(e) => {
                        const retryConfig = {
                          ...(selectedNode.data.config as any)?.retryConfig,
                          initialDelay: parseInt(e.target.value) || 1000,
                        };
                        updateNodeConfig(selectedNode.id, {
                          ...selectedNode.data.config,
                          retryConfig,
                        });
                      }}
                    />
                  </div>
                  
                  <div className="config-field">
                    <label>
                      最大延迟 (毫秒)
                      <span className="field-hint">重试之间的最大等待时间</span>
                    </label>
                    <input
                      type="number"
                      min="1000"
                      max="60000"
                      step="1000"
                      value={(selectedNode.data.config as { retryConfig?: { maxDelay?: number } })?.retryConfig?.maxDelay || 30000}
                      onChange={(e) => {
                        const retryConfig = {
                          ...(selectedNode.data.config as any)?.retryConfig,
                          maxDelay: parseInt(e.target.value) || 30000,
                        };
                        updateNodeConfig(selectedNode.id, {
                          ...selectedNode.data.config,
                          retryConfig,
                        });
                      }}
                    />
                  </div>
                  
                  <div className="config-field">
                    <label>
                      退避倍数
                      <span className="field-hint">每次重试延迟的倍数</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      step="0.5"
                      value={(selectedNode.data.config as { retryConfig?: { backoffMultiplier?: number } })?.retryConfig?.backoffMultiplier || 2}
                      onChange={(e) => {
                        const retryConfig = {
                          ...(selectedNode.data.config as any)?.retryConfig,
                          backoffMultiplier: parseFloat(e.target.value) || 2,
                        };
                        updateNodeConfig(selectedNode.id, {
                          ...selectedNode.data.config,
                          retryConfig,
                        });
                      }}
                    />
                  </div>
                  
                  <div className="config-hint-box">
                    <span className="hint-icon">💡</span>
                    <p>重试配置使用指数退避策略：第一次重试等待初始延迟，之后每次延迟乘以倍数直到达到最大延迟。</p>
                  </div>
                </div>
                
                {selectedNode.type === 'webhook' && (
                  <div className="webhook-config-section">
                    <div className="config-section-header">
                      <h3>Webhook 配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        路径
                        <span className="field-hint">Webhook 端点的路径</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { path?: string })?.path || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, path: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: /webhook/my-endpoint"
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        方法
                        <span className="field-hint">HTTP 请求方法</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { method?: string })?.method || 'POST'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, method: e.target.value as 'GET' | 'POST' | 'PUT' | 'DELETE' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="DELETE">DELETE</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        密钥 (可选)
                        <span className="field-hint">用于验证 Webhook 请求的签名密钥</span>
                      </label>
                      <input
                        type="password"
                        value={(selectedNode.data.config as { secret?: string })?.secret || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, secret: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="输入密钥"
                      />
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>Webhook 节点将接收外部 HTTP 请求并触发工作流。请求数据将作为输入参数传递给后续节点。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'schedule' && (
                  <div className="schedule-config-section">
                    <div className="config-section-header">
                      <h3>定时触发配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        Cron 表达式
                        <span className="field-hint">定义触发的时间规则</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { cronExpression?: string })?.cronExpression || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, cronExpression: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: 0 9 * * * (每天上午9点)"
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        时区
                        <span className="field-hint">执行的时区</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { timezone?: string })?.timezone || 'UTC'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, timezone: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: Asia/Shanghai"
                      />
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>使用 Cron 表达式定义定时触发规则。格式: 分 时 日 月 周。</p>
                    </div>
                  </div>
                )}

                {selectedNode.type === 'polling' && (
                  <div className="polling-config-section">
                    <div className="config-section-header">
                      <h3>HTTP 轮询配置</h3>
                    </div>
                    
                    <div className="config-field">
                      <label>
                        URL
                        <span className="field-hint">要轮询的 HTTP 端点</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { url?: string })?.url || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, url: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: https://api.example.com/data"
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        方法
                        <span className="field-hint">HTTP 请求方法</span>
                      </label>
                      <select
                        value={(selectedNode.data.config as { method?: string })?.method || 'GET'}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, method: e.target.value as 'GET' | 'POST' };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        className="config-select"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                      </select>
                    </div>

                    <div className="config-field">
                      <label>
                        轮询间隔 (秒)
                        <span className="field-hint">每次请求之间的间隔</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="86400"
                        value={(selectedNode.data.config as { interval?: number })?.interval || 60}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, interval: parseInt(e.target.value) || 60 };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                      />
                    </div>

                    <div className="config-field">
                      <label>
                        触发条件 (可选)
                        <span className="field-hint">满足此条件时才触发工作流</span>
                      </label>
                      <input
                        type="text"
                        value={(selectedNode.data.config as { condition?: string })?.condition || ''}
                        onChange={(e) => {
                          const newConfig = { ...selectedNode.data.config, condition: e.target.value };
                          updateNodeConfig(selectedNode.id, newConfig);
                        }}
                        placeholder="例如: response.status === 'success'"
                      />
                    </div>

                    <div className="config-hint-box">
                      <span className="hint-icon">💡</span>
                      <p>定期轮询 HTTP 端点，当满足条件时触发工作流。响应数据将作为输入参数传递。</p>
                    </div>
                  </div>
                )}

                <div className="config-divider" />
                
                <div className="config-field">
                  <label>状态</label>
                  <span className={`status-badge ${selectedNode.data.status || 'default'}`}>
                    {(selectedNode.data.status || 'default') === 'running' ? '运行中' : 
                     (selectedNode.data.status || 'default') === 'completed' ? '已完成' :
                     (selectedNode.data.status || 'default') === 'failed' ? '失败' : '就绪'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="empty-config">
                <div className="empty-config-icon">⚙️</div>
                <p>选择节点以配置属性</p>
                <p className="hint">点击画布上的节点可查看和编辑其配置</p>
              </div>
            )}
          </div>
        </aside>
      </main>

      {errorMessage && (
        <div className="error-toast">
          <span>❌ {errorMessage}</span>
          <button onClick={() => setErrorMessage(null)}>×</button>
        </div>
      )}

      {showSaveToast && (
        <div className="save-toast">
          <span>✅ 已保存草稿</span>
        </div>
      )}

      {showInputDialog && (
        <div className="modal-overlay" onClick={() => setShowInputDialog(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>输入参数</h3>
              <button className="close-btn" onClick={() => setShowInputDialog(false)}>×</button>
            </div>
            <div className="modal-body">
              {(() => {
                const startNode = nodes.find((n) => n.type === 'start');
                const parameters = (startNode?.data?.config as any)?.parameters || [];
                return parameters.map((p: any) => (
                  <div key={p.name} className="config-field">
                    <label>
                      {p.description || p.name}
                      {p.required && <span style={{ color: '#ff6b6b' }}> *</span>}
                    </label>
                    <input
                      type="text"
                      value={inputValues[p.name] || ''}
                      onChange={(e) => setInputValues({ ...inputValues, [p.name]: e.target.value })}
                      placeholder={`请输入 ${p.description || p.name}`}
                    />
                  </div>
                ));
              })()}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowInputDialog(false)}>取消</button>
              <button 
                className="btn-primary" 
                onClick={() => startExecution(inputValues)}
              >
                开始执行
              </button>
            </div>
          </div>
        </div>
      )}

      {showResultsPanel && execution && (
        <div className="results-panel">
          <div className="results-header">
            <h3>执行结果</h3>
            <button className="close-btn" onClick={closeResultsPanel}>×</button>
          </div>
          <div className="results-body">
            <div className={`status-summary ${execution.status}`}>
              <span className="status-icon">
                {execution.status === 'completed' ? '✅' : 
                 execution.status === 'failed' ? '❌' : 
                 execution.status === 'cancelled' ? '⛔' : '⏳'}
              </span>
              <span className="status-text">
                {execution.status === 'completed' ? '执行成功' : 
                 execution.status === 'failed' ? '执行失败' : 
                 execution.status === 'cancelled' ? '已取消' : '执行中'}
              </span>
            </div>

            {execution.error && (
              <div className="error-box">
                <h4>错误信息</h4>
                <p>{execution.error}</p>
              </div>
            )}

            {execution.output && (
              <div className="output-box">
                <h4>最终输出</h4>
                <pre>{typeof execution.output === 'string' 
                  ? execution.output 
                  : JSON.stringify(execution.output, null, 2)}</pre>
              </div>
            )}

            <div className="node-executions">
              <h4>节点执行详情</h4>
              {execution.nodeExecutions?.map((nodeExec) => (
                <div key={nodeExec.id} className={`node-exec-item ${nodeExec.status}`}>
                  <div className="node-exec-header">
                    <span className="node-label">
                      {nodes.find((n) => n.id === nodeExec.nodeId)?.data.label || nodeExec.nodeId}
                    </span>
                    <span className={`node-status-badge ${nodeExec.status}`}>
                      {nodeExec.status === 'completed' ? '✅ 完成' :
                       nodeExec.status === 'failed' ? '❌ 失败' :
                       nodeExec.status === 'running' ? '⏳ 运行中' : '⏸️ 等待'}
                    </span>
                  </div>
                  {nodeExec.duration && (
                    <div className="node-duration">耗时: {nodeExec.duration}ms</div>
                  )}
                  {nodeExec.error && (
                    <div className="node-error">
                      <strong>错误:</strong> {nodeExec.error}
                    </div>
                  )}
                  {nodeExec.output && (
                    <div className="node-output">
                      <strong>输出:</strong>
                      <pre>{typeof nodeExec.output === 'string' 
                        ? nodeExec.output 
                        : JSON.stringify(nodeExec.output, null, 2)}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="results-footer">
            {(execution.status === 'failed' || execution.status === 'cancelled') && (
              <button className="btn-secondary" onClick={handleResumeExecution}>
                🔄 从检查点恢复
              </button>
            )}
            <button className="btn-primary" onClick={closeResultsPanel}>关闭</button>
          </div>
        </div>
      )}

      {showImportModal && (
        <div className="modal-overlay" onClick={() => setShowImportModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>导入工作流</h3>
              <button className="close-btn" onClick={() => setShowImportModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: '16px' }}>选择一个工作流 JSON 文件导入</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={importWorkflow}
                style={{ width: '100%', padding: '8px' }}
              />
              <p className="field-hint" style={{ marginTop: '12px' }}>
                支持导入之前导出的工作流 JSON 文件
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowImportModal(false)}>取消</button>
            </div>
          </div>
        </div>
      )}

      {showExportModal && (
        <div className="modal-overlay" onClick={() => setShowExportModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>导出工作流</h3>
              <button className="close-btn" onClick={() => setShowExportModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <div className="config-field checkbox-field">
                <label>
                  <input
                    type="checkbox"
                    checked={excludeSensitive}
                    onChange={(e) => setExcludeSensitive(e.target.checked)}
                  />
                  <span>排除敏感配置</span>
                  <span className="field-hint-inline">移除 API 密钥、提供商 ID 等敏感信息</span>
                </label>
              </div>
              <p className="field-hint" style={{ marginTop: '12px' }}>
                工作流将被导出为 JSON 文件，包含所有节点和连接配置
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowExportModal(false)}>取消</button>
              <button className="btn-primary" onClick={exportWorkflow}>
                导出
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Editor() {
  return (
    <ReactFlowProvider>
      <EditorContent />
    </ReactFlowProvider>
  );
}

export default Editor;
