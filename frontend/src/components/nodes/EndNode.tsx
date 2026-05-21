import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface EndNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    output?: Record<string, unknown>;
  };
  status?: 'default' | 'selected' | 'running';
}

function EndNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as EndNodeData;
  const { label, color, icon, status } = nodeData;

  return (
    <div
      className={`custom-node end-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">结束</span>
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
      </div>
      {status === 'running' && <div className="running-indicator" />}
    </div>
  );
}

export default memo(EndNode);
