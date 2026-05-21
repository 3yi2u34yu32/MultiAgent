import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface LLMNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    provider?: string;
    model?: string;
    prompt?: string;
    temperature?: number;
    maxTokens?: number;
    topP?: number;
  };
  status?: 'default' | 'selected' | 'running';
  output?: string;
}

function LLMNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as LLMNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node llm-node ${selected ? 'selected' : ''} ${status || ''}`}
      style={{ borderColor: color }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="handle"
        style={{ backgroundColor: color }}
      />
      <div className="node-header" style={{ backgroundColor: color }}>
        <span className="node-icon">{icon}</span>
        <span className="node-type">LLM</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.model && (
          <div className="node-model">
            <span className="model-label">模型:</span>
            <span className="model-name">{config.model}</span>
          </div>
        )}
        {config?.prompt && (
          <div className="node-prompt-preview">
            {config.prompt.slice(0, 50)}
            {config.prompt.length > 50 ? '...' : ''}
          </div>
        )}
        {nodeData.output && (
          <div className="node-output">
            <span className="output-label">输出:</span>
            <div className="output-preview">{nodeData.output}</div>
          </div>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="handle"
        style={{ backgroundColor: color }}
      />
      {status === 'running' && <div className="running-indicator" />}
    </div>
  );
}

export default memo(LLMNode);
