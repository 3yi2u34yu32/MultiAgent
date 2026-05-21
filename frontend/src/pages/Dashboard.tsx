import { useState, useEffect } from 'react';
import { 
  Execution, 
  fetchExecutions, 
  fetchPerformanceReport, 
  fetchExecutionHistory, 
  PerformanceReport,
  ExecutionHistoryReport,
  fetchCostReport,
  fetchCostOverview,
  CostReport,
  CostOverviewStats
} from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';

type ViewMode = 'overview' | 'performance' | 'history' | 'cost' | 'cost-overview';

function Dashboard() {
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [selectedExecution, setSelectedExecution] = useState<Execution | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('overview');
  const [performanceReport, setPerformanceReport] = useState<PerformanceReport | null>(null);
  const [historyReport, setHistoryReport] = useState<ExecutionHistoryReport | null>(null);
  const [selectedHistoryWorkflow, setSelectedHistoryWorkflow] = useState<string>('');
  const [costReport, setCostReport] = useState<CostReport | null>(null);
  const [costOverview, setCostOverview] = useState<CostOverviewStats | null>(null);
  const [costStartDate, setCostStartDate] = useState<string>('');
  const [costEndDate, setCostEndDate] = useState<string>('');
  const [costWorkflowFilter, setCostWorkflowFilter] = useState<string>('');
  const { darkMode, toggleDarkMode } = useTheme();

  useEffect(() => {
    loadExecutions();
    // Poll for updates every 5 seconds
    const interval = setInterval(loadExecutions, 5000);
    return () => clearInterval(interval);
  }, [statusFilter]);

  async function loadExecutions() {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchExecutions(statusFilter ? { status: statusFilter } : undefined);
      setExecutions(data);
    } catch (err) {
      setError('加载执行记录失败');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  function formatDate(dateString: string) {
    return new Date(dateString).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function formatDuration(startedAt: string | null, completedAt: string | null) {
    if (!startedAt || !completedAt) return '-';
    const duration = new Date(completedAt).getTime() - new Date(startedAt).getTime();
    const seconds = Math.floor(duration / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    if (minutes > 0) {
      return `${minutes}分${remainingSeconds}秒`;
    }
    return `${remainingSeconds}秒`;
  }

  function getStatusBadgeClass(status: string) {
    switch (status) {
      case 'completed':
        return 'status-badge completed';
      case 'failed':
        return 'status-badge failed';
      case 'running':
        return 'status-badge running';
      default:
        return 'status-badge';
    }
  }

  function getStatusText(status: string) {
    switch (status) {
      case 'pending':
        return '等待中';
      case 'running':
        return '运行中';
      case 'completed':
        return '已完成';
      case 'failed':
        return '失败';
      default:
        return status;
    }
  }

  async function handleExport() {
    const content = JSON.stringify(executions, null, 2);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `executions-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadPerformanceReport(executionId: string) {
    try {
      setError(null);
      const report = await fetchPerformanceReport(executionId);
      setPerformanceReport(report);
      setViewMode('performance');
    } catch (err) {
      setError('加载性能报告失败');
      console.error(err);
    }
  }

  async function loadHistoryReport(workflowId: string) {
    try {
      setError(null);
      const report = await fetchExecutionHistory(workflowId);
      setHistoryReport(report);
      setSelectedHistoryWorkflow(workflowId);
      setViewMode('history');
    } catch (err) {
      setError('加载历史执行报告失败');
      console.error(err);
    }
  }

  async function loadCostReport(executionId: string) {
    try {
      setError(null);
      const report = await fetchCostReport(executionId);
      setCostReport(report);
      setViewMode('cost');
    } catch (err) {
      setError('加载成本报告失败');
      console.error(err);
    }
  }

  async function loadCostOverview() {
    try {
      setError(null);
      const params: any = {};
      if (costStartDate) params.startDate = costStartDate;
      if (costEndDate) params.endDate = costEndDate;
      if (costWorkflowFilter) params.workflowId = costWorkflowFilter;
      
      const overview = await fetchCostOverview(Object.keys(params).length > 0 ? params : undefined);
      setCostOverview(overview);
      setViewMode('cost-overview');
    } catch (err) {
      setError('加载成本概览失败');
      console.error(err);
    }
  }

  function formatCost(usd: number): string {
    if (usd < 0.0001) {
      return `$${(usd * 1000000).toFixed(2)} μ`;
    } else if (usd < 0.01) {
      return `$${(usd * 100).toFixed(4)} ¢`;
    } else {
      return `$${usd.toFixed(4)}`;
    }
  }

  const stats = {
    total: executions.length,
    pending: executions.filter(e => e.status === 'pending').length,
    running: executions.filter(e => e.status === 'running').length,
    completed: executions.filter(e => e.status === 'completed').length,
    failed: executions.filter(e => e.status === 'failed').length,
    avgDuration: executions.filter(e => e.startedAt && e.completedAt)
      .reduce((sum, e) => {
        const duration = new Date(e.completedAt!).getTime() - new Date(e.startedAt!).getTime();
        return sum + duration;
      }, 0) / (executions.filter(e => e.startedAt && e.completedAt).length || 1)
  };

  const uniqueWorkflows = Array.from(new Set(executions.map(e => e.workflowId)));

  function formatDurationMs(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    if (minutes > 0) {
      const remainingSeconds = seconds % 60;
      return `${minutes}分${remainingSeconds}秒`;
    }
    if (seconds > 0) {
      return `${seconds}秒`;
    }
    return `${ms}毫秒`;
  }

  return (
    <div className={`dashboard-page ${darkMode ? 'dark' : ''}`}>
      <header>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1>执行监控仪表盘</h1>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button className="theme-toggle" onClick={toggleDarkMode}>
              {darkMode ? '☀️ 浅色' : '🌙 深色'}模式
            </button>
            <button className="btn btn-secondary" onClick={handleExport}>
              📥 导出日志
            </button>
          </div>
        </div>
      </header>

      {/* View Tabs */}
      <div style={{ 
        display: 'flex', 
        gap: '8px', 
        padding: '16px',
        borderBottom: darkMode ? '1px solid #333' : '1px solid #eee'
      }}>
        <button 
          className={`btn ${viewMode === 'overview' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setViewMode('overview')}
        >
          📊 概览
        </button>
        {performanceReport && (
          <button 
            className={`btn ${viewMode === 'performance' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('performance')}
          >
            ⚡ 性能分析
          </button>
        )}
        {historyReport && (
          <button 
            className={`btn ${viewMode === 'history' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('history')}
          >
            📈 历史对比
          </button>
        )}
        {costReport && (
          <button 
            className={`btn ${viewMode === 'cost' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('cost')}
          >
            💰 单次成本
          </button>
        )}
        {costOverview && (
          <button 
            className={`btn ${viewMode === 'cost-overview' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('cost-overview')}
          >
            📉 成本概览
          </button>
        )}
      </div>

      <main>
        {viewMode === 'overview' && (
          <>
            {/* Stats Section */}
            <section className="dashboard-section stats-section">
              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-icon">📊</div>
                  <div className="stat-value">{stats.total}</div>
                  <div className="stat-label">总执行次数</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">⏳</div>
                  <div className="stat-value">{stats.pending}</div>
                  <div className="stat-label">等待中</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">🏃</div>
                  <div className="stat-value">{stats.running}</div>
                  <div className="stat-label">运行中</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">✅</div>
                  <div className="stat-value">{stats.completed}</div>
                  <div className="stat-label">已完成</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">❌</div>
                  <div className="stat-value">{stats.failed}</div>
                  <div className="stat-label">失败</div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">⏱️</div>
                  <div className="stat-value">
                    {stats.avgDuration ? `${Math.floor(stats.avgDuration / 1000)}秒` : '-'}
                  </div>
                  <div className="stat-label">平均耗时</div>
                </div>
              </div>
            </section>

            {/* Quick Actions */}
            <section className="dashboard-section">
              <h3>快速操作</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  className="btn btn-primary"
                  onClick={loadCostOverview}
                >
                  📉 查看成本概览
                </button>
                {uniqueWorkflows.slice(0, 5).map(workflowId => (
                  <button
                    key={workflowId}
                    className="btn btn-secondary"
                    onClick={() => loadHistoryReport(workflowId)}
                  >
                    📈 对比 {workflowId.slice(0, 8)}...
                  </button>
                ))}
              </div>
            </section>

            {/* Filters */}
            <section className="dashboard-section filters-section">
              <div className="filters">
                <div className="filter-group">
                  <label>状态筛选</label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="config-select"
                  >
                    <option value="">全部</option>
                    <option value="pending">等待中</option>
                    <option value="running">运行中</option>
                    <option value="completed">已完成</option>
                    <option value="failed">失败</option>
                  </select>
                </div>
                <div className="filter-group">
                  <button
                    className="btn btn-secondary"
                    onClick={loadExecutions}
                    disabled={loading}
                  >
                    🔄 刷新
                  </button>
                </div>
              </div>
            </section>

            {/* Execution List */}
            <section className="dashboard-section list-section">
              <div className="list-header">
                <h2>执行历史</h2>
              </div>
              {error && <div className="error-message">{error}</div>}
              {loading ? (
                <div className="loading">加载中...</div>
              ) : (
                <div className="executions-list">
                  {executions.length === 0 ? (
                    <div className="empty-state">
                      <p>还没有执行记录</p>
                    </div>
                  ) : (
                    executions.map((execution) => (
                      <div
                        key={execution.id}
                        className="execution-card"
                      >
                        <div className="execution-header">
                          <div className="execution-info">
                            <span className="execution-workflow">
                              {execution.workflow?.name || `工作流 #${execution.workflowId.slice(0, 8)}`}
                            </span>
                            <span className="execution-time">
                              {formatDate(execution.createdAt)}
                            </span>
                          </div>
                          <span className={getStatusBadgeClass(execution.status)}>
                            {getStatusText(execution.status)}
                          </span>
                        </div>
                        <div className="execution-details">
                          <div className="execution-detail">
                            <span className="detail-label">执行ID:</span>
                            <span className="detail-value">{execution.id}</span>
                          </div>
                          <div className="execution-detail">
                            <span className="detail-label">耗时:</span>
                            <span className="detail-value">
                              {formatDuration(execution.startedAt, execution.completedAt)}
                            </span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                          <button 
                            className="btn btn-secondary"
                            onClick={() => setSelectedExecution(execution)}
                          >
                            查看详情
                          </button>
                          {execution.status === 'completed' && (
                            <button 
                              className="btn btn-primary"
                              onClick={() => loadPerformanceReport(execution.id)}
                            >
                              ⚡ 性能分析
                            </button>
                          )}
                          {execution.status === 'completed' && (
                            <button 
                              className="btn btn-secondary"
                              onClick={() => loadCostReport(execution.id)}
                            >
                              💰 成本分析
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {/* Performance Analysis View */}
        {viewMode === 'performance' && performanceReport && (
          <section className="dashboard-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2>性能分析报告</h2>
              <button className="btn btn-secondary" onClick={() => setViewMode('overview')}>
                ← 返回概览
              </button>
            </div>

            {/* Performance Stats */}
            <div className="stats-grid" style={{ marginBottom: '24px' }}>
              <div className="stat-card">
                <div className="stat-icon">⏱️</div>
                <div className="stat-value">{formatDurationMs(performanceReport.totalDuration)}</div>
                <div className="stat-label">总执行时间</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📦</div>
                <div className="stat-value">{performanceReport.totalNodes}</div>
                <div className="stat-label">总节点数</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div className="stat-value">{performanceReport.completedNodes}</div>
                <div className="stat-label">完成节点</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">❌</div>
                <div className="stat-value">{performanceReport.failedNodes}</div>
                <div className="stat-label">失败节点</div>
              </div>
            </div>

            {/* Slow Nodes */}
            {performanceReport.slowNodes.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <h3 style={{ color: darkMode ? '#ff6b6b' : '#d63031' }}>
                  🐢 慢节点识别（耗时超过平均1.5倍）
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {performanceReport.slowNodes.map((node, idx) => (
                    <div 
                      key={idx}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        background: darkMode ? '#2d2d2d' : '#fff3cd',
                        border: darkMode ? '1px solid #444' : '1px solid #ffeaa7'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span><strong>节点:</strong> {node.nodeId}</span>
                        <span style={{ color: darkMode ? '#ffa502' : '#e17055' }}>
                          <strong>耗时:</strong> {formatDurationMs(node.duration || 0)}
                        </span>
                      </div>
                      {node.error && <div style={{ marginTop: '8px', color: '#ff6b6b' }}>错误: {node.error}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Failed Nodes */}
            {performanceReport.failedNodesList.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <h3 style={{ color: darkMode ? '#ff6b6b' : '#d63031' }}>
                  ❌ 失败节点
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {performanceReport.failedNodesList.map((node, idx) => (
                    <div 
                      key={idx}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        background: darkMode ? '#3d2d2d' : '#ffebee',
                        border: darkMode ? '1px solid #553333' : '1px solid #ffcdd2'
                      }}
                    >
                      <div><strong>节点:</strong> {node.nodeId}</div>
                      <div style={{ color: '#ff6b6b', marginTop: '4px' }}><strong>错误:</strong> {node.error}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* High Retry Nodes */}
            {performanceReport.highRetryNodes.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <h3 style={{ color: darkMode ? '#ffd43b' : '#f39c12' }}>
                  🔄 重试节点
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {performanceReport.highRetryNodes.map((node, idx) => (
                    <div 
                      key={idx}
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        background: darkMode ? '#3d3d2d' : '#fff8e1',
                        border: darkMode ? '1px solid #555533' : '1px solid #ffe0b2'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span><strong>节点:</strong> {node.nodeId}</span>
                        <span><strong>重试次数:</strong> {node.retryCount}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* All Node Stats */}
            <div>
              <h3>📋 所有节点执行详情</h3>
              <div style={{ 
                maxHeight: '400px', 
                overflowY: 'auto',
                border: darkMode ? '1px solid #333' : '1px solid #eee',
                borderRadius: '8px'
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                    <tr>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>节点</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>状态</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>耗时</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>重试</th>
                    </tr>
                  </thead>
                  <tbody>
                    {performanceReport.nodeStats.map((node, idx) => (
                      <tr 
                        key={idx}
                        style={{ 
                          background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                        }}
                      >
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {node.nodeId}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          <span className={
                            node.status === 'completed' ? 'status-badge completed' :
                            node.status === 'failed' ? 'status-badge failed' : 'status-badge'
                          }>
                            {node.status}
                          </span>
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {node.duration ? formatDurationMs(node.duration) : '-'}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {node.retryCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* History Comparison View */}
        {viewMode === 'history' && historyReport && (
          <section className="dashboard-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2>历史执行对比</h2>
              <button className="btn btn-secondary" onClick={() => setViewMode('overview')}>
                ← 返回概览
              </button>
            </div>

            {/* Trend Info */}
            <div style={{ 
              marginBottom: '24px', 
              padding: '16px', 
              borderRadius: '8px',
              background: historyReport.avgDurationTrend > 0 
                ? (darkMode ? '#3d2d2d' : '#ffebee') 
                : historyReport.avgDurationTrend < 0 
                  ? (darkMode ? '#2d3d2d' : '#e8f5e9')
                  : (darkMode ? '#2d2d2d' : '#f5f5f5')
            }}>
              <h3>📈 性能趋势</h3>
              <p>
                {historyReport.avgDurationTrend > 0 
                  ? `⚠️ 执行有变慢趋势，平均每次执行增加 ${Math.abs(historyReport.avgDurationTrend).toFixed(2)} 秒`
                  : historyReport.avgDurationTrend < 0
                    ? `✅ 执行有变快趋势，平均每次执行减少 ${Math.abs(historyReport.avgDurationTrend).toFixed(2)} 秒`
                    : '📊 性能趋势稳定'
                }
              </p>
            </div>

            {/* History Stats */}
            <div className="stats-grid" style={{ marginBottom: '24px' }}>
              <div className="stat-card">
                <div className="stat-icon">📊</div>
                <div className="stat-value">{historyReport.executionsCount}</div>
                <div className="stat-label">历史执行次数</div>
              </div>
            </div>

            {/* History List */}
            <div>
              <h3>📋 历史执行记录</h3>
              <div style={{ 
                maxHeight: '500px', 
                overflowY: 'auto',
                border: darkMode ? '1px solid #333' : '1px solid #eee',
                borderRadius: '8px'
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                    <tr>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>执行ID</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>状态</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>总耗时</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>完成节点</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>失败节点</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>平均节点耗时</th>
                      <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyReport.historyStats.map((stat, idx) => (
                      <tr 
                        key={idx}
                        style={{ 
                          background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                        }}
                      >
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {stat.executionId.slice(0, 12)}...
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          <span className={
                            stat.status === 'completed' ? 'status-badge completed' :
                            stat.status === 'failed' ? 'status-badge failed' :
                            stat.status === 'running' ? 'status-badge running' : 'status-badge'
                          }>
                            {stat.status}
                          </span>
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {formatDurationMs(stat.totalDuration)}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {stat.completedNodes}/{stat.totalNodes}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {stat.failedNodes}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {formatDurationMs(stat.avgNodeDuration)}
                        </td>
                        <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                          {stat.status === 'completed' && (
                            <button 
                              className="btn btn-secondary"
                              onClick={() => loadPerformanceReport(stat.executionId)}
                            >
                              ⚡ 分析
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Cost Report View */}
        {viewMode === 'cost' && costReport && (
          <section className="dashboard-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2>💰 成本分析报告</h2>
              <button className="btn btn-secondary" onClick={() => setViewMode('overview')}>
                ← 返回概览
              </button>
            </div>

            {/* Cost Summary */}
            <div className="stats-grid" style={{ marginBottom: '24px' }}>
              <div className="stat-card">
                <div className="stat-icon">💰</div>
                <div className="stat-value">{formatCost(costReport.totalCost)}</div>
                <div className="stat-label">总成本</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🔤</div>
                <div className="stat-value">{costReport.totalPromptTokens.toLocaleString()}</div>
                <div className="stat-label">输入Tokens</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📝</div>
                <div className="stat-value">{costReport.totalCompletionTokens.toLocaleString()}</div>
                <div className="stat-label">输出Tokens</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📊</div>
                <div className="stat-value">{costReport.totalTokens.toLocaleString()}</div>
                <div className="stat-label">总Tokens</div>
              </div>
            </div>

            {/* Model Stats */}
            {costReport.modelStats.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <h3>🤖 按模型统计</h3>
                <div style={{ 
                  maxHeight: '300px', 
                  overflowY: 'auto',
                  border: darkMode ? '1px solid #333' : '1px solid #eee',
                  borderRadius: '8px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                      <tr>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>模型</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>调用次数</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输入Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输出Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>成本</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costReport.modelStats.map((stat, idx) => (
                        <tr 
                          key={idx}
                          style={{ 
                            background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                          }}
                        >
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.model}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.count}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.promptTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.completionTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {formatCost(stat.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Node Executions */}
            {costReport.nodeExecutions.length > 0 && (
              <div>
                <h3>📋 节点执行详情</h3>
                <div style={{ 
                  maxHeight: '400px', 
                  overflowY: 'auto',
                  border: darkMode ? '1px solid #333' : '1px solid #eee',
                  borderRadius: '8px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                      <tr>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>节点</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>模型</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输入Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输出Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>成本</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>耗时</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costReport.nodeExecutions.map((node, idx) => (
                        <tr 
                          key={idx}
                          style={{ 
                            background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                          }}
                        >
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {node.nodeId}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {node.model}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {node.promptTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {node.completionTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {formatCost(node.cost)}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {node.duration ? formatDurationMs(node.duration) : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Cost Overview View */}
        {viewMode === 'cost-overview' && costOverview && (
          <section className="dashboard-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2>📉 成本概览</h2>
              <button className="btn btn-secondary" onClick={() => setViewMode('overview')}>
                ← 返回概览
              </button>
            </div>

            {/* Filters */}
            <div style={{ marginBottom: '24px', padding: '16px', borderRadius: '8px', background: darkMode ? '#2d2d2d' : '#f5f5f5' }}>
              <h3 style={{ marginBottom: '12px' }}>筛选条件</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '4px' }}>开始日期</label>
                  <input
                    type="date"
                    value={costStartDate}
                    onChange={(e) => setCostStartDate(e.target.value)}
                    className="config-select"
                    style={{ padding: '8px', borderRadius: '4px', border: darkMode ? '1px solid #444' : '1px solid #ddd', background: darkMode ? '#1a1a1a' : 'white', color: darkMode ? 'white' : 'black' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '4px' }}>结束日期</label>
                  <input
                    type="date"
                    value={costEndDate}
                    onChange={(e) => setCostEndDate(e.target.value)}
                    className="config-select"
                    style={{ padding: '8px', borderRadius: '4px', border: darkMode ? '1px solid #444' : '1px solid #ddd', background: darkMode ? '#1a1a1a' : 'white', color: darkMode ? 'white' : 'black' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '4px' }}>工作流</label>
                  <select
                    value={costWorkflowFilter}
                    onChange={(e) => setCostWorkflowFilter(e.target.value)}
                    className="config-select"
                  >
                    <option value="">全部</option>
                    {uniqueWorkflows.map(workflowId => (
                      <option key={workflowId} value={workflowId}>{workflowId.slice(0, 8)}...</option>
                    ))}
                  </select>
                </div>
                <div style={{ alignSelf: 'flex-end' }}>
                  <button className="btn btn-primary" onClick={loadCostOverview}>
                    🔄 刷新
                  </button>
                </div>
              </div>
            </div>

            {/* Summary Stats */}
            <div className="stats-grid" style={{ marginBottom: '24px' }}>
              <div className="stat-card">
                <div className="stat-icon">💰</div>
                <div className="stat-value">{formatCost(costOverview.totalCost)}</div>
                <div className="stat-label">总成本</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🔤</div>
                <div className="stat-value">{costOverview.totalPromptTokens.toLocaleString()}</div>
                <div className="stat-label">总输入Tokens</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📝</div>
                <div className="stat-value">{costOverview.totalCompletionTokens.toLocaleString()}</div>
                <div className="stat-label">总输出Tokens</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🤖</div>
                <div className="stat-value">{costOverview.totalLLMCalls}</div>
                <div className="stat-label">总LLM调用</div>
              </div>
            </div>

            {/* Model Stats */}
            {costOverview.modelStats.length > 0 && (
              <div style={{ marginBottom: '24px' }}>
                <h3>🤖 按模型统计</h3>
                <div style={{ 
                  maxHeight: '300px', 
                  overflowY: 'auto',
                  border: darkMode ? '1px solid #333' : '1px solid #eee',
                  borderRadius: '8px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                      <tr>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>模型</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>调用次数</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输入Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输出Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>成本</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costOverview.modelStats.map((stat, idx) => (
                        <tr 
                          key={idx}
                          style={{ 
                            background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                          }}
                        >
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.model}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.count}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.promptTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.completionTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {formatCost(stat.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Workflow Stats */}
            {costOverview.workflowStats.length > 0 && (
              <div>
                <h3>📦 按工作流统计</h3>
                <div style={{ 
                  maxHeight: '300px', 
                  overflowY: 'auto',
                  border: darkMode ? '1px solid #333' : '1px solid #eee',
                  borderRadius: '8px'
                }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead style={{ position: 'sticky', top: 0, background: darkMode ? '#1a1a1a' : '#f5f5f5' }}>
                      <tr>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>工作流</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>调用次数</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输入Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>输出Tokens</th>
                        <th style={{ padding: '12px', textAlign: 'left', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>成本</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costOverview.workflowStats.map((stat, idx) => (
                        <tr 
                          key={idx}
                          style={{ 
                            background: idx % 2 === 0 ? (darkMode ? '#1e1e1e' : '#fafafa') : 'transparent'
                          }}
                        >
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.workflowName}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.count}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.promptTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {stat.completionTokens.toLocaleString()}
                          </td>
                          <td style={{ padding: '12px', borderBottom: darkMode ? '1px solid #333' : '1px solid #eee' }}>
                            {formatCost(stat.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Execution Detail Modal */}
      {selectedExecution && (
        <div className="modal-overlay" onClick={() => setSelectedExecution(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>执行详情</h2>
              <button className="close-btn" onClick={() => setSelectedExecution(null)}>×</button>
            </div>
            <div className="modal-content">
              <div className="detail-section">
                <h3>基本信息</h3>
                <div className="detail-row">
                  <span className="detail-label">执行ID:</span>
                  <span className="detail-value">{selectedExecution.id}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">工作流:</span>
                  <span className="detail-value">
                    {selectedExecution.workflow?.name || selectedExecution.workflowId}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">状态:</span>
                  <span className={getStatusBadgeClass(selectedExecution.status)}>
                    {getStatusText(selectedExecution.status)}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">开始时间:</span>
                  <span className="detail-value">
                    {selectedExecution.startedAt ? formatDate(selectedExecution.startedAt) : '-'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">完成时间:</span>
                  <span className="detail-value">
                    {selectedExecution.completedAt ? formatDate(selectedExecution.completedAt) : '-'}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">耗时:</span>
                  <span className="detail-value">
                    {formatDuration(selectedExecution.startedAt, selectedExecution.completedAt)}
                  </span>
                </div>
              </div>

              {selectedExecution.error && (
                <div className="detail-section">
                  <h3>错误信息</h3>
                  <div className="error-box">
                    <p>{selectedExecution.error}</p>
                  </div>
                </div>
              )}

              <div className="detail-section">
                <h3>输入</h3>
                <pre className="code-block">
                  {JSON.stringify(selectedExecution.input, null, 2)}
                </pre>
              </div>

              {selectedExecution.output && (
                <div className="detail-section">
                  <h3>输出</h3>
                  <pre className="code-block">
                    {JSON.stringify(selectedExecution.output, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Dashboard;
