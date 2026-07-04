import { useState, useEffect } from 'react';

const FEATURES = [
  {
    icon: '💬',
    title: 'AI-Powered Chat',
    desc: 'Control Unreal Engine with natural language via GPT, Gemini, or Groq.',
    gradient: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
  },
  {
    icon: '🎬',
    title: 'Scene Management',
    desc: 'Browse, spawn, and manipulate actors directly from the web.',
    gradient: 'linear-gradient(135deg, #3b82f6, #06b6d4)',
  },
  {
    icon: '🐍',
    title: 'Python Scripting',
    desc: 'Execute Python code inside Unreal Engine in real-time.',
    gradient: 'linear-gradient(135deg, #10b981, #34d399)',
  },
  {
    icon: '🔄',
    title: 'Provider Switching',
    desc: 'Switch between AI providers mid-conversation without losing context.',
    gradient: 'linear-gradient(135deg, #f59e0b, #f97316)',
  },
];

const PROVIDERS = [
  { name: 'OpenAI GPT', color: '#10a37f', icon: '🟢' },
  { name: 'Google Gemini', color: '#4285f4', icon: '🔵' },
  { name: 'Groq', color: '#f55036', icon: '🔴' },
  { name: 'Claude (MCP)', color: '#d4a574', icon: '🟠' },
];

export default function LandingPage({ onEnter }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // Trigger mount animation
    requestAnimationFrame(() => setMounted(true));
  }, []);

  return (
    <div className={`landing-page ${mounted ? 'mounted' : ''}`}>
      {/* Animated background */}
      <div className="landing-bg">
        <div className="landing-orb orb-1" />
        <div className="landing-orb orb-2" />
        <div className="landing-orb orb-3" />
        <div className="landing-grid" />
      </div>

      <div className="landing-content">
        {/* Hero Section */}
        <div className="landing-hero">
          <div className="landing-badge">
            <span className="landing-badge-dot" />
            Open Source · Free to Use
          </div>

          <div className="landing-logo-wrap">
            <div className="landing-logo">⚡</div>
            <div className="landing-logo-ring" />
          </div>

          <h1 className="landing-title">
            <span className="title-line">Unreal MCP</span>
            <span className="title-accent">AI Engine Control</span>
          </h1>

          <p className="landing-subtitle">
            Command Unreal Engine 5 with natural language.
            Connect your favorite AI provider and build 3D scenes
            through conversation.
          </p>

          <div className="landing-cta-group">
            <button className="landing-cta" onClick={onEnter}>
              <span className="cta-icon">🚀</span>
              Start Chat
              <span className="cta-arrow">→</span>
            </button>
          </div>

          {/* Provider chips */}
          <div className="landing-providers">
            {PROVIDERS.map((p) => (
              <div key={p.name} className="landing-provider-chip">
                <span
                  className="provider-dot-inline"
                  style={{ background: p.color }}
                />
                {p.name}
              </div>
            ))}
          </div>
        </div>

        {/* Features Grid */}
        <div className="landing-features">
          {FEATURES.map((f, i) => (
            <div
              key={f.title}
              className="landing-feature-card"
              style={{ animationDelay: `${0.1 + i * 0.1}s` }}
            >
              <div className="feature-icon" style={{ background: f.gradient }}>
                {f.icon}
              </div>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="landing-footer">
          <span>Built for Unreal Engine 5</span>
          <span className="landing-divider">·</span>
          <span>Multi-LLM Support</span>
          <span className="landing-divider">·</span>
          <span>WebSocket Real-time</span>
        </div>
      </div>
    </div>
  );
}
