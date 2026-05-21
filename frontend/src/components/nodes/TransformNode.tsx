import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface TransformNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    fromType?: 'string' | 'number' | 'boolean' | 'object' | 'array';
    toType?: 'string' | 'number' | 'boolean' | 'object' | 'array';
    format?: 'json' | 'yaml' | 'csv';
    template?: string;
  };
  status?: 'default' | 'selected' | 'running';
}

function TransformNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as TransformNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node transform-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">转换</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.fromType && config?.toType && (
          <div className="node-config-preview">
            <span className="config-key">{config.fromType} → {config.toType}</span>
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

export default memo(TransformNode);
