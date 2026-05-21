import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  PromptTemplate,
  AIProvider,
  fetchTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  fetchProviders,
  testPromptTemplate,
  fetchWorkflows,
  publishWorkflow,
  fetchWorkflowVersions,
  rollbackWorkflow,
  SubWorkflow,
  fetchTemplateVersions,
  rollbackTemplate,
  fetchTemplateStats,
  TemplateStats,
  exportTemplate,
  importTemplate,
} from '../lib/api';
import { useTheme } from '../contexts/ThemeContext';

type TemplateFormData = Omit<PromptTemplate, 'id' | 'createdAt' | 'updatedAt' | 'version'>;

type VariableFormData = {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  required: boolean;
  defaultValue: string;
};

interface Workflow {
  id: string;
  name: string;
  description?: string;
  definition?: string;
  status: string;
  isSubWorkflow: boolean;
  inputParams: string;
  outputParams: string;
  version: number;
  parentId?: string;
  createdAt: string;
  updatedAt: string;
}

function Templates() {
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<PromptTemplate | null>(null);
  const [formData, setFormData] = useState<TemplateFormData>({
    name: '',
    description: '',
    content: '',
    variables: [],
  });
  const [showPreview, setShowPreview] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState<PromptTemplate | null>(null);
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'templates' | 'workflows' | 'stats'>('templates');
  const [workflowVersions, setWorkflowVersions] = useState<SubWorkflow[]>([]);
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [selectedWorkflowForVersions, setSelectedWorkflowForVersions] = useState<Workflow | null>(null);
  const [templateVersions, setTemplateVersions] = useState<PromptTemplate[]>([]);
  const [showTemplateVersionsModal, setShowTemplateVersionsModal] = useState(false);
  const [selectedTemplateForVersions, setSelectedTemplateForVersions] = useState<PromptTemplate | null>(null);
  const [templateStats, setTemplateStats] = useState<TemplateStats[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const { darkMode, toggleDarkMode } = useTheme();

  useEffect(() => {
    loadTemplates();
    loadProviders();
    loadWorkflows();
    loadStats();
  }, []);

  async function loadTemplates() {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchTemplates();
      setTemplates(data);
    } catch (err) {
      setError('加载模板失败');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function loadStats() {
    try {
      const data = await fetchTemplateStats();
      setTemplateStats(data);
    } catch (err) {
      console.error('加载统计失败', err);
    }
  }

  async function loadTemplateVersions(template: PromptTemplate) {
    try {
      setSelectedTemplateForVersions(template);
      const versions = await fetchTemplateVersions(template.id);
      setTemplateVersions(versions);
      setShowTemplateVersionsModal(true);
    } catch (err) {
      console.error('加载版本失败', err);
      setError('加载版本历史失败');
    }
  }

  async function handleTemplateRollback(templateId: string, version: number) {
    if (!confirm(`确定要回滚到 v${version} 吗？`)) return;
    try {
      setError(null);
      await rollbackTemplate(templateId, version);
      await loadTemplates();
      await loadStats();
      setShowTemplateVersionsModal(false);
      alert('回滚成功！');
    } catch (err) {
      console.error('回滚失败', err);
      setError(err instanceof Error ? err.message : '回滚失败');
    }
  }

  async function handleExport(template: PromptTemplate) {
    try {
      await exportTemplate(template.id);
    } catch (err) {
      console.error('导出失败', err);
      setError('导出失败');
    }
  }

  async function handleImport() {
    if (!importFile) return;
    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const content = e.target?.result as string;
          const data = JSON.parse(content);
          await importTemplate(data);
          await loadTemplates();
          await loadStats();
          setShowImportModal(false);
          setImportFile(null);
          alert('导入成功！');
        } catch (err) {
          console.error('导入失败', err);
          setError('导入失败，请检查文件格式');
        }
      };
      reader.readAsText(importFile);
    } catch (err) {
      console.error('读取文件失败', err);
      setError('读取文件失败');
    }
  }

  async function loadWorkflows() {
    try {
      const data = await fetchWorkflows();
      setWorkflows(data);
    } catch (err) {
      console.error('加载工作流失败', err);
    }
  }

  async function loadVersions(workflow: Workflow) {
    try {
      setSelectedWorkflowForVersions(workflow);
      const versions = await fetchWorkflowVersions(workflow.id);
      setWorkflowVersions(versions);
      setShowVersionsModal(true);
    } catch (err) {
      console.error('加载版本失败', err);
      setError('加载版本历史失败');
    }
  }

  async function handlePublishWorkflow(workflow: Workflow) {
    try {
      setError(null);
      await publishWorkflow(workflow.id);
      await loadWorkflows();
      alert('工作流发布成功！可以在编辑器中使用子工作流节点调用它。');
    } catch (err) {
      console.error('发布失败', err);
      setError(err instanceof Error ? err.message : '发布失败');
    }
  }

  async function handleRollback(workflowId: string, version: number) {
    if (!confirm(`确定要回滚到 v${version} 吗？`)) return;
    try {
      setError(null);
      await rollbackWorkflow(workflowId, version);
      await loadWorkflows();
      setShowVersionsModal(false);
      alert('回滚成功！');
    } catch (err) {
      console.error('回滚失败', err);
      setError(err instanceof Error ? err.message : '回滚失败');
    }
  }

  async function loadProviders() {
    try {
      const data = await fetchProviders();
      setProviders(data);
    } catch (err) {
      console.error('加载 AI 提供商失败', err);
    }
  }

  function openPreview(template: PromptTemplate) {
    setPreviewTemplate(template);
    setShowPreview(true);
  }

  function closePreview() {
    setShowPreview(false);
    setPreviewTemplate(null);
  }

  const filteredTemplates = templates.filter(template =>
    template.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (template.description?.toLowerCase().includes(searchQuery.toLowerCase())) ||
    template.content.toLowerCase().includes(searchQuery.toLowerCase())
  );

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  }

  function handleVariablesChange(variables: VariableFormData[]) {
    setFormData(prev => ({
      ...prev,
      variables: variables.map(v => ({
        name: v.name,
        type: v.type,
        required: v.required,
        defaultValue: v.defaultValue ? parseDefaultValue(v.defaultValue, v.type) : undefined,
      })),
    }));
  }

  function parseDefaultValue(value: string, type: string) {
    try {
      switch (type) {
        case 'number':
          return parseFloat(value);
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

  function formatDefaultValue(value: unknown, type: string) {
    if (value === undefined || value === null) return '';
    if (type === 'array' || type === 'object') {
      return JSON.stringify(value, null, 2);
    }
    return String(value);
  }

  function extractVariablesFromContent(content: string): string[] {
    const regex = /\{\{(\w+)\}\}/g;
    const variables: string[] = [];
    let match;
    while ((match = regex.exec(content)) !== null) {
      if (!variables.includes(match[1])) {
        variables.push(match[1]);
      }
    }
    return variables;
  }

  function openAddForm() {
    setEditingTemplate(null);
    setFormData({
      name: '',
      description: '',
      content: '',
      variables: [],
    });
    setShowForm(true);
  }

  function openEditForm(template: PromptTemplate) {
    setEditingTemplate(template);
    setFormData({
      name: template.name,
      description: template.description || '',
      content: template.content,
      variables: template.variables,
    });
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingTemplate(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      if (editingTemplate) {
        await updateTemplate(editingTemplate.id, formData);
      } else {
        await createTemplate(formData);
      }
      await loadTemplates();
      closeForm();
    } catch (err) {
      setError(editingTemplate ? '更新模板失败' : '添加模板失败');
      console.error(err);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('确定要删除这个模板吗？')) return;
    try {
      setError(null);
      await deleteTemplate(id);
      await loadTemplates();
    } catch (err) {
      setError('删除模板失败');
      console.error(err);
    }
  }

  function formatDate(dateString: string) {
    return new Date(dateString).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  return (
    <div className={`templates-page ${darkMode ? 'dark' : ''}`}>
      <header>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1>Prompt 模板 & 工作流管理</h1>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Link to="/prompt-test" className="btn btn-secondary">
              🧪 Prompt 测试
            </Link>
            <button className="theme-toggle" onClick={toggleDarkMode}>
              {darkMode ? '☀️ 浅色' : '🌙 深色'}模式
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="tabs">
          <button
            className={`tab ${activeTab === 'templates' ? 'active' : ''}`}
            onClick={() => setActiveTab('templates')}
          >
            Prompt 模板
          </button>
          <button
            className={`tab ${activeTab === 'workflows' ? 'active' : ''}`}
            onClick={() => setActiveTab('workflows')}
          >
            工作流管理
          </button>
          <button
            className={`tab ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            使用统计
          </button>
        </div>

        {activeTab === 'templates' && (
          <section className="templates-section">
            <div className="section-header">
              <div>
                <h2>模板列表</h2>
                <p>创建和管理可复用的 Prompt 模板</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button className="btn btn-secondary" onClick={() => setShowImportModal(true)}>
                  📥 导入
                </button>
                <button className="btn btn-primary" onClick={openAddForm}>
                  创建模板
                </button>
              </div>
            </div>

            <div className="search-bar">
              <input
                type="text"
                placeholder="搜索模板..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {error && <div className="error-message">{error}</div>}

            {loading ? (
              <div className="loading">加载中...</div>
            ) : (
              <div className="templates-list">
                {filteredTemplates.length === 0 ? (
                  <div className="empty-state">
                    <p>{searchQuery ? '没有找到匹配的模板' : '还没有创建任何模板'}</p>
                    {!searchQuery && (
                      <button className="btn btn-secondary" onClick={openAddForm}>
                        创建第一个模板
                      </button>
                    )}
                  </div>
                ) : (
                  filteredTemplates.map(template => (
                    <div key={template.id} className="template-card">
                      <div className="template-header">
                        <div className="template-info">
                          <h3>{template.name}</h3>
                          {template.description && <p className="template-description">{template.description}</p>}
                          <div className="template-meta">
                            <span>v{template.version}</span>
                            <span>更新于 {formatDate(template.updatedAt)}</span>
                            <span>使用 {template.usageCount} 次</span>
                            {template.variables.length > 0 && (
                              <span className="variable-count">{template.variables.length} 个变量</span>
                            )}
                          </div>
                        </div>
                        <div className="template-actions">
                          <button className="btn btn-sm" onClick={() => openPreview(template)}>
                            预览
                          </button>
                          <button className="btn btn-sm" onClick={() => loadTemplateVersions(template)}>
                            版本
                          </button>
                          <button className="btn btn-sm" onClick={() => handleExport(template)}>
                            📤 导出
                          </button>
                          <button className="btn btn-sm" onClick={() => openEditForm(template)}>
                            编辑
                          </button>
                          <button className="btn btn-sm btn-danger" onClick={() => handleDelete(template.id)}>
                            删除
                          </button>
                        </div>
                      </div>
                      <div className="template-content">
                        <pre>{template.content}</pre>
                      </div>
                      {template.variables.length > 0 && (
                        <div className="template-variables">
                          <span className="variables-label">变量:</span>
                          <div className="variables-list">
                            {template.variables.map(v => (
                              <span key={v.name} className="variable-tag">
                                {v.name}
                                {v.required ? '' : '?'}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {activeTab === 'workflows' && (
          <section className="workflows-section">
            <div className="section-header">
              <div>
                <h2>工作流列表</h2>
                <p>管理工作流，发布为子工作流以供复用</p>
              </div>
            </div>

            <div className="search-bar">
              <input
                type="text"
                placeholder="搜索工作流..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {error && <div className="error-message">{error}</div>}

            {loading ? (
              <div className="loading">加载中...</div>
            ) : (
              <div className="workflows-list">
                {workflows.length === 0 ? (
                  <div className="empty-state">
                    <p>还没有创建任何工作流</p>
                    <p className="hint">在工作流编辑器中创建工作流后，可以在这里发布为子工作流</p>
                  </div>
                ) : (
                  workflows.map(workflow => (
                    <div key={workflow.id} className="workflow-card">
                      <div className="workflow-header">
                        <div className="workflow-info">
                          <h3>{workflow.name}</h3>
                          {workflow.description && <p className="workflow-description">{workflow.description}</p>}
                          <div className="workflow-meta">
                            <span className={`status-badge ${workflow.status}`}>
                              {workflow.status === 'published' ? '已发布' : workflow.status === 'draft' ? '草稿' : '已归档'}
                            </span>
                            {workflow.isSubWorkflow && workflow.version > 0 && (
                              <span className="version-badge">v{workflow.version}</span>
                            )}
                            <span>更新于 {formatDate(workflow.updatedAt)}</span>
                          </div>
                        </div>
                        <div className="workflow-actions">
                          {workflow.status === 'published' && workflow.isSubWorkflow ? (
                            <>
                              <button className="btn btn-sm" onClick={() => loadVersions(workflow)}>
                                版本历史
                              </button>
                              <button className="btn btn-sm btn-secondary" disabled>
                                已发布
                              </button>
                            </>
                          ) : workflow.status === 'draft' ? (
                            <button className="btn btn-sm btn-primary" onClick={() => handlePublishWorkflow(workflow)}>
                              发布为子工作流
                            </button>
                          ) : (
                            <span className="hint">归档的工作流无法发布</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {activeTab === 'stats' && (
          <section className="stats-section">
            <div className="section-header">
              <div>
                <h2>使用统计</h2>
                <p>查看模板的使用情况</p>
              </div>
            </div>
            {loading ? (
              <div className="loading">加载中...</div>
            ) : (
              <div className="stats-list">
                {templateStats.length === 0 ? (
                  <div className="empty-state">
                    <p>暂无统计数据</p>
                  </div>
                ) : (
                  templateStats.map((stat, index) => (
                    <div key={stat.id} className="stat-card">
                      <div className="stat-rank">#{index + 1}</div>
                      <div className="stat-info">
                        <h3>{stat.name}</h3>
                        <div className="stat-meta">
                          <span>v{stat.version}</span>
                          <span>更新于 {formatDate(stat.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="stat-count">
                        <span className="count-number">{stat.usageCount}</span>
                        <span className="count-label">次使用</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {showForm && (
        <TemplateFormModal
          isOpen={showForm}
          onClose={closeForm}
          onSubmit={handleSubmit}
          formData={formData}
          onFormDataChange={setFormData}
          onVariablesChange={handleVariablesChange}
          editingTemplate={editingTemplate}
          extractVariablesFromContent={extractVariablesFromContent}
          formatDefaultValue={formatDefaultValue}
        />
      )}

      {showPreview && previewTemplate && (
        <PreviewModal
          isOpen={showPreview}
          onClose={closePreview}
          template={previewTemplate}
          providers={providers}
        />
      )}

      {showVersionsModal && selectedWorkflowForVersions && (
        <VersionsModal
          isOpen={showVersionsModal}
          onClose={() => setShowVersionsModal(false)}
          workflow={selectedWorkflowForVersions}
          versions={workflowVersions}
          onRollback={handleRollback}
        />
      )}

      {showTemplateVersionsModal && selectedTemplateForVersions && (
        <TemplateVersionsModal
          isOpen={showTemplateVersionsModal}
          onClose={() => setShowTemplateVersionsModal(false)}
          template={selectedTemplateForVersions}
          versions={templateVersions}
          onRollback={handleTemplateRollback}
        />
      )}

      {showImportModal && (
        <ImportModal
          isOpen={showImportModal}
          onClose={() => {
            setShowImportModal(false);
            setImportFile(null);
          }}
          file={importFile}
          onFileChange={setImportFile}
          onImport={handleImport}
        />
      )}
    </div>
  );
}

function VersionsModal({
  isOpen,
  onClose,
  workflow,
  versions,
  onRollback,
}: {
  isOpen: boolean;
  onClose: () => void;
  workflow: Workflow;
  versions: SubWorkflow[];
  onRollback: (workflowId: string, version: number) => void;
}) {
  const [darkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });

  if (!isOpen) return null;

  const currentVersion = versions.find(v => v.status === 'published');

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal versions-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>版本历史: {workflow.name}</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="versions-content">
          {versions.length === 0 ? (
            <p>暂无版本历史</p>
          ) : (
            <div className="versions-list">
              {versions.map((version, index) => (
                <div
                  key={version.id}
                  className={`version-item ${version.status === 'published' ? 'current' : ''}`}
                >
                  <div className="version-info">
                    <div className="version-header">
                      <span className="version-number">v{version.version}</span>
                      {version.status === 'published' && (
                        <span className="current-badge">当前版本</span>
                      )}
                    </div>
                    <div className="version-meta">
                      <span>创建于 {new Date(version.createdAt).toLocaleDateString('zh-CN')}</span>
                      {version.inputParams && (Array.isArray(version.inputParams) ? version.inputParams.length : 0) > 0 && (
                        <span>输入参数: {Array.isArray(version.inputParams) ? version.inputParams.length : 0} 个</span>
                      )}
                      {version.outputParams && (Array.isArray(version.outputParams) ? version.outputParams.length : 0) > 0 && (
                        <span>输出参数: {Array.isArray(version.outputParams) ? version.outputParams.length : 0} 个</span>
                      )}
                    </div>
                  </div>
                  <div className="version-actions">
                    {version.status !== 'published' && (
                      <button
                        className="btn btn-sm"
                        onClick={() => onRollback(workflow.id, version.version)}
                      >
                        回滚到此版本
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TemplateFormModal({
  isOpen,
  onClose,
  onSubmit,
  formData,
  onFormDataChange,
  onVariablesChange,
  editingTemplate,
  extractVariablesFromContent,
  formatDefaultValue,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  formData: TemplateFormData;
  onFormDataChange: (data: TemplateFormData) => void;
  onVariablesChange: (variables: VariableFormData[]) => void;
  editingTemplate: PromptTemplate | null;
  extractVariablesFromContent: (content: string) => string[];
  formatDefaultValue: (value: unknown, type: string) => string;
}) {
  const [variables, setVariables] = useState<VariableFormData[]>(() =>
    (formData.variables || []).map(v => ({
      name: v.name,
      type: v.type,
      required: v.required,
      defaultValue: formatDefaultValue(v.defaultValue, v.type),
    }))
  );

  useEffect(() => {
    setVariables(
      (formData.variables || []).map(v => ({
        name: v.name,
        type: v.type,
        required: v.required,
        defaultValue: formatDefaultValue(v.defaultValue, v.type),
      }))
    );
  }, [formData.variables]);

  const contentVariables = extractVariablesFromContent(formData.content);
  const existingVariableNames = variables.map(v => v.name);
  const missingVariables = contentVariables.filter(name => !existingVariableNames.includes(name));

  function addVariable() {
    const newVariable: VariableFormData = {
      name: '',
      type: 'string',
      required: true,
      defaultValue: '',
    };
    setVariables([...variables, newVariable]);
  }

  function addMissingVariables() {
    const newVariables = missingVariables.map(name => ({
      name,
      type: 'string' as const,
      required: true,
      defaultValue: '',
    }));
    setVariables([...variables, ...newVariables]);
  }

  function updateVariable(index: number, updates: Partial<VariableFormData>) {
    const newVariables = [...variables];
    newVariables[index] = { ...newVariables[index], ...updates };
    setVariables(newVariables);
  }

  function removeVariable(index: number) {
    setVariables(variables.filter((_, i) => i !== index));
  }

  function handleSubmit(e: React.FormEvent) {
    onVariablesChange(variables);
    onSubmit(e);
  }

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal template-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{editingTemplate ? '编辑模板' : '创建模板'}</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="name">模板名称 *</label>
            <input
              type="text"
              id="name"
              name="name"
              value={formData.name}
              onChange={(e) => onFormDataChange({ ...formData, name: e.target.value })}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="description">描述</label>
            <textarea
              id="description"
              name="description"
              value={formData.description || ''}
              onChange={(e) => onFormDataChange({ ...formData, description: e.target.value })}
              rows={2}
            />
          </div>

          <div className="form-group">
            <label htmlFor="content">Prompt 内容 *</label>
            <textarea
              id="content"
              name="content"
              value={formData.content}
              onChange={(e) => onFormDataChange({ ...formData, content: e.target.value })}
              placeholder="使用 {{variableName}} 来定义变量，例如：你是一个{{role}}，请帮我{{task}}"
              rows={8}
              required
            />
          </div>

          <div className="variables-section">
            <div className="section-header-inline">
              <label>变量定义</label>
              {missingVariables.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={addMissingVariables}
                >
                  自动添加检测到的变量 ({missingVariables.length})
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={addVariable}
              >
                + 添加变量
              </button>
            </div>

            {variables.length === 0 ? (
              <p className="variables-hint">暂未定义变量。在 Prompt 内容中使用 {'{{variableName}}'} 格式可以自动检测变量。</p>
            ) : (
              <div className="variables-editor">
                {variables.map((variable, index) => (
                  <div key={index} className="variable-editor-row">
                    <div className="variable-field">
                      <label>变量名</label>
                      <input
                        type="text"
                        value={variable.name}
                        onChange={(e) => updateVariable(index, { name: e.target.value })}
                        placeholder="variableName"
                      />
                    </div>
                    <div className="variable-field">
                      <label>类型</label>
                      <select
                        value={variable.type}
                        onChange={(e) => updateVariable(index, { type: e.target.value as any })}
                      >
                        <option value="string">字符串</option>
                        <option value="number">数字</option>
                        <option value="boolean">布尔</option>
                        <option value="array">数组</option>
                        <option value="object">对象</option>
                      </select>
                    </div>
                    <div className="variable-field checkbox">
                      <input
                        type="checkbox"
                        id={`required-${index}`}
                        checked={variable.required}
                        onChange={(e) => updateVariable(index, { required: e.target.checked })}
                      />
                      <label htmlFor={`required-${index}`}>必填</label>
                    </div>
                    <div className="variable-field">
                      <label>默认值</label>
                      <input
                        type="text"
                        value={variable.defaultValue}
                        onChange={(e) => updateVariable(index, { defaultValue: e.target.value })}
                        placeholder="默认值"
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => removeVariable(index)}
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              {editingTemplate ? '保存' : '创建'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PreviewModal({
  isOpen,
  onClose,
  template,
  providers,
}: {
  isOpen: boolean;
  onClose: () => void;
  template: PromptTemplate;
  providers: AIProvider[];
}) {
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [darkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });

  // Initialize variable values with default values
  useEffect(() => {
    const initialValues: Record<string, string> = {};
    template.variables.forEach(v => {
      if (v.defaultValue !== undefined) {
        if (v.type === 'array' || v.type === 'object') {
          initialValues[v.name] = JSON.stringify(v.defaultValue, null, 2);
        } else {
          initialValues[v.name] = String(v.defaultValue);
        }
      }
    });
    setVariableValues(initialValues);
  }, [template]);

  // Render the prompt with variables
  function renderPrompt(): string {
    let result = template.content;
    template.variables.forEach(v => {
      const value = variableValues[v.name] || '';
      const parsedValue = parseValue(value, v.type);
      const replacement = v.type === 'string' ? parsedValue : JSON.stringify(parsedValue, null, 2);
      result = result.split(`{{${v.name}}}`).join(replacement);
    });
    return result;
  }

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

  function handleVariableChange(name: string, value: string) {
    setVariableValues(prev => ({ ...prev, [name]: value }));
  }

  async function handleTest() {
    if (!selectedProviderId || !selectedModel) {
      setTestError('请选择 AI 提供商和模型');
      return;
    }

    try {
      setTestLoading(true);
      setTestError(null);
      setTestResult(null);

      // Build variables object
      const variables: Record<string, any> = {};
      template.variables.forEach(v => {
        variables[v.name] = parseValue(variableValues[v.name] || '', v.type);
      });

      const result = await testPromptTemplate({
        templateId: template.id,
        providerId: selectedProviderId,
        model: selectedModel,
        variables,
      });

      setTestResult(result.output);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '测试失败');
      console.error(err);
    } finally {
      setTestLoading(false);
    }
  }

  if (!isOpen) return null;

  const selectedProvider = providers.find(p => p.id === selectedProviderId);
  const availableModels = selectedProvider?.models || [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal preview-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>预览模板: {template.name}</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        <div className="preview-content">
          {/* Variable Inputs */}
          {template.variables.length > 0 && (
            <div className="preview-section">
              <h3>变量输入</h3>
              <div className="variables-input-grid">
                {template.variables.map(v => (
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
                        onChange={e => handleVariableChange(v.name, e.target.value)}
                        placeholder={`请输入 ${v.type} 格式的 ${v.name}`}
                        rows={4}
                      />
                    ) : (
                      <input
                        type={v.type === 'number' ? 'number' : v.type === 'boolean' ? 'text' : 'text'}
                        id={`var-${v.name}`}
                        value={variableValues[v.name] || ''}
                        onChange={e => handleVariableChange(v.name, e.target.value)}
                        placeholder={`请输入 ${v.name}`}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Rendered Preview */}
          <div className="preview-section">
            <h3>渲染结果</h3>
            <pre className="rendered-prompt">{renderPrompt()}</pre>
          </div>

          {/* Test API Section */}
          <div className="preview-section">
            <h3>测试 API（可选）</h3>
            {providers.filter(p => p.enabled).length === 0 ? (
              <p className="test-hint">请先在设置中添加并启用至少一个 AI 提供商</p>
            ) : (
              <>
                <div className="test-controls">
                  <div className="test-control-group">
                    <label>AI 提供商</label>
                    <select
                      value={selectedProviderId}
                      onChange={e => {
                        setSelectedProviderId(e.target.value);
                        setSelectedModel('');
                      }}
                    >
                      <option value="">请选择提供商</option>
                      {providers.filter(p => p.enabled).map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  {selectedProvider && (
                    <div className="test-control-group">
                      <label>模型</label>
                      {availableModels.length > 0 ? (
                        <select
                          value={selectedModel}
                          onChange={e => setSelectedModel(e.target.value)}
                        >
                          <option value="">请选择模型</option>
                          {availableModels.map(m => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={selectedModel}
                          onChange={e => setSelectedModel(e.target.value)}
                          placeholder="输入模型名称"
                        />
                      )}
                    </div>
                  )}
                  <button
                    className="btn btn-primary"
                    onClick={handleTest}
                    disabled={testLoading}
                  >
                    {testLoading ? '测试中...' : '发送测试'}
                  </button>
                </div>

                {testError && <div className="test-error">{testError}</div>}

                {testResult && (
                  <div className="test-result">
                    <h4>测试结果</h4>
                    <pre>{testResult}</pre>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TemplateVersionsModal({
  isOpen,
  onClose,
  template,
  versions,
  onRollback,
}: {
  isOpen: boolean;
  onClose: () => void;
  template: PromptTemplate;
  versions: PromptTemplate[];
  onRollback: (templateId: string, version: number) => void;
}) {
  const [darkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });

  if (!isOpen) return null;

  const currentVersion = versions.find(v => v.status === 'current');

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal versions-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>版本历史: {template.name}</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="versions-content">
          {versions.length === 0 ? (
            <p>暂无版本历史</p>
          ) : (
            <div className="versions-list">
              {versions.map((version, index) => (
                <div
                  key={version.id}
                  className={`version-item ${version.status === 'current' ? 'current' : ''}`}
                >
                  <div className="version-info">
                    <div className="version-header">
                      <span className="version-number">v{version.version}</span>
                      {version.status === 'current' && (
                        <span className="current-badge">当前版本</span>
                      )}
                    </div>
                    <div className="version-meta">
                      <span>创建于 {new Date(version.createdAt).toLocaleDateString('zh-CN')}</span>
                      <span>使用 {version.usageCount} 次</span>
                      {version.variables.length > 0 && (
                        <span>{version.variables.length} 个变量</span>
                      )}
                    </div>
                    <div className="version-preview">
                      <pre>{version.content.substring(0, 200)}{version.content.length > 200 ? '...' : ''}</pre>
                    </div>
                  </div>
                  <div className="version-actions">
                    {version.status !== 'current' && (
                      <button
                        className="btn btn-sm"
                        onClick={() => onRollback(template.id, version.version)}
                      >
                        回滚到此版本
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ImportModal({
  isOpen,
  onClose,
  file,
  onFileChange,
  onImport,
}: {
  isOpen: boolean;
  onClose: () => void;
  file: File | null;
  onFileChange: (file: File | null) => void;
  onImport: () => void;
}) {
  const [darkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : false;
  });

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal import-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>导入模板</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div className="import-content">
          <div className="file-upload">
            <input
              type="file"
              accept=".json"
              onChange={(e) => onFileChange(e.target.files?.[0] || null)}
              id="file-input"
              style={{ display: 'none' }}
            />
            <label htmlFor="file-input" className="file-upload-label">
              {file ? (
                <div className="file-selected">
                  <span className="file-name">{file.name}</span>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => onFileChange(null)}
                  >
                    清除
                  </button>
                </div>
              ) : (
                <div className="file-placeholder">
                  点击选择文件或拖拽到此处
                </div>
              )}
            </label>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onImport}
            disabled={!file}
          >
            导入
          </button>
        </div>
      </div>
    </div>
  );
}

export default Templates;
