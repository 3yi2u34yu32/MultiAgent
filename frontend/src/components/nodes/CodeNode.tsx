import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface CodeNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    code?: string;
    language?: 'javascript' | 'typescript';
    timeout?: number;
  };
  status?: 'default' | 'selected' | 'running';
}

function CodeNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as CodeNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node code-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">代码</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.language && (
          <div className="node-config-preview">
            <span className="config-key">语言:</span>
            <span className="config-value">{config.language}</span>
          </div>
        )}
        {config?.code && (
          <div className="node-config-preview">
            <span className="config-key">代码:</span>
            <span className="config-value" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '150px' }}>
              {config.code.substring(0, 30)}...
            </span>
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

export default memo(CodeNode);
