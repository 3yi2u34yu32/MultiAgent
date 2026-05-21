import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface StringNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    operation?: 'concat' | 'substring' | 'replace' | 'split' | 'trim' | 'toUpper' | 'toLower' | 'length';
    separator?: string;
    searchValue?: string;
    replaceValue?: string;
    startIndex?: number;
    endIndex?: number;
  };
  status?: 'default' | 'selected' | 'running';
}

function StringNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as StringNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node string-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">字符串</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.operation && (
          <div className="node-config-preview">
            <span className="config-key">操作:</span>
            <span className="config-value">{config.operation}</span>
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

export default memo(StringNode);
