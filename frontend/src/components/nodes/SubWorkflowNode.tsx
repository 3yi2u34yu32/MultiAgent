import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface SubWorkflowNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    workflowId?: string;
    workflowName?: string;
    version?: number;
    inputMapping?: Record<string, string>;
    outputMapping?: Record<string, string>;
    timeout?: number;
  };
  status?: 'default' | 'selected' | 'running';
}

function SubWorkflowNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as SubWorkflowNodeData;
  const { label, color, icon, status, config } = nodeData;

  const inputCount = Object.keys(config?.inputMapping || {}).length;
  const outputCount = Object.keys(config?.outputMapping || {}).length;

  return (
    <div
      className={`custom-node subworkflow-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">子工作流</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {config?.workflowName ? (
          <div className="subworkflow-info">
            <span className="workflow-name">{config.workflowName}</span>
            {config.version && (
              <span className="version-badge">v{config.version}</span>
            )}
          </div>
        ) : (
          <div className="subworkflow-warning">
            <span className="warning-icon">⚠️</span>
            <span>未选择子工作流</span>
          </div>
        )}
        {(inputCount > 0 || outputCount > 0) && (
          <div className="mapping-info">
            {inputCount > 0 && (
              <span className="mapping-item">
                <span className="mapping-icon">→</span>
                {inputCount} 输入
              </span>
            )}
            {outputCount > 0 && (
              <span className="mapping-item">
                <span className="mapping-icon">←</span>
                {outputCount} 输出
              </span>
            )}
          </div>
        )}
        {config?.timeout && (
          <div className="timeout-info">
            <span>超时: {config.timeout}s</span>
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

export default memo(SubWorkflowNode);
