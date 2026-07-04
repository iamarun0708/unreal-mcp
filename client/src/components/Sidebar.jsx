export default function Sidebar({ activeTab, onTabChange }) {
  const tabs = [
    { id: 'chat', icon: '💬', label: 'AI Chat' },
    { id: 'scene', icon: '🎬', label: 'Scene' },
    { id: 'tools', icon: '🛠️', label: 'Tools' },
  ];

  return (
    <nav className="sidebar">
      <div className="sidebar-logo">⚡</div>

      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={`sidebar-btn ${activeTab === tab.id ? 'active' : ''}`}
          onClick={() => onTabChange(tab.id)}
          title={tab.label}
        >
          {tab.icon}
        </button>
      ))}

      <div className="sidebar-spacer" />

      <button
        className="sidebar-btn"
        title="Help"
        onClick={() => window.open('https://dev.epicgames.com/documentation/en-us/unreal-engine/remote-control-api-for-unreal-engine', '_blank')}
      >
        ❓
      </button>
    </nav>
  );
}
