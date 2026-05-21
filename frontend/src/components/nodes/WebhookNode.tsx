import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface WebhookNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    path?: string;
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    secret?: string;
    inputMapping?: Record<string, string>;
    timeoutConfig?: { timeout?: number };
    retryConfig?: {
      maxRetries?: number;
      initialDelay?: number;
      maxDelay?: number;
      backoffMultiplier?: number;
      retryableErrors?: string[];
    };
  };
  status?: 'default' | 'selected' | 'running';
}

function WebhookNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as WebhookNodeData;
  const { label, color, icon, status } = nodeData;

  return (
    <div
      className={`custom-node webhook-node ${selected ? 'selected' : ''} ${status || ''}`}
      style={{ borderColor: color }}
    >
      <div className="node-header" style={{ backgroundColor: color }}>
        <span className="node-icon">{icon}</span>
        <span className="node-type">Webhook</span>
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {nodeData.config?.path && (
          <div className="node-params">
            <div className="param-item">
              <span className="param-name">路径</span>
              <span className="param-type">{nodeData.config.path}</span>
            </div>
            {nodeData.config.method && (
              <div className="param-item">
                <span className="param-name">方法</span>
                <span className="param-type">{nodeData.config.method}</span>
              </div>
            )}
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

export default memo(WebhookNode);
