import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Editor from './pages/Editor';
import Templates from './pages/Templates';
import Settings from './pages/Settings';
import Dashboard from './pages/Dashboard';
import PromptTest from './pages/PromptTest';
import { ThemeProvider } from './contexts/ThemeContext';
import './App.css';

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <div className="app">
          <Routes>
            <Route path="/" element={<Navigate to="/editor" replace />} />
            <Route path="/editor" element={<Editor />} />
            <Route path="/editor/:workflowId" element={<Editor />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/templates/:templateId" element={<Templates />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/prompt-test" element={<PromptTest />} />
          </Routes>
        </div>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
