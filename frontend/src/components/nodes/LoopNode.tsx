import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface LoopNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    loopConfig?: {
      loopType: 'for_each' | 'count' | 'while';
      arrayVariable?: string;
      iterationCount?: number;
      whileCondition?: string;
      maxIterations?: number;
      currentItemVariable?: string;
      currentIndexVariable?: string;
      continueOnError?: boolean;
    };
  };
  status?: 'default' | 'selected' | 'running';
}

function LoopNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as LoopNodeData;
  const { label, color, icon, status, config } = nodeData;
  const loopConfig = config?.loopConfig || {
    loopType: 'count',
    iterationCount: 5,
    maxIterations: 100,
  };

  const getLoopDescription = () => {
    switch (loopConfig.loopType) {
      case 'for_each':
        return `遍历 ${loopConfig.arrayVariable || '数组'}`;
      case 'count':
        return `循环 ${loopConfig.iterationCount || 0} 次`;
      case 'while':
        return `条件循环`;
      default:
        return '循环执行';
    }
  };

  return (
    <div
      className={`custom-node loop-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">循环执行</span>
        {status === 'running' && <span className="running-badge">运行中</span>}
      </div>
      <div className="node-body">
        <span className="node-label">{label}</span>
        <div className="loop-indicator">
          <span className="loop-icon">↻</span>
          <span className="loop-desc">{getLoopDescription()}</span>
        </div>
        {loopConfig.maxIterations && (
          <div className="condition-summary">
            <span>最大迭代: {loopConfig.maxIterations}</span>
          </div>
        )}
        {loopConfig.continueOnError && (
          <div className="condition-summary">
            <span>容错模式</span>
          </div>
        )}
      </div>
      <div className="condition-handles">
        <div className="condition-handle-wrapper" style={{ top: '50%' }}>
          <Handle
            type="source"
            position={Position.Right}
            id="loop-body"
            className="handle condition-handle"
            style={{ backgroundColor: color }}
          />
        </div>
      </div>
      {status === 'running' && <div className="running-indicator" />}
    </div>
  );
}

export default memo(LoopNode);
