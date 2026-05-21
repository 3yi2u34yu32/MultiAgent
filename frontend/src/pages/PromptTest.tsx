import { useState, useEffect } from 'react';
import {
  PromptTest as PromptTestType,
  PromptTemplate,
  AIProvider,
  fetchTests,
  fetchTestsByTemplate,
  fetchTemplates,
  fetchProviders,
  runTest,
  runComparison,
  deleteTest,
} from '../lib/api';
import { Link } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';

function PromptTest() {
  const [tests, setTests] = useState<PromptTestType[]>([]);
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const { darkMode, toggleDarkMode } = useTheme();

  // 测试表单状态
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [testName, setTestName] = useState('');
  const [promptContent, setPromptContent] = useState('');
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [selectedModelsForCompare, setSelectedModelsForCompare] = useState<Array<{ providerId: string; model: string }>>([]);
  const [isComparing, setIsComparing] = useState(false);
  const [isRunningSingle, setIsRunningSingle] = useState(false);
  const [compareResults, setCompareResults] = useState<PromptTestType[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      setLoading(true);
      const [testsData, templatesData, providersData] = await Promise.all([
        fetchTests(),
        fetchTemplates(),
        fetchProviders(),
      ]);
      setTests(testsData);
      setTemplates(templatesData);
      setProviders(providersData.filter(p => p.isActive));
    } catch (err) {
      console.error('Failed to load data:', err);
      setError('加载数据失败');
    } finally {
      setLoading(false);
    }
  }

  // 当选择模板时，初始化变量值
  useEffect(() => {
    if (selectedTemplateId) {
      const template = templates.find(t => t.id === selectedTemplateId);
      if (template) {
        setPromptContent(template.content);
        const initialVars: Record<string, string> = {};
        template.variables.forEach(v => {
          if (v.defaultValue !== undefined) {
            initialVars[v.name] = v.type === 'string' 
              ? String(v.defaultValue) 
              : JSON.stringify(v.defaultValue, null, 2);
          }
        });
        setVariableValues(initialVars);
        setTestName(`${template.name} - Test`);
      }
    } else {
      setPromptContent('');
      setVariableValues({});
      setTestName('');
    }
  }, [selectedTemplateId, templates]);

  // 解析变量值
  function parseValue(value: string, type: string) {
    try {
      switch (type) {
        case 'number':
          return parseFloat(value) || 0;
        case 'boolean':
          return value.toLowerCase() === 'true';
        case 'array':
        case 'object':
          return JSON.parse(value);
        default:
          return value;
      }
    } catch {
      return value;
    }
  }

  // 渲染最终的 prompt
  function renderPrompt(): string {
    let result = promptContent;
    const template = templates.find(t => t.id === selectedTemplateId);
    if (template) {
      template.variables.forEach(v => {
        const value = variableValues[v.name] || '';
        const parsedValue = parseValue(value, v.type);
        const replacement = v.type === 'string' 
          ? String(parsedValue) 
          : JSON.stringify(parsedValue, null, 2);
        result = result.split(`{{${v.name}}}`).join(replacement);
      });
    }
    return result;
  }

  // 单个测试
  async function handleRunSingleTest() {
    if (!selectedProviderId || !selectedModel || !testName || !promptContent) {
      setError('请填写所有必填字段');
      return;
    }

    try {
      setIsRunningSingle(true);
      setError(null);

      const template = templates.find(t => t.id === selectedTemplateId);
      const parsedVariables: Record<string, any> = {};
      if (template) {
        template.variables.forEach(v => {
          parsedVariables[v.name] = parseValue(variableValues[v.name] || '', v.type);
        });
      }

      const result = await runTest({
        templateId: selectedTemplateId || undefined,
        name: testName,
        prompt: renderPrompt(),
        variables: parsedVariables,
        providerId: selectedProviderId,
        model: selectedModel,
      });

      setTests([result, ...tests]);
      setCompareResults([result]);
      setShowResults(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '测试失败');
    } finally {
      setIsRunningSingle(false);
    }
  }

  // 对比测试
  async function handleRunComparison() {
    if (selectedModelsForCompare.length === 0 || !testName || !promptContent) {
      setError('请至少选择一个模型进行对比');
      return;
    }

    try {
      setIsComparing(true);
      setError(null);

      const template = templates.find(t => t.id === selectedTemplateId);
      const parsedVariables: Record<string, any> = {};
      if (template) {
        template.variables.forEach(v => {
          parsedVariables[v.name] = parseValue(variableValues[v.name] || '', v.type);
        });
      }

      const results = await runComparison({
        templateId: selectedTemplateId || undefined,
        name: testName,
        prompt: renderPrompt(),
        variables: parsedVariables,
        models: selectedModelsForCompare,
      });

      setTests([...results, ...tests]);
      setCompareResults(results);
      setShowResults(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '对比测试失败');
    } finally {
      setIsComparing(false);
    }
  }

  // 添加对比模型
  function addModelForCompare() {
    if (selectedProviderId && selectedModel) {
      const exists = selectedModelsForCompare.some(
        m => m.providerId === selectedProviderId && m.model === selectedModel
      );
      if (!exists) {
        setSelectedModelsForCompare([
          ...selectedModelsForCompare,
          { providerId: selectedProviderId, model: selectedModel },
        ]);
      }
    }
  }

  // 移除对比模型
  function removeModelForCompare(index: number) {
    setSelectedModelsForCompare(selectedModelsForCompare.filter((_, i) => i !== index));
  }

  // 删除测试记录
  async function handleDeleteTest(id: string) {
    if (!confirm('确定要删除这条测试记录吗？')) return;
    try {
      await deleteTest(id);
      setTests(tests.filter(t => t.id !== id));
    } catch (err) {
      console.error('Failed to delete test:', err);
      setError('删除测试记录失败');
    }
  }

  const selectedProvider = providers.find(p => p.id === selectedProviderId);
  const selectedTemplate = templates.find(t => t.id === selectedTemplateId);

  return (
    <div className={`prompt-test-page ${darkMode ? 'dark' : ''}`}>
      <header>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1>Prompt 测试与对比</h1>
            <p>测试和对比不同模型的输出效果</p>
          </div>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <button className="theme-toggle" onClick={toggleDarkMode}>
              {darkMode ? '☀️ 浅色' : '🌙 深色'}模式
            </button>
            <Link to="/templates" className="btn btn-secondary">
              返回模板
            </Link>
          </div>
        </div>
      </header>

      <main>
        {error && <div className="error-message">{error}</div>}

        <div className="test-section">
          <h2>配置测试</h2>

          <div className="form-group">
            <label>选择模板（可选）</label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
            >
              <option value="">-- 不使用模板 --</option>
              {templates.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="testName">测试名称 *</label>
            <input
              id="testName"
              type="text"
              value={testName}
              onChange={(e) => setTestName(e.target.value)}
              placeholder="例如：我的第一个测试"
            />
          </div>

          {selectedTemplate && selectedTemplate.variables.length > 0 && (
            <div className="variables-section">
              <h3>变量值</h3>
              <div className="variables-input-grid">
                {selectedTemplate.variables.map(v => (
                  <div key={v.name} className="variable-input-group">
                    <label htmlFor={`var-${v.name}`}>
                      {v.name}
                      {v.required ? <span className="required">*</span> : ''}
                      <span className="variable-type">({v.type})</span>
                    </label>
                    {v.type === 'array' || v.type === 'object' ? (
                      <textarea
                        id={`var-${v.name}`}
                        value={variableValues[v.name] || ''}
                        onChange={(e) => setVariableValues({
                          ...variableValues,
                          [v.name]: e.target.value,
                        })}
                        placeholder={`请输入 ${v.type} 格式的 ${v.name}`}
                        rows={4}
                      />
                    ) : (
                      <input
                        type={v.type === 'number' ? 'number' : 'text'}
                        id={`var-${v.name}`}
                        value={variableValues[v.name] || ''}
                        onChange={(e) => setVariableValues({
                          ...variableValues,
                          [v.name]: e.target.value,
                        })}
                        placeholder={`请输入 ${v.name}`}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="promptContent">Prompt 内容 *</label>
            <textarea
              id="promptContent"
              value={promptContent}
              onChange={(e) => setPromptContent(e.target.value)}
              placeholder="输入你的 prompt 内容..."
              rows={8}
            />
          </div>

          <div className="rendered-prompt-section">
            <h3>渲染后的 Prompt</h3>
            <pre>{renderPrompt()}</pre>
          </div>

          <div className="model-selection-section">
            <h3>选择模型</h3>
            <div className="model-selector">
              <div className="form-group">
                <label>AI 提供商</label>
                <select
                  value={selectedProviderId}
                  onChange={(e) => {
                    setSelectedProviderId(e.target.value);
                    setSelectedModel('');
                  }}
                >
                  <option value="">-- 请选择 --</option>
                  {providers.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.type})
                    </option>
                  ))}
                </select>
              </div>

              {selectedProvider && (
                <div className="form-group">
                  <label>模型</label>
                  {selectedProvider.models.length > 0 ? (
                    <select
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                    >
                      <option value="">-- 请选择 --</option>
                      {selectedProvider.models.map(m => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      placeholder="输入模型名称"
                    />
                  )}
                </div>
              )}

              <div className="action-buttons">
                <button
                  className="btn btn-primary"
                  onClick={handleRunSingleTest}
                  disabled={isRunningSingle}
                >
                  {isRunningSingle ? '测试中...' : '运行单个测试'}
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={addModelForCompare}
                  disabled={!selectedProviderId || !selectedModel}
                >
                  添加到对比
                </button>
              </div>
            </div>

            {selectedModelsForCompare.length > 0 && (
              <div className="compare-models-list">
                <h4>对比模型 ({selectedModelsForCompare.length})</h4>
                <div className="models-list">
                  {selectedModelsForCompare.map((m, index) => {
                    const provider = providers.find(p => p.id === m.providerId);
                    return (
                      <div key={index} className="model-item">
                        <span>{provider?.name}: {m.model}</span>
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => removeModelForCompare(index)}
                        >
                          移除
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  className="btn btn-primary"
                  onClick={handleRunComparison}
                  disabled={isComparing}
                >
                  {isComparing ? '对比测试中...' : '运行对比测试'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 测试结果展示 */}
        {showResults && compareResults.length > 0 && (
          <div className="results-section">
            <h2>测试结果</h2>
            <div className="results-grid">
              {compareResults.map((result) => (
                <div key={result.id} className="result-card">
                  <div className="result-header">
                    <h3>{result.model}</h3>
                    <div className="result-stats">
                      {result.duration && (
                        <span>⏱️ {result.duration}ms</span>
                      )}
                      <span>💰 ${result.cost.toFixed(6)}</span>
                      <span>🔢 {result.totalTokens} tokens</span>
                    </div>
                  </div>
                  <div className="result-details">
                    <div className="stat-row">
                      <span>Input:</span>
                      <span>{result.promptTokens} tokens</span>
                    </div>
                    <div className="stat-row">
                      <span>Output:</span>
                      <span>{result.completionTokens} tokens</span>
                    </div>
                  </div>
                  {result.error ? (
                    <div className="test-error">{result.error}</div>
                  ) : (
                    <div className="test-output">
                      <pre>{result.output}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 历史测试记录 */}
        <div className="history-section">
          <h2>测试历史</h2>
          {loading ? (
            <div className="loading">加载中...</div>
          ) : tests.length === 0 ? (
            <div className="empty-state">
              <p>暂无测试记录</p>
            </div>
          ) : (
            <div className="tests-list">
              {tests.map((test) => (
                <div key={test.id} className="test-card">
                  <div className="test-header">
                    <div className="test-info">
                      <h3>{test.name}</h3>
                      <div className="test-meta">
                        <span>📦 {test.model}</span>
                        <span>💰 ${test.cost.toFixed(6)}</span>
                        <span>🔢 {test.totalTokens} tokens</span>
                        {test.duration && <span>⏱️ {test.duration}ms</span>}
                        <span>📅 {new Date(test.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => handleDeleteTest(test.id)}
                    >
                      删除
                    </button>
                  </div>
                  <div className="test-preview">
                    <pre>{test.prompt.substring(0, 200)}{test.prompt.length > 200 ? '...' : ''}</pre>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default PromptTest;
