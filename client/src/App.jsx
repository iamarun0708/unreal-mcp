import { useState, useEffect, useCallback } from 'react';
import LandingPage from './components/LandingPage';
import Sidebar from './components/Sidebar';
import ChatPanel from './components/ChatPanel';
import ScenePanel from './components/ScenePanel';
import ToolsPanel from './components/ToolsPanel';

export default function App() {
  // Start on the landing page — no API calls until user clicks "Start Chat"
  const [started, setStarted] = useState(false);
  const [activeTab, setActiveTab] = useState('chat');
  const [ueConnected, setUeConnected] = useState(false);
  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [selectedModel, setSelectedModel] = useState('');

  // Check UE5 connection status
  const checkConnection = useCallback(async () => {
    try {
      const res = await fetch('/api/ue/status');
      const data = await res.json();
      setUeConnected(data.connected === true);
    } catch {
      setUeConnected(false);
    }
  }, []);

  // Fetch LLM providers
  const fetchProviders = useCallback(async () => {
    try {
      const res = await fetch('/api/llm/providers');
      const data = await res.json();
      setProviders(data);
      // Auto-select first HEALTHY provider (skip quota-exhausted ones)
      if (!selectedProvider) {
        const healthy = data.find((p) => p.configured && p.healthy === true);
        const fallback = data.find((p) => p.configured && p.healthy !== false);
        const pick = healthy || fallback;
        if (pick) {
          setSelectedProvider(pick.id);
          setSelectedModel(pick.defaultModel);
        }
      }
    } catch {
      // server not running yet
    }
  }, [selectedProvider]);

  // Only start fetching data AFTER user clicks "Start Chat"
  useEffect(() => {
    if (!started) return;

    checkConnection();
    fetchProviders();
    const interval = setInterval(checkConnection, 10000);
    return () => clearInterval(interval);
  }, [started, checkConnection, fetchProviders]);

  // Show landing page until user clicks "Start Chat"
  if (!started) {
    return <LandingPage onEnter={() => setStarted(true)} />;
  }

  const renderPanel = () => {
    switch (activeTab) {
      case 'chat':
        return (
          <ChatPanel
            providers={providers}
            selectedProvider={selectedProvider}
            selectedModel={selectedModel}
            onSelectProvider={setSelectedProvider}
            onSelectModel={setSelectedModel}
            ueConnected={ueConnected}
          />
        );
      case 'scene':
        return <ScenePanel ueConnected={ueConnected} />;
      case 'tools':
        return <ToolsPanel ueConnected={ueConnected} />;
      default:
        return (
          <div className="welcome-screen">
            <div className="welcome-logo">⚡</div>
            <h2>Unreal MCP</h2>
            <p>
              AI-powered control panel for Unreal Engine 5.
              Connect your favorite LLM and start building scenes with natural language.
            </p>
            <div className="welcome-cards">
              <div className="welcome-card" onClick={() => setActiveTab('chat')}>
                <div className="icon">💬</div>
                <h3>AI Chat</h3>
                <p>Talk to UE5 via GPT, Gemini, or Groq</p>
              </div>
              <div className="welcome-card" onClick={() => setActiveTab('scene')}>
                <div className="icon">🎬</div>
                <h3>Scene</h3>
                <p>Browse and manage actors</p>
              </div>
              <div className="welcome-card" onClick={() => setActiveTab('tools')}>
                <div className="icon">🛠️</div>
                <h3>Tools</h3>
                <p>Quick actions & Python editor</p>
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="app-layout">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="app-main">
        <header className="app-header">
          <h1>⚡ Unreal MCP — AI Engine Control</h1>
          <div className={`connection-badge ${ueConnected ? 'connected' : 'disconnected'}`}>
            <span className="dot" />
            {ueConnected ? 'UE5 Connected' : 'UE5 Disconnected'}
          </div>
        </header>
        <div className="content-area">
          {renderPanel()}
        </div>
      </div>
    </div>
  );
}
