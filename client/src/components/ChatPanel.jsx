import { useState, useRef, useEffect, useCallback } from 'react';

const PROVIDER_NAMES = {
  openai: 'GPT',
  gemini: 'Gemini',
  groq: 'Groq',
};

const PROVIDER_COLORS = {
  openai: '#10a37f',
  gemini: '#4285f4',
  groq: '#f55036',
};

export default function ChatPanel({
  providers,
  selectedProvider,
  selectedModel,
  onSelectProvider,
  onSelectModel,
  ueConnected,
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [tokenUsage, setTokenUsage] = useState({});
  const [memoryCount, setMemoryCount] = useState(0);
  const [lastProvider, setLastProvider] = useState(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(scrollToBottom, [messages, scrollToBottom]);

  // Load memory from server on mount
  useEffect(() => {
    fetch('/api/chat/memory')
      .then((r) => r.json())
      .then((data) => {
        if (data.messages?.length > 0) {
          setMessages(data.messages);
          setTokenUsage(data.totalTokens || {});
          setMemoryCount(data.messageCount || 0);
          setLastProvider(data.lastProvider);
        }
      })
      .catch(() => {});
  }, []);

  const currentProviderInfo = providers.find((p) => p.id === selectedProvider);

  // Detect provider switch
  const isProviderSwitch =
    lastProvider &&
    selectedProvider &&
    lastProvider !== selectedProvider &&
    messages.length > 0;

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading || !selectedProvider) return;

    const userMsg = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    // If switching providers, inject a visual separator
    if (isProviderSwitch) {
      const fromName = PROVIDER_NAMES[lastProvider] || lastProvider;
      const toName = PROVIDER_NAMES[selectedProvider] || selectedProvider;
      setMessages((prev) => [
        ...prev.slice(0, -1), // remove the userMsg we just added
        {
          role: 'system',
          content: `🔄 Switched from ${fromName} → ${toName}. Conversation memory carried over.`,
          isHandoff: true,
          fromProvider: lastProvider,
          toProvider: selectedProvider,
        },
        userMsg,
      ]);
    }

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messages
            .filter((m) => m.role !== 'system')
            .concat(userMsg)
            .map((m) => ({ role: m.role === 'system' ? 'user' : m.role, content: m.content })),
          provider: selectedProvider,
          model: selectedModel,
        }),
      });

      const data = await res.json();

      if (data.errorType) {
        // Structured error — rate limit, quota, auth, etc.
        const errorMsg = buildErrorMessage(data);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: errorMsg.content,
            isError: true,
            errorType: data.errorType,
            alternatives: data.alternatives || [],
            provider: data.provider?.toLowerCase(),
          },
        ]);
      } else if (data.error) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: `⚠️ Error: ${data.error}`, isError: true },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.content,
            actions: data.actions || [],
            provider: data.provider,
            model: data.model,
            usage: data.usage,
          },
        ]);

        // Update memory metadata
        if (data.memory) {
          setMemoryCount(data.memory.messageCount);
          setTokenUsage(data.memory.totalTokens || {});
        }
        setLastProvider(selectedProvider);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `⚠️ Failed to reach server: ${err.message}`, isError: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const clearMemory = async () => {
    try {
      await fetch('/api/chat/memory/clear', { method: 'POST' });
      setMessages([]);
      setTokenUsage({});
      setMemoryCount(0);
      setLastProvider(null);
    } catch {}
  };

  const switchToProvider = (providerId) => {
    const p = providers.find((pr) => pr.id === providerId);
    if (p?.configured) {
      onSelectProvider(providerId);
      onSelectModel(p.defaultModel);
    }
  };

  const executeAction = async (msgIndex, actionIndex) => {
    const msg = messages[msgIndex];
    const action = msg.actions[actionIndex];
    if (!action || action.executed) return;

    try {
      const res = await fetch('/api/chat/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await res.json();

      setMessages((prev) => {
        const updated = [...prev];
        const updatedMsg = { ...updated[msgIndex] };
        const updatedActions = [...updatedMsg.actions];
        updatedActions[actionIndex] = { ...action, executed: true, result };
        updatedMsg.actions = updatedActions;
        updated[msgIndex] = updatedMsg;
        return updated;
      });
    } catch (err) {
      console.error('Action execution failed:', err);
    }
  };

  const renderMessageContent = (content) => {
    const parts = content.split(/(```(?:json)?\s*[\s\S]*?```)/g);
    return parts.map((part, i) => {
      if (part.startsWith('```')) {
        const code = part.replace(/```(?:json)?\s*\n?/, '').replace(/\n?```$/, '');
        return <pre key={i}><code>{code}</code></pre>;
      }
      return <span key={i} dangerouslySetInnerHTML={{
        __html: part
          .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
          .replace(/\n/g, '<br />')
      }} />;
    });
  };

  function buildErrorMessage(data) {
    const { errorType, error, alternatives, provider, retryAfter } = data;

    let content = '';
    switch (errorType) {
      case 'quota_exceeded':
        content =
          `🚫 **${provider} Quota Exceeded**\n\n` +
          `${error}\n\n` +
          `You've reached the usage limit for this API key. Options:\n` +
          `- **Upgrade** your ${provider} plan for more tokens\n` +
          `- **Switch** to another AI provider below`;
        break;
      case 'rate_limited':
        content =
          `⏱️ **${provider} Rate Limited**\n\n` +
          `${error}\n\n` +
          (retryAfter ? `Retry after: ${retryAfter} seconds\n\n` : '') +
          `You're sending requests too fast. Wait a moment or switch providers:`;
        break;
      case 'auth_error':
        content =
          `🔑 **${provider} Authentication Error**\n\n` +
          `${error}\n\n` +
          `Check that your API key in \`.env\` is valid and not expired.`;
        break;
      case 'context_overflow':
        content =
          `📏 **Context Too Long**\n\n` +
          `${error}\n\n` +
          `Try clearing the conversation (🗑️ button above) or switch to a model with a larger context window.`;
        break;
      default:
        content = `⚠️ **Error**: ${error}`;
    }

    return { content };
  }

  // Calculate total tokens across all providers
  const totalTokensUsed = Object.values(tokenUsage).reduce(
    (sum, t) => sum + (t.total || 0), 0
  );

  return (
    <div className="panel chat-container">
      {/* LLM Selector */}
      <div className="llm-selector">
        {providers.map((p) => {
          const isDead = p.configured && p.healthy === false;
          const isUsable = p.configured && p.healthy !== false;
          return (
            <button
              key={p.id}
              className={`llm-chip ${selectedProvider === p.id ? 'active' : ''} ${!isUsable ? 'disabled' : ''}`}
              onClick={() => {
                if (isUsable) {
                  onSelectProvider(p.id);
                  onSelectModel(p.defaultModel);
                }
              }}
              title={
                isDead
                  ? `${p.name} — quota exceeded or key invalid`
                  : !p.configured
                    ? `${p.name} — No API key configured`
                    : p.healthy === true
                      ? `${p.name} — ✓ verified`
                      : p.name
              }
            >
              <span className={`provider-dot ${p.id}`} />
              {p.name}
              {isDead && ' ⚠️'}
              {!p.configured && ' 🔒'}
              {p.healthy === true && ' ✓'}
            </button>
          );
        })}

        {/* Claude Desktop info */}
        <button
          className="llm-chip"
          title="Claude Desktop connects via MCP — see connection instructions"
          onClick={() => {
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                content:
                  '**Claude Desktop Connection**\n\n' +
                  'Claude Desktop connects to Unreal Engine via MCP (stdio), not through this web UI.\n\n' +
                  'Add this to your Claude Desktop config (`claude_desktop_config.json`):\n\n' +
                  '```json\n' +
                  '{\n' +
                  '  "mcpServers": {\n' +
                  '    "unreal-mcp": {\n' +
                  '      "command": "node",\n' +
                  '      "args": ["c:/Users/arun/Documents/antigravity/unreal-mcp/mcp-server.js"]\n' +
                  '    }\n' +
                  '  }\n' +
                  '}\n' +
                  '```\n\n' +
                  'Then restart Claude Desktop. You\'ll see Unreal tools appear in the tools menu.',
                actions: [],
              },
            ]);
          }}
        >
          <span className="provider-dot claude" />
          Claude Desktop
          <span style={{ fontSize: '10px', opacity: 0.7 }}>MCP</span>
        </button>

        {/* Model selector */}
        {currentProviderInfo?.configured && currentProviderInfo.models && (
          <select
            className="model-select"
            value={selectedModel}
            onChange={(e) => onSelectModel(e.target.value)}
          >
            {currentProviderInfo.models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        )}
      </div>

      {/* Memory Bar */}
      {messages.length > 0 && (
        <div className="memory-bar">
          <div className="memory-info">
            <span className="memory-badge">🧠 {memoryCount} msgs in memory</span>
            {isProviderSwitch && (
              <span className="handoff-badge">
                🔄 Switching to {PROVIDER_NAMES[selectedProvider] || selectedProvider} — context will be carried over
              </span>
            )}
            {totalTokensUsed > 0 && (
              <span className="token-badge">
                📊 {totalTokensUsed.toLocaleString()} tokens used
              </span>
            )}
            {/* Per-provider token breakdown */}
            {Object.entries(tokenUsage).map(([prov, t]) =>
              t.total > 0 ? (
                <span
                  key={prov}
                  className="token-provider-badge"
                  style={{ borderColor: PROVIDER_COLORS[prov] || '#666', color: PROVIDER_COLORS[prov] || '#666' }}
                >
                  {PROVIDER_NAMES[prov]}: {t.total.toLocaleString()}
                </span>
              ) : null
            )}
          </div>
          <button className="memory-clear-btn" onClick={clearMemory} title="Clear conversation and memory">
            🗑️
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="empty-state">
            <div className="icon">💬</div>
            <h3>Start a conversation</h3>
            <p>
              Ask AI to create objects, modify your scene, or run Python in Unreal Engine.
              Switch between AI providers anytime — your conversation memory carries over.
              {!ueConnected && (
                <><br /><br />⚠️ UE5 is not connected. Start Unreal Editor with Remote Control API enabled.</>
              )}
            </p>
          </div>
        )}

        {messages.map((msg, i) => {
          // Handoff separator
          if (msg.isHandoff) {
            return (
              <div key={i} className="handoff-divider">
                <div className="handoff-line" />
                <span className="handoff-label">
                  <span className="provider-dot-inline" style={{ background: PROVIDER_COLORS[msg.fromProvider] }} />
                  {PROVIDER_NAMES[msg.fromProvider]}
                  <span style={{ margin: '0 6px' }}>→</span>
                  <span className="provider-dot-inline" style={{ background: PROVIDER_COLORS[msg.toProvider] }} />
                  {PROVIDER_NAMES[msg.toProvider]}
                </span>
                <div className="handoff-line" />
              </div>
            );
          }

          // Error messages with switch suggestions
          if (msg.isError && msg.alternatives?.length > 0) {
            return (
              <div key={i} className="chat-message assistant">
                <div className="msg-avatar assistant">⚠️</div>
                <div>
                  <div className="msg-content msg-error">
                    {renderMessageContent(msg.content)}
                  </div>
                  <div className="error-alternatives">
                    <span className="alt-label">Switch to:</span>
                    {msg.alternatives.map((alt) => (
                      <button
                        key={alt.id}
                        className="alt-provider-btn"
                        onClick={() => switchToProvider(alt.id)}
                        style={{ borderColor: PROVIDER_COLORS[alt.id] }}
                      >
                        <span className="provider-dot-inline" style={{ background: PROVIDER_COLORS[alt.id] }} />
                        {alt.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div key={i} className={`chat-message ${msg.role}`}>
              <div className={`msg-avatar ${msg.role}`}>
                {msg.role === 'user' ? '👤' : '🤖'}
              </div>
              <div>
                {/* Provider badge on assistant messages */}
                {msg.role === 'assistant' && msg.provider && (
                  <div className="msg-provider-badge" style={{ color: PROVIDER_COLORS[msg.provider] }}>
                    <span className="provider-dot-inline" style={{ background: PROVIDER_COLORS[msg.provider] }} />
                    {PROVIDER_NAMES[msg.provider] || msg.provider}
                    {msg.model && <span className="msg-model-name">{msg.model}</span>}
                  </div>
                )}
                <div className={`msg-content ${msg.isError ? 'msg-error' : ''}`}>
                  {renderMessageContent(msg.content)}
                </div>
                {msg.actions?.length > 0 && (
                  <div className="msg-actions">
                    {msg.actions.map((action, j) => (
                      <button
                        key={j}
                        className={`action-btn ${action.executed ? 'executed' : ''}`}
                        onClick={() => executeAction(i, j)}
                        disabled={action.executed}
                      >
                        {action.executed ? '✓' : '▶'}
                        {action.action}
                        {action.params?.name ? ` (${action.params.name})` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="chat-message assistant">
            <div className="msg-avatar assistant">🤖</div>
            <div className="msg-content">
              <div className="typing-indicator">
                <div className="dot" />
                <div className="dot" />
                <div className="dot" />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="chat-input-area">
        <div className="chat-input-wrapper">
          <textarea
            ref={inputRef}
            className="chat-input"
            placeholder={
              !selectedProvider
                ? 'Select an LLM provider above...'
                : `Ask ${PROVIDER_NAMES[selectedProvider] || selectedProvider} to control Unreal Engine...`
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!selectedProvider || loading}
            rows={1}
          />
          <button
            className="send-btn"
            onClick={handleSend}
            disabled={!input.trim() || loading || !selectedProvider}
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
