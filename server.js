/**
 * Unreal MCP — Express API Server
 * ────────────────────────────────
 * REST API for the React frontend + WebSocket for real-time updates.
 * Proxies commands to UE5 and LLM providers.
 *
 * Features:
 *   - Conversation memory that persists across provider switches
 *   - Handoff context injection when switching AI providers mid-conversation
 *   - Rate limit / quota detection with structured errors
 *   - Token usage tracking
 */

import "dotenv/config";
import express from "express";
import cors from "cors";
import { WebSocketServer } from "ws";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { UnrealBridge } from "./lib/ue-bridge.js";
import { createProvider, getAvailableProviders, validateProviders } from "./lib/llm-providers.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || "3001", 10);

// ── UE5 Bridge ───────────────────────────────────────────────────────────────
const bridge = new UnrealBridge(
  process.env.UE_HOST || "127.0.0.1",
  parseInt(process.env.UE_HTTP_PORT || "30010", 10)
);

// ── Conversation Memory ──────────────────────────────────────────────────────
// Server-side memory store — survives page refreshes
const conversationStore = {
  messages: [],          // Full message history [{role, content, provider, model, timestamp}]
  lastProvider: null,    // Track which provider was used last
  totalTokens: {},       // Token usage per provider {openai: {prompt: N, completion: N}, ...}
  createdAt: Date.now(),
};

function addToMemory(msg) {
  conversationStore.messages.push({
    ...msg,
    timestamp: Date.now(),
  });
  // Keep last 100 messages to prevent unlimited growth
  if (conversationStore.messages.length > 100) {
    conversationStore.messages = conversationStore.messages.slice(-100);
  }
}

function trackTokens(provider, usage) {
  if (!usage) return;
  if (!conversationStore.totalTokens[provider]) {
    conversationStore.totalTokens[provider] = { prompt: 0, completion: 0, total: 0 };
  }
  const t = conversationStore.totalTokens[provider];
  t.prompt += usage.prompt_tokens || usage.promptTokenCount || 0;
  t.completion += usage.completion_tokens || usage.candidatesTokenCount || 0;
  t.total += usage.total_tokens || (usage.promptTokenCount || 0) + (usage.candidatesTokenCount || 0);
}

/**
 * Build a handoff context message when switching providers.
 * Summarizes what the previous AI said so the new AI has full context.
 */
function buildHandoffContext(previousProvider, newProvider) {
  const providerNames = {
    openai: "OpenAI GPT",
    gemini: "Google Gemini",
    groq: "Groq",
  };

  const prevName = providerNames[previousProvider] || previousProvider;
  const newName = providerNames[newProvider] || newProvider;

  // Get last few meaningful messages for context
  const recentMsgs = conversationStore.messages
    .filter((m) => m.role !== "system")
    .slice(-6);

  if (recentMsgs.length === 0) return null;

  const recap = recentMsgs
    .map((m) => {
      const who = m.role === "user" ? "User" : `AI (${providerNames[m.provider] || "assistant"})`;
      const text = m.content.length > 300
        ? m.content.substring(0, 300) + "..."
        : m.content;
      return `${who}: ${text}`;
    })
    .join("\n\n");

  return (
    `[HANDOFF] The user has switched from ${prevName} to you (${newName}). ` +
    `Continue the conversation seamlessly. Here's the recent context:\n\n${recap}\n\n` +
    `Continue from where ${prevName} left off. Don't repeat what was already said.`
  );
}


// ── Express App ──────────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());

// Serve React build in production
const clientBuild = join(__dirname, "client", "dist");
if (existsSync(clientBuild)) {
  app.use(express.static(clientBuild));
}

// ── API Routes ───────────────────────────────────────────────────────────────

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: Date.now() });
});

// UE5 connection status
app.get("/api/ue/status", async (_req, res) => {
  try {
    const result = await bridge.ping();
    res.json(result);
  } catch (err) {
    res.json({ connected: false, error: err.message });
  }
});

// List actors
app.get("/api/ue/actors", async (_req, res) => {
  try {
    const result = await bridge.getSceneActors();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Spawn actor
app.post("/api/ue/spawn", async (req, res) => {
  try {
    const { type, name, location, rotation, scale } = req.body;
    const result = await bridge.spawnActor(type, name, location, rotation, scale);
    res.json(result);
    broadcast({ event: "actor_spawned", data: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete actor
app.post("/api/ue/delete", async (req, res) => {
  try {
    const { name } = req.body;
    const result = await bridge.deleteActor(name);
    res.json(result);
    broadcast({ event: "actor_deleted", data: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Set transform
app.post("/api/ue/transform", async (req, res) => {
  try {
    const { name, location, rotation, scale } = req.body;
    const result = await bridge.setActorTransform(name, location, rotation, scale);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Set material
app.post("/api/ue/material", async (req, res) => {
  try {
    const { name, color, metallic, roughness } = req.body;
    const result = await bridge.setMaterial(name, color, metallic, roughness);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Execute Python
app.post("/api/ue/python", async (req, res) => {
  try {
    const { code } = req.body;
    const result = await bridge.executePython(code);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Take screenshot
app.post("/api/ue/screenshot", async (req, res) => {
  try {
    const { filepath } = req.body;
    const result = await bridge.takeScreenshot(filepath);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save level
app.post("/api/ue/save", async (_req, res) => {
  try {
    const result = await bridge.saveLevel();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get assets
app.get("/api/ue/assets", async (req, res) => {
  try {
    const path = req.query.path || "/Game";
    const result = await bridge.getAssets(path);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── LLM Routes ───────────────────────────────────────────────────────────────

// Get available providers
app.get("/api/llm/providers", (_req, res) => {
  res.json(getAvailableProviders(process.env));
});

// Get conversation memory
app.get("/api/chat/memory", (_req, res) => {
  res.json({
    messageCount: conversationStore.messages.length,
    lastProvider: conversationStore.lastProvider,
    totalTokens: conversationStore.totalTokens,
    createdAt: conversationStore.createdAt,
    messages: conversationStore.messages,
  });
});

// Clear conversation memory
app.post("/api/chat/memory/clear", (_req, res) => {
  conversationStore.messages = [];
  conversationStore.lastProvider = null;
  conversationStore.totalTokens = {};
  conversationStore.createdAt = Date.now();
  res.json({ cleared: true });
});

// Chat with LLM (with memory + handoff + rate limit detection)
app.post("/api/chat", async (req, res) => {
  try {
    const { messages, provider: providerName, model } = req.body;

    if (!messages || !providerName) {
      return res.status(400).json({ error: "Missing messages or provider" });
    }

    // Resolve API key
    const keyMap = {
      openai: process.env.OPENAI_API_KEY,
      gemini: process.env.GEMINI_API_KEY,
      groq: process.env.GROQ_API_KEY,
    };
    const apiKey = keyMap[providerName];
    if (!apiKey || apiKey.includes("your-")) {
      return res.status(400).json({
        error: `No API key configured for ${providerName}. Update your .env file.`,
        errorType: "auth_error",
      });
    }

    // Store the user's message in memory
    const lastUserMsg = messages[messages.length - 1];
    if (lastUserMsg?.role === "user") {
      addToMemory({ role: "user", content: lastUserMsg.content, provider: null });
    }

    // Build the message list for the LLM
    let llmMessages = [...messages];

    // If switching providers, inject handoff context
    const switchedProvider =
      conversationStore.lastProvider &&
      conversationStore.lastProvider !== providerName &&
      conversationStore.messages.length > 1;

    if (switchedProvider) {
      const handoff = buildHandoffContext(conversationStore.lastProvider, providerName);
      if (handoff) {
        // Insert the handoff as a system-like message before the latest user message
        llmMessages = [
          { role: "user", content: handoff },
          { role: "assistant", content: "Understood, I'll continue the conversation seamlessly." },
          ...llmMessages,
        ];
      }
    }

    const provider = createProvider(providerName, apiKey, model);
    const result = await provider.chat(llmMessages);

    // Store assistant response in memory
    addToMemory({
      role: "assistant",
      content: result.content,
      provider: providerName,
      model: result.model,
    });

    // Track token usage
    trackTokens(providerName, result.usage);
    conversationStore.lastProvider = providerName;

    // Parse actions from the response
    const actions = parseActions(result.content);

    res.json({
      ...result,
      actions,
      // Include memory metadata so the frontend can display it
      memory: {
        messageCount: conversationStore.messages.length,
        switchedFrom: switchedProvider ? conversationStore.lastProvider : null,
        totalTokens: conversationStore.totalTokens,
      },
    });
  } catch (err) {
    // Check for classified error (rate limit, quota, etc.)
    if (err.classified) {
      const c = err.classified;

      // Get available alternative providers
      const availableProviders = getAvailableProviders(process.env)
        .filter((p) => p.configured && p.id !== c.provider.toLowerCase());

      return res.status(c.type === "rate_limited" ? 429 : 400).json({
        error: c.message,
        errorType: c.type,
        provider: c.provider,
        retryAfter: c.retryAfter,
        alternatives: availableProviders.map((p) => ({
          id: p.id,
          name: p.name,
          defaultModel: p.defaultModel,
        })),
      });
    }

    res.status(500).json({ error: err.message, errorType: "api_error" });
  }
});

// Execute an action returned by LLM
app.post("/api/chat/execute", async (req, res) => {
  try {
    const { action, params } = req.body;
    let result;

    switch (action) {
      case "SPAWN_ACTOR":
        result = await bridge.spawnActor(params.type, params.name, params.location, params.rotation, params.scale);
        break;
      case "DELETE_ACTOR":
        result = await bridge.deleteActor(params.name);
        break;
      case "SET_TRANSFORM":
        result = await bridge.setActorTransform(params.name, params.location, params.rotation, params.scale);
        break;
      case "SET_MATERIAL":
        result = await bridge.setMaterial(params.name, params.color, params.metallic, params.roughness);
        break;
      case "LIST_ACTORS":
        result = await bridge.getSceneActors();
        break;
      case "EXECUTE_PYTHON":
        result = await bridge.executePython(params.code);
        break;
      case "TAKE_SCREENSHOT":
        result = await bridge.takeScreenshot(params.filepath);
        break;
      case "SAVE_LEVEL":
        result = await bridge.saveLevel();
        break;
      default:
        result = { error: `Unknown action: ${action}` };
    }

    res.json(result);
    broadcast({ event: "action_executed", data: { action, result } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Action Parser ────────────────────────────────────────────────────────────
function parseActions(content) {
  const actions = [];
  const regex = /```json\s*\n?([\s\S]*?)\n?```/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      if (parsed.action) {
        actions.push(parsed);
      }
    } catch { /* skip invalid JSON */ }
  }
  return actions;
}

// ── SPA fallback ─────────────────────────────────────────────────────────────
if (existsSync(clientBuild)) {
  app.get("*", (_req, res) => {
    res.sendFile(join(clientBuild, "index.html"));
  });
}

// ── HTTP + WebSocket Server ──────────────────────────────────────────────────
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

const clients = new Set();

wss.on("connection", (ws) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.send(JSON.stringify({ event: "connected", data: { timestamp: Date.now() } }));
});

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(data);
  }
}

// ── Start ────────────────────────────────────────────────────────────────────
async function startServer() {
  // Validate API keys before starting
  await validateProviders(process.env);

  httpServer.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n  ❌ Port ${PORT} is already in use!`);
      console.error(`  ➡  Run this to free it:  npx kill-port ${PORT}`);
      console.error(`  ➡  Or in PowerShell:     Stop-Process -Id (Get-NetTCPConnection -LocalPort ${PORT}).OwningProcess -Force\n`);
    } else {
      console.error(`\n  ❌ Server error: ${err.message}\n`);
    }
    process.exit(1);
  });

  httpServer.listen(PORT, () => {
    console.log(`\n  ╔══════════════════════════════════════════╗`);
    console.log(`  ║   Unreal MCP — API Server                ║`);
    console.log(`  ╠══════════════════════════════════════════╣`);
    console.log(`  ║   API:   http://localhost:${PORT}/api      ║`);
    console.log(`  ║   WS:    ws://localhost:${PORT}/ws         ║`);
    console.log(`  ║   UE5:   ${bridge.httpBase}       ║`);
    console.log(`  ╚══════════════════════════════════════════╝\n`);
  });
}

startServer();

