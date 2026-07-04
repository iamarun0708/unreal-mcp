import { useState } from 'react';

export default function ToolsPanel({ ueConnected }) {
  const [pythonCode, setPythonCode] = useState('import unreal\n\n# Get all actors in the level\nactors = unreal.EditorLevelLibrary.get_all_level_actors()\nfor a in actors:\n    print(a.get_actor_label(), a.get_class().get_name())');
  const [pythonOutput, setPythonOutput] = useState('');
  const [pythonError, setPythonError] = useState(false);
  const [running, setRunning] = useState(false);

  const runPython = async () => {
    setRunning(true);
    setPythonOutput('');
    setPythonError(false);
    try {
      const res = await fetch('/api/ue/python', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pythonCode }),
      });
      const data = await res.json();
      if (data.error) {
        setPythonOutput(data.error);
        setPythonError(true);
      } else if (data.output) {
        setPythonOutput(Array.isArray(data.output) ? data.output.join('\n') : String(data.output));
      } else {
        setPythonOutput(JSON.stringify(data, null, 2));
      }
    } catch (err) {
      setPythonOutput(`Error: ${err.message}`);
      setPythonError(true);
    } finally {
      setRunning(false);
    }
  };

  const quickActions = [
    {
      icon: '📦',
      title: 'Spawn Cube',
      desc: 'Add a cube at the origin',
      action: () => fetch('/api/ue/spawn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'Cube', name: 'MyCube', location: [0, 0, 100] }),
      }),
    },
    {
      icon: '🔮',
      title: 'Spawn Sphere',
      desc: 'Add a sphere at the origin',
      action: () => fetch('/api/ue/spawn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'Sphere', name: 'MySphere', location: [200, 0, 100] }),
      }),
    },
    {
      icon: '💡',
      title: 'Add Point Light',
      desc: 'Add a point light above the scene',
      action: () => fetch('/api/ue/spawn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'PointLight', name: 'MyLight', location: [0, 0, 500] }),
      }),
    },
    {
      icon: '📷',
      title: 'Screenshot',
      desc: 'Capture the viewport',
      action: () => fetch('/api/ue/screenshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    },
    {
      icon: '💾',
      title: 'Save Level',
      desc: 'Save the current level',
      action: () => fetch('/api/ue/save', { method: 'POST' }),
    },
    {
      icon: '🔍',
      title: 'List Assets',
      desc: 'Browse /Game assets',
      action: async () => {
        const res = await fetch('/api/ue/assets?path=/Game');
        const data = await res.json();
        setPythonOutput(JSON.stringify(data, null, 2));
      },
    },
  ];

  const handleKeyDown = (e) => {
    // Allow Tab in textarea
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = e.target.selectionStart;
      const end = e.target.selectionEnd;
      const newValue = pythonCode.substring(0, start) + '    ' + pythonCode.substring(end);
      setPythonCode(newValue);
      // Restore cursor position after React re-render
      requestAnimationFrame(() => {
        e.target.selectionStart = e.target.selectionEnd = start + 4;
      });
    }
    // Ctrl+Enter to run
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      runPython();
    }
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h2>🛠️ Tools & Python Editor</h2>
      </div>

      <div className="panel-body">
        {/* Quick Actions */}
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Quick Actions
        </h3>

        <div className="tools-grid">
          {quickActions.map((tool, i) => (
            <div
              key={i}
              className="tool-card"
              onClick={() => {
                if (!ueConnected) return;
                tool.action()?.catch((err) => {
                  setPythonOutput(`Error: ${err.message}`);
                  setPythonError(true);
                });
              }}
              style={{ opacity: ueConnected ? 1 : 0.5, cursor: ueConnected ? 'pointer' : 'not-allowed' }}
            >
              <div className="tool-icon">{tool.icon}</div>
              <h3>{tool.title}</h3>
              <p>{tool.desc}</p>
            </div>
          ))}
        </div>

        {/* Python Editor */}
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '12px', marginTop: '24px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Python Editor
          <span style={{ fontSize: '11px', fontWeight: 400, marginLeft: '8px', color: 'var(--text-muted)' }}>
            Ctrl+Enter to run
          </span>
        </h3>

        <textarea
          className="python-editor"
          value={pythonCode}
          onChange={(e) => setPythonCode(e.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
        />

        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
          <button
            className="btn btn-primary"
            onClick={runPython}
            disabled={!ueConnected || running}
          >
            {running ? '⏳ Running...' : '▶ Run Python'}
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => {
              setPythonCode('import unreal\n\n');
              setPythonOutput('');
            }}
          >
            Clear
          </button>
        </div>

        {pythonOutput && (
          <div className={`python-output ${pythonError ? 'error' : ''}`}>
            {pythonOutput}
          </div>
        )}

        {/* Connection Info */}
        <div style={{ marginTop: '32px', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '12px' }}>
            📋 Claude Desktop MCP Config
          </h3>
          <pre style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-primary)', lineHeight: '1.6', background: 'var(--bg-deep)', padding: '12px', borderRadius: 'var(--radius-sm)', overflow: 'auto' }}>
{`{
  "mcpServers": {
    "unreal-mcp": {
      "command": "node",
      "args": [
        "c:/Users/arun/Documents/antigravity/unreal-mcp/mcp-server.js"
      ]
    }
  }
}`}
          </pre>
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px' }}>
            Add this to your <code style={{ fontFamily: 'var(--font-mono)', background: 'var(--bg-elevated)', padding: '1px 4px', borderRadius: '3px' }}>claude_desktop_config.json</code> and restart Claude Desktop.
          </p>
        </div>
      </div>
    </div>
  );
}
