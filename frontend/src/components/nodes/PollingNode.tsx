import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface PollingNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    url?: string;
    method?: 'GET' | 'POST';
    interval?: number;
    headers?: Record<string, string>;
    condition?: string;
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

function PollingNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as PollingNodeData;
  const { label, color, icon, status } = nodeData;

  return (
    <div
      className={`custom-node polling-node ${selected ? 'selected' : ''} ${status || ''}`}
      style={{ borderColor: color }}
    >
      <div className="node-header" style={{ backgroundColor: color }}>
        <span className="node-icon">{icon}</span>
        <span className="node-type">HTTP轮询</span>
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {nodeData.config?.url && (
          <div className="node-params">
            <div className="param-item">
              <span className="param-name">URL</span>
              <span className="param-type">{nodeData.config.url.substring(0, 20)}...</span>
            </div>
            {nodeData.config.interval && (
              <div className="param-item">
                <span className="param-name">间隔</span>
                <span className="param-type">{nodeData.config.interval}s</span>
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

export default memo(PollingNode);
