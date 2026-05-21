import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface JsonNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    operation?: 'parse' | 'stringify' | 'get' | 'set' | 'delete';
    jsonPath?: string;
    defaultValue?: string;
  };
  status?: 'default' | 'selected' | 'running';
}

function JsonNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as JsonNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node json-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">JSON</span>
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
        {config?.jsonPath && (
          <div className="node-config-preview">
            <span className="config-key">路径:</span>
            <span className="config-value">{config.jsonPath}</span>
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

export default memo(JsonNode);
