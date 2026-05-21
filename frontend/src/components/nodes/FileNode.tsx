import { memo } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';

interface FileNodeData {
  label: string;
  color: string;
  icon: string;
  config: {
    operation?: 'read' | 'write' | 'append' | 'delete';
    filePath?: string;
    content?: string;
    encoding?: string;
  };
  status?: 'default' | 'selected' | 'running';
}

function FileNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as FileNodeData;
  const { label, color, icon, status, config } = nodeData;

  return (
    <div
      className={`custom-node file-node ${selected ? 'selected' : ''} ${status || ''}`}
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
        <span className="node-type">文件</span>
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
        {config?.filePath && (
          <div className="node-config-preview">
            <span className="config-key">路径:</span>
            <span className="config-value" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '150px' }}>
              {config.filePath}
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

export default memo(FileNode);
