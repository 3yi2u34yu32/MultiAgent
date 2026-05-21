import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface ParallelBranch {
  id: string;
  label: string;
}

interface ParallelNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    branches?: ParallelBranch[];
    timeout?: number;
    continueOnError?: boolean;
  };
  status?: 'default' | 'selected' | 'running';
}

function ParallelNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as ParallelNodeData;
  const { label, color, icon, status, config } = nodeData;
  const branches = config?.branches || [{ id: 'branch-1', label: '分支 1' }, { id: 'branch-2', label: '分支 2' }];

  return (
    <div
      className={`custom-node parallel-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">并行执行</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        <div className="parallel-branches-indicator">
          <span className="parallel-icon">⏝</span>
          <span className="branch-count">{branches.length} 个分支</span>
        </div>
        {branches.length > 0 && (
          <div className="condition-branches">
            {branches.map((branch) => (
              <div key={branch.id} className="branch-item parallel-branch">
                <span className="branch-handle-dot" style={{ backgroundColor: color }} />
                <span className="branch-label">{branch.label}</span>
              </div>
            ))}
          </div>
        )}
        {(config?.timeout || config?.continueOnError) && (
          <div className="condition-summary">
            {config.timeout && <span>超时: {config.timeout}s</span>}
            {config.continueOnError && <span>容错</span>}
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

export default memo(ParallelNode);
