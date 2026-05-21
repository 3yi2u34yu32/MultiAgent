import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface HttpNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    url?: string;
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: string;
    body?: string;
    timeout?: number;
  };
  status?: 'default' | 'selected' | 'running';
}

function HttpNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as HttpNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node http-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">HTTP</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.method && (
          <div className="node-config-preview">
            <span className="config-key">方法:</span>
            <span className="config-value">{config.method}</span>
          </div>
        )}
        {config?.url && (
          <div className="node-config-preview">
            <span className="config-key">URL:</span>
            <span className="config-value" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '150px' }}>
              {config.url}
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

export default memo(HttpNode);
