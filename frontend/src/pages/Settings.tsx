import { useState, useEffect } from 'react';
import {
  AIProvider,
  fetchProviders,
  createProvider,
  updateProvider,
  deleteProvider,
  testProviderConnection,
} from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';

type ProviderFormData = Omit<AIProvider, 'id' | 'createdAt' | 'updatedAt'>;

function Settings() {
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingProvider, setEditingProvider] = useState<AIProvider | null>(null);
  const [formData, setFormData] = useState<ProviderFormData>({
    name: '',
    type: 'openai',
    baseUrl: '',
    apiKey: '',
    models: [],
    isActive: true,
  });
  const [testStatus, setTestStatus] = useState<{ [key: string]: { loading: boolean; result?: { success: boolean; message: string } } }>({});
  const [error, setError] = useState<string | null>(null);
  const { darkMode, toggleDarkMode } = useTheme();

  useEffect(() => {
    loadProviders();
  }, []);

  async function loadProviders() {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchProviders();
      setProviders(data);
    } catch (err) {
      setError('加载提供商失败');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value,
    }));
  }

  function handleModelsChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const value = e.target.value;
    const models = value.split('\n').map(m => m.trim()).filter(m => m.length > 0);
    setFormData(prev => ({ ...prev, models }));
  }

  function openAddForm() {
    setEditingProvider(null);
    setFormData({
      name: '',
      type: 'openai',
      baseUrl: '',
      apiKey: '',
      models: [],
      isActive: true,
    });
    setShowForm(true);
  }

  function openEditForm(provider: AIProvider) {
    setEditingProvider(provider);
    setFormData({
      name: provider.name,
      type: provider.type,
      baseUrl: provider.baseUrl || '',
      apiKey: provider.apiKey,
      models: provider.models,
      isActive: provider.isActive,
    });
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingProvider(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      if (editingProvider) {
        await updateProvider(editingProvider.id, formData);
      } else {
        await createProvider(formData);
      }
      await loadProviders();
      closeForm();
    } catch (err) {
      setError(editingProvider ? '更新提供商失败' : '添加提供商失败');
      console.error(err);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('确定要删除这个提供商吗？')) return;
    try {
      setError(null);
      await deleteProvider(id);
      await loadProviders();
    } catch (err) {
      setError('删除提供商失败');
      console.error(err);
    }
  }

  async function handleToggleActive(provider: AIProvider) {
    try {
      setError(null);
      await updateProvider(provider.id, { isActive: !provider.isActive });
      await loadProviders();
    } catch (err) {
      setError('更新状态失败');
      console.error(err);
    }
  }

  async function handleTestConnection(id: string) {
    try {
      setTestStatus(prev => ({ ...prev, [id]: { loading: true } }));
      const result = await testProviderConnection(id);
      setTestStatus(prev => ({ ...prev, [id]: { loading: false, result } }));
    } catch (err) {
      setTestStatus(prev => ({
        ...prev,
        [id]: { loading: false, result: { success: false, message: '连接测试失败' } },
      }));
      console.error(err);
    }
  }

  function getProviderTypeName(type: string) {
    const names: Record<string, string> = {
      openai: 'OpenAI',
      anthropic: 'Anthropic',
      azure: 'Azure OpenAI',
      google: 'Google AI',
      custom: '自定义',
    };
    return names[type] || type;
  }

  return (
    <div className={`settings-page ${darkMode ? 'dark' : ''}`}>
      <header>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1>设置</h1>
          <button className="theme-toggle" onClick={toggleDarkMode}>
            {darkMode ? '☀️ 浅色' : '🌙 深色'}模式
          </button>
        </div>
      </header>
      <main>
        <section className="provider-settings">
          <div className="section-header">
            <div>
              <h2>AI 提供商配置</h2>
              <p>配置您的 AI 服务提供商</p>
            </div>
            <button className="btn btn-primary" onClick={openAddForm}>
              添加提供商
            </button>
          </div>

          {error && <div className="error-message">{error}</div>}

          {loading ? (
            <div className="loading">加载中...</div>
          ) : (
            <div className="providers-list">
              {providers.length === 0 ? (
                <div className="empty-state">
                  <p>还没有配置 AI 提供商</p>
                  <button className="btn btn-secondary" onClick={openAddForm}>
                    添加第一个提供商
                  </button>
                </div>
              ) : (
                providers.map(provider => (
                  <div key={provider.id} className={`provider-card ${provider.isActive ? '' : 'inactive'}`}>
                    <div className="provider-header">
                      <div className="provider-info">
                        <h3>{provider.name}</h3>
                        <span className="provider-type">{getProviderTypeName(provider.type)}</span>
                        {!provider.isActive && <span className="status-badge inactive">未启用</span>}
                        {provider.isActive && <span className="status-badge active">已启用</span>}
                      </div>
                      <div className="provider-actions">
                        <button
                          className="btn btn-sm btn-secondary"
                          onClick={() => handleTestConnection(provider.id)}
                          disabled={testStatus[provider.id]?.loading}
                        >
                          {testStatus[provider.id]?.loading ? '测试中...' : '测试连接'}
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() => handleToggleActive(provider)}
                        >
                          {provider.isActive ? '禁用' : '启用'}
                        </button>
                        <button className="btn btn-sm" onClick={() => openEditForm(provider)}>
                          编辑
                        </button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleDelete(provider.id)}>
                          删除
                        </button>
                      </div>
                    </div>
                    {provider.baseUrl && (
                      <div className="provider-detail">
                        <span className="label">Base URL:</span>
                        <span className="value">{provider.baseUrl}</span>
                      </div>
                    )}
                    {provider.models.length > 0 && (
                      <div className="provider-detail">
                        <span className="label">模型:</span>
                        <span className="value">{provider.models.join(', ')}</span>
                      </div>
                    )}
                    {testStatus[provider.id]?.result && (
                      <div className={`test-result ${testStatus[provider.id].result.success ? 'success' : 'error'}`}>
                        {testStatus[provider.id].result.message}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      {showForm && (
        <div className="modal-overlay" onClick={closeForm}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{editingProvider ? '编辑提供商' : '添加提供商'}</h2>
              <button className="close-btn" onClick={closeForm}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label htmlFor="name">名称 *</label>
                <input
                  type="text"
                  id="name"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="type">API 类型 *</label>
                <select
                  id="type"
                  name="type"
                  value={formData.type}
                  onChange={handleInputChange}
                  required
                >
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="azure">Azure OpenAI</option>
                  <option value="google">Google AI</option>
                  <option value="custom">自定义</option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="baseUrl">Base URL</label>
                <input
                  type="url"
                  id="baseUrl"
                  name="baseUrl"
                  value={formData.baseUrl}
                  onChange={handleInputChange}
                  placeholder="https://api.openai.com/v1"
                />
              </div>

              <div className="form-group">
                <label htmlFor="apiKey">API Key *</label>
                <input
                  type="password"
                  id="apiKey"
                  name="apiKey"
                  value={formData.apiKey}
                  onChange={handleInputChange}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="models">模型列表（每行一个）</label>
                <textarea
                  id="models"
                  value={formData.models.join('\n')}
                  onChange={handleModelsChange}
                  placeholder="gpt-4&#10;gpt-3.5-turbo"
                  rows={4}
                />
              </div>

              <div className="form-group checkbox-group">
                <input
                  type="checkbox"
                  id="isActive"
                  name="isActive"
                  checked={formData.isActive}
                  onChange={handleInputChange}
                />
                <label htmlFor="isActive">启用此提供商</label>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={closeForm}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  {editingProvider ? '保存' : '添加'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Settings;
