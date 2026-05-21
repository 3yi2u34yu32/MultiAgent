import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface ConditionBranch {
  id: string;
  label: string;
  variable?: string;
  operator?: string;
  value?: string;
}

interface ConditionNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    branches?: ConditionBranch[];
    defaultBranch?: string;
  };
  status?: 'default' | 'selected' | 'running';
}

function ConditionNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as ConditionNodeData;
  const { label, color, icon, status, config } = nodeData;
  const branches = config?.branches || [{ id: 'true', label: '是' }, { id: 'false', label: '否' }];

  return (
    <div
      className={`custom-node condition-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">条件分支</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        {branches.length > 0 && (
          <div className="condition-branches">
            {branches.map((branch, index) => (
              <div key={branch.id} className="branch-item">
                <span className="branch-handle-dot" style={{ backgroundColor: color }} />
                <span className="branch-label">{branch.label}</span>
              </div>
            ))}
          </div>
        )}
        {config?.variable && (
          <div className="condition-summary">
            {config.variable} {config.operator} {config.value}
          </div>
        )}
      </div>
      <div className="condition-handles">
        {branches.map((branch, index) => (
          <div
            key={branch.id}
            className="condition-handle-wrapper"
            style={{ top: `${40 + (index + 1) * (60 / (branches.length + 1))}%` }}
          >
            <Handle
              type="source"
              position={Position.Right}
              id={branch.id}
              className="handle condition-handle"
              style={{ backgroundColor: color }}
            />
          </div>
        ))}
      </div>
      {status === 'running' && <div className="running-indicator" />}
    </div>
  );
}

export default memo(ConditionNode);
