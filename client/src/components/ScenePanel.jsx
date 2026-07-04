import { useState, useCallback } from 'react';

export default function ScenePanel({ ueConnected }) {
  const [actors, setActors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedActor, setSelectedActor] = useState(null);
  const [showSpawnModal, setShowSpawnModal] = useState(false);
  const [spawnForm, setSpawnForm] = useState({
    type: 'Cube',
    name: '',
    x: '0', y: '0', z: '0',
    sx: '1', sy: '1', sz: '1',
  });

  const fetchActors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ue/actors');
      const data = await res.json();
      // Parse output if it comes from Python exec
      if (data.output && Array.isArray(data.output)) {
        try {
          const parsed = JSON.parse(data.output.join(''));
          setActors(Array.isArray(parsed) ? parsed : []);
        } catch {
          setActors([]);
        }
      } else if (Array.isArray(data)) {
        setActors(data);
      } else {
        setActors([]);
      }
    } catch {
      setActors([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteActor = async (name) => {
    try {
      await fetch('/api/ue/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setActors((prev) => prev.filter((a) => a.name !== name));
      if (selectedActor?.name === name) setSelectedActor(null);
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const spawnActor = async () => {
    try {
      await fetch('/api/ue/spawn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: spawnForm.type,
          name: spawnForm.name || spawnForm.type,
          location: [parseFloat(spawnForm.x) || 0, parseFloat(spawnForm.y) || 0, parseFloat(spawnForm.z) || 0],
          scale: [parseFloat(spawnForm.sx) || 1, parseFloat(spawnForm.sy) || 1, parseFloat(spawnForm.sz) || 1],
        }),
      });
      setShowSpawnModal(false);
      fetchActors();
    } catch (err) {
      console.error('Spawn failed:', err);
    }
  };

  const getActorIcon = (cls) => {
    if (!cls) return '📦';
    const c = cls.toLowerCase();
    if (c.includes('light')) return '💡';
    if (c.includes('camera')) return '📷';
    if (c.includes('sky')) return '☁️';
    if (c.includes('player')) return '🎮';
    if (c.includes('landscape')) return '🏔️';
    if (c.includes('volume')) return '📐';
    if (c.includes('brush')) return '🖌️';
    return '📦';
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h2>🎬 Scene Actors</h2>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          {actors.length} actor{actors.length !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="panel-body">
        <div className="scene-toolbar">
          <button className="toolbar-btn" onClick={fetchActors} disabled={!ueConnected || loading}>
            {loading ? '⏳' : '🔄'} Refresh
          </button>
          <button className="toolbar-btn" onClick={() => setShowSpawnModal(true)} disabled={!ueConnected}>
            ➕ Spawn Actor
          </button>
          <button className="toolbar-btn" onClick={async () => {
            try {
              await fetch('/api/ue/save', { method: 'POST' });
            } catch {}
          }} disabled={!ueConnected}>
            💾 Save Level
          </button>
        </div>

        {!ueConnected && (
          <div className="empty-state">
            <div className="icon">🔌</div>
            <h3>UE5 Not Connected</h3>
            <p>Start Unreal Editor with the Remote Control API and Python plugins enabled.</p>
          </div>
        )}

        {ueConnected && actors.length === 0 && !loading && (
          <div className="empty-state">
            <div className="icon">🎬</div>
            <h3>No Actors Loaded</h3>
            <p>Click Refresh to load actors from the current UE5 level.</p>
          </div>
        )}

        <div className="actor-list">
          {actors.map((actor, i) => (
            <div
              key={i}
              className={`actor-card ${selectedActor?.name === actor.name ? 'selected' : ''}`}
              onClick={() => setSelectedActor(actor)}
            >
              <div className="actor-icon">{getActorIcon(actor.class)}</div>
              <div className="actor-info">
                <div className="actor-name">{actor.name || 'Unnamed'}</div>
                <div className="actor-class">{actor.class || 'Unknown'}</div>
              </div>
              <button
                className="actor-delete-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteActor(actor.name);
                }}
                title="Delete actor"
              >
                🗑️
              </button>
            </div>
          ))}
        </div>

        {/* Actor details */}
        {selectedActor && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-default)' }}>
            <h3 style={{ fontSize: '14px', marginBottom: '12px', color: 'var(--text-primary)' }}>
              {selectedActor.name}
            </h3>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.8' }}>
              <div>Class: <span style={{ color: 'var(--accent-primary)' }}>{selectedActor.class}</span></div>
              {selectedActor.location && (
                <div>Location: [{selectedActor.location.map((v) => Math.round(v)).join(', ')}]</div>
              )}
              {selectedActor.rotation && (
                <div>Rotation: [{selectedActor.rotation.map((v) => Math.round(v)).join(', ')}]</div>
              )}
              {selectedActor.scale && (
                <div>Scale: [{selectedActor.scale.map((v) => v.toFixed(2)).join(', ')}]</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Spawn Modal */}
      {showSpawnModal && (
        <div className="modal-overlay" onClick={() => setShowSpawnModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Spawn Actor</h2>

            <div className="form-group">
              <label className="form-label">Type</label>
              <select
                className="form-input"
                value={spawnForm.type}
                onChange={(e) => setSpawnForm({ ...spawnForm, type: e.target.value })}
              >
                <option value="Cube">Cube</option>
                <option value="Sphere">Sphere</option>
                <option value="Cylinder">Cylinder</option>
                <option value="Cone">Cone</option>
                <option value="Plane">Plane</option>
                <option value="PointLight">Point Light</option>
                <option value="DirectionalLight">Directional Light</option>
                <option value="SpotLight">Spot Light</option>
                <option value="CameraActor">Camera</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Name</label>
              <input
                className="form-input"
                placeholder="Optional name"
                value={spawnForm.name}
                onChange={(e) => setSpawnForm({ ...spawnForm, name: e.target.value })}
              />
            </div>

            <label className="form-label">Location (cm)</label>
            <div className="form-row">
              <div className="form-group">
                <input className="form-input" placeholder="X" value={spawnForm.x} onChange={(e) => setSpawnForm({ ...spawnForm, x: e.target.value })} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Y" value={spawnForm.y} onChange={(e) => setSpawnForm({ ...spawnForm, y: e.target.value })} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Z" value={spawnForm.z} onChange={(e) => setSpawnForm({ ...spawnForm, z: e.target.value })} />
              </div>
            </div>

            <label className="form-label">Scale</label>
            <div className="form-row">
              <div className="form-group">
                <input className="form-input" placeholder="X" value={spawnForm.sx} onChange={(e) => setSpawnForm({ ...spawnForm, sx: e.target.value })} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Y" value={spawnForm.sy} onChange={(e) => setSpawnForm({ ...spawnForm, sy: e.target.value })} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Z" value={spawnForm.sz} onChange={(e) => setSpawnForm({ ...spawnForm, sz: e.target.value })} />
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowSpawnModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={spawnActor}>Spawn</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
