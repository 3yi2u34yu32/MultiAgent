import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface ScheduleNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    cronExpression?: string;
    timezone?: string;
    input?: Record<string, unknown>;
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

function ScheduleNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as ScheduleNodeData;
  const { label, color, icon, status } = nodeData;

  return (
    <div
      className={`custom-node schedule-node ${selected ? 'selected' : ''} ${status || ''}`}
      style={{ borderColor: color }}
    >
      <div className="node-header" style={{ backgroundColor: color }}>
        <span className="node-icon">{icon}</span>
        <span className="node-type">定时触发</span>
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {nodeData.config?.cronExpression && (
          <div className="node-params">
            <div className="param-item">
              <span className="param-name">Cron</span>
              <span className="param-type">{nodeData.config.cronExpression}</span>
            </div>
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

export default memo(ScheduleNode);
