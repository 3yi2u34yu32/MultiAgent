import { useState, DragEvent } from 'react';
import { NODE_LIBRARY_CATEGORIES, NodeLibraryItem } from '../types';

interface NodeLibraryProps {
  darkMode: boolean;
}

function NodeLibrary({ darkMode }: NodeLibraryProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(NODE_LIBRARY_CATEGORIES.map((c) => c.id))
  );

  const toggleCategory = (categoryId: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      return next;
    });
  };

  const onDragStart = (event: DragEvent, nodeType: NodeLibraryItem) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(nodeType));
    event.dataTransfer.effectAllowed = 'move';
  };

  const filteredCategories = NODE_LIBRARY_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter(
      (item) =>
        item.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.description.toLowerCase().includes(searchTerm.toLowerCase())
    ),
  })).filter((category) => category.items.length > 0 || searchTerm === '');

  return (
    <aside className={`node-library ${darkMode ? 'dark' : ''}`}>
      <h2>节点库</h2>
      <div className="search-container">
        <input
          type="text"
          placeholder="搜索节点..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="search-input"
        />
        <span className="search-icon">🔍</span>
      </div>
      <div className="node-categories">
        {filteredCategories.map((category) => (
          <div key={category.id} className="category">
            <div
              className="category-header"
              onClick={() => toggleCategory(category.id)}
            >
              <span className="category-icon">{category.icon}</span>
              <h3>{category.label}</h3>
              <span className={`expand-icon ${expandedCategories.has(category.id) ? 'expanded' : ''}`}>
                ▼
              </span>
            </div>
            {expandedCategories.has(category.id) && (
              <div className="category-items">
                {category.items.map((item) => (
                  <div
                    key={item.type}
                    className="node-item"
                    draggable
                    onDragStart={(e) => onDragStart(e, item)}
                    style={{ borderLeftColor: item.color }}
                  >
                    <div className="node-item-header">
                      <span className="node-icon">{item.icon}</span>
                      <span className="node-label">{item.label}</span>
                    </div>
                    <p className="node-description">{item.description}</p>
                  </div>
                ))}
                {category.items.length === 0 && searchTerm && (
                  <p className="no-results">未找到匹配的节点</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}

export default NodeLibrary;
