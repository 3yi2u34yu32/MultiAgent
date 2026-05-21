import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface StartNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    parameters?: Array<{ name: string; type: string; required: boolean; description?: string }>;
  };
  status?: 'default' | 'selected' | 'running';
}

function StartNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as StartNodeData;
  const { label, color, icon, status } = nodeData;

  return (
    <div
      className={`custom-node start-node ${selected ? 'selected' : ''} ${status || ''}`}
      style={{ borderColor: color }}
    >
      <div className="node-header" style={{ backgroundColor: color }}>
        <span className="node-icon">{icon}</span>
        <span className="node-type">开始</span>
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {nodeData.config?.parameters && nodeData.config.parameters.length > 0 && (
          <div className="node-params">
            {nodeData.config.parameters.map((param, index) => (
              <div key={index} className="param-item">
                <span className="param-name">{param.name}</span>
                <span className="param-type">{param.type}</span>
              </div>
            ))}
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

export default memo(StartNode);
