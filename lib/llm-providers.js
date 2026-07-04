/**
 * Multi-LLM Provider
 * ──────────────────
 * Unified interface for OpenAI GPT, Google Gemini, and Groq.
 * Each provider supports chat with a system prompt that describes UE5 tools.
 * 
 * Features:
 *   - Rate limit / quota detection for all providers
 *   - Structured error responses with provider-switch suggestions
 */

// ── System prompt for all LLMs ──────────────────────────────────────────────
const UE5_SYSTEM_PROMPT = `You are an AI assistant that controls Unreal Engine 5 through natural language commands.
You can perform actions in UE5 by responding with JSON action blocks.

Available actions:

1. SPAWN_ACTOR — Spawn a new actor
   {"action": "SPAWN_ACTOR", "params": {"type": "Cube|Sphere|Cylinder|Cone|Plane|PointLight|DirectionalLight|SpotLight|CameraActor", "name": "MyActor", "location": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1]}}

2. DELETE_ACTOR — Remove an actor
   {"action": "DELETE_ACTOR", "params": {"name": "ActorLabel"}}

3. SET_TRANSFORM — Move/rotate/scale an actor
   {"action": "SET_TRANSFORM", "params": {"name": "ActorLabel", "location": [x,y,z], "rotation": [p,y,r], "scale": [x,y,z]}}

4. SET_MATERIAL — Apply color to an actor
   {"action": "SET_MATERIAL", "params": {"name": "ActorLabel", "color": [r,g,b,a], "metallic": 0.0, "roughness": 0.5}}

5. LIST_ACTORS — Get all actors in the scene
   {"action": "LIST_ACTORS"}

6. EXECUTE_PYTHON — Run arbitrary Python in UE5
   {"action": "EXECUTE_PYTHON", "params": {"code": "import unreal; ..."}}

7. TAKE_SCREENSHOT — Capture the viewport
   {"action": "TAKE_SCREENSHOT", "params": {"filepath": "C:/path/to/screenshot.png"}}

8. SAVE_LEVEL — Save the current level
   {"action": "SAVE_LEVEL"}

When you want to perform an action, include a JSON block wrapped in \`\`\`json markers.
You can include multiple actions — one JSON block per action.
Always explain what you're doing in natural language before or after the action.
UE5 uses centimeters for units. Z is up. Rotations are in degrees (pitch, yaw, roll).`;


// ── Error Classifier ────────────────────────────────────────────────────────

/**
 * Parse an API error response and classify it.
 * Returns a structured error with type, so the frontend can react.
 */
function classifyError(status, errorBody, providerName) {
  let parsed = {};
  try {
    parsed = typeof errorBody === "string" ? JSON.parse(errorBody) : errorBody;
  } catch { /* raw text */ }

  const errMsg = parsed?.error?.message || parsed?.error?.status || errorBody;

  // ── Rate Limit (429) ──────────────────────────────────────────────────
  if (status === 429) {
    // Check for quota exhaustion vs temporary rate limit
    const isQuota =
      /quota/i.test(errMsg) ||
      /insufficient_quota/i.test(parsed?.error?.type || "") ||
      /RESOURCE_EXHAUSTED/i.test(parsed?.error?.status || "") ||
      /rate_limit_exceeded/i.test(parsed?.error?.code || "");

    return {
      type: isQuota ? "quota_exceeded" : "rate_limited",
      provider: providerName,
      message: isQuota
        ? `${providerName} API quota exceeded. You've hit your usage limit or free tier cap.`
        : `${providerName} rate limited. Too many requests — wait a moment or switch providers.`,
      retryAfter: parsed?.error?.retry_after || null,
      raw: errMsg,
    };
  }

  // ── Auth errors (401, 403) ────────────────────────────────────────────
  if (status === 401 || status === 403) {
    return {
      type: "auth_error",
      provider: providerName,
      message: `${providerName} API key is invalid or expired. Check your .env file.`,
      raw: errMsg,
    };
  }

  // ── Context length exceeded ───────────────────────────────────────────
  if (
    status === 400 &&
    (/context.*length|max.*tokens|too.*long/i.test(errMsg))
  ) {
    return {
      type: "context_overflow",
      provider: providerName,
      message: `Conversation too long for ${providerName}. Try clearing chat or switching to a model with a larger context window.`,
      raw: errMsg,
    };
  }

  // ── Generic error ─────────────────────────────────────────────────────
  return {
    type: "api_error",
    provider: providerName,
    message: `${providerName} API error (${status}): ${errMsg}`,
    raw: errMsg,
  };
}


// ── OpenAI GPT Provider ─────────────────────────────────────────────────────

class OpenAIProvider {
  constructor(apiKey, model = "gpt-4o") {
    this.apiKey = apiKey;
    this.model = model;
    this.name = "OpenAI";
    this.baseUrl = "https://api.openai.com/v1";
  }

  async chat(messages, systemPrompt = UE5_SYSTEM_PROMPT) {
    const body = {
      model: this.model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
      temperature: 0.7,
      max_tokens: 4096,
    };

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text();
      const classified = classifyError(res.status, err, "OpenAI");
      const error = new Error(classified.message);
      error.classified = classified;
      throw error;
    }

    const data = await res.json();
    return {
      content: data.choices[0].message.content,
      model: data.model,
      usage: data.usage,
      provider: "openai",
    };
  }
}


// ── Google Gemini Provider ──────────────────────────────────────────────────

class GeminiProvider {
  constructor(apiKey, model = "gemini-2.0-flash") {
    this.apiKey = apiKey;
    this.model = model;
    this.name = "Gemini";
    this.baseUrl = "https://generativelanguage.googleapis.com/v1beta";
  }

  async chat(messages, systemPrompt = UE5_SYSTEM_PROMPT) {
    // Convert OpenAI-style messages to Gemini format
    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const body = {
      contents,
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 4096,
      },
    };

    const res = await fetch(
      `${this.baseUrl}/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      const err = await res.text();
      const classified = classifyError(res.status, err, "Gemini");
      const error = new Error(classified.message);
      error.classified = classified;
      throw error;
    }

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return {
      content: text,
      model: this.model,
      usage: data.usageMetadata || {},
      provider: "gemini",
    };
  }
}


// ── Groq Provider ───────────────────────────────────────────────────────────

class GroqProvider {
  constructor(apiKey, model = "llama-3.3-70b-versatile") {
    this.apiKey = apiKey;
    this.model = model;
    this.name = "Groq";
    this.baseUrl = "https://api.groq.com/openai/v1";
  }

  async chat(messages, systemPrompt = UE5_SYSTEM_PROMPT) {
    const body = {
      model: this.model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
      temperature: 0.7,
      max_tokens: 4096,
    };

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text();
      const classified = classifyError(res.status, err, "Groq");
      const error = new Error(classified.message);
      error.classified = classified;
      throw error;
    }

    const data = await res.json();
    return {
      content: data.choices[0].message.content,
      model: data.model,
      usage: data.usage,
      provider: "groq",
    };
  }
}


// ── Provider Factory ────────────────────────────────────────────────────────

export function createProvider(providerName, apiKey, model) {
  switch (providerName.toLowerCase()) {
    case "openai":
    case "gpt":
      return new OpenAIProvider(apiKey, model || "gpt-4o");
    case "gemini":
    case "google":
      return new GeminiProvider(apiKey, model || "gemini-2.0-flash");
    case "groq":
      return new GroqProvider(apiKey, model || "llama-3.3-70b-versatile");
    default:
      throw new Error(`Unknown provider: ${providerName}`);
  }
}

// Store health status of each provider (updated by validateProviders)
const providerHealth = {
  openai: { healthy: null, error: null },
  gemini: { healthy: null, error: null },
  groq: { healthy: null, error: null },
};

/**
 * Test each API key with a minimal request at startup.
 * Marks providers as healthy/unhealthy so the frontend can auto-select a working one.
 */
export async function validateProviders(env) {
  console.log("  ⏳ Validating API keys...\n");

  // Test OpenAI
  if (env.OPENAI_API_KEY && !env.OPENAI_API_KEY.includes("your-")) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: "hi" }],
          max_tokens: 1,
        }),
      });
      if (res.ok) {
        providerHealth.openai = { healthy: true, error: null };
        console.log("  ✅ OpenAI — key valid");
      } else {
        const err = await res.text();
        const classified = classifyError(res.status, err, "OpenAI");
        providerHealth.openai = { healthy: false, error: classified.type };
        console.log(`  ❌ OpenAI — ${classified.message}`);
      }
    } catch (e) {
      providerHealth.openai = { healthy: false, error: "network_error" };
      console.log(`  ❌ OpenAI — network error: ${e.message}`);
    }
  }

  // Test Gemini
  if (env.GEMINI_API_KEY && !env.GEMINI_API_KEY.includes("your-")) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "hi" }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
        }
      );
      if (res.ok) {
        providerHealth.gemini = { healthy: true, error: null };
        console.log("  ✅ Gemini — key valid");
      } else {
        const err = await res.text();
        const classified = classifyError(res.status, err, "Gemini");
        providerHealth.gemini = { healthy: false, error: classified.type };
        console.log(`  ❌ Gemini — ${classified.message}`);
      }
    } catch (e) {
      providerHealth.gemini = { healthy: false, error: "network_error" };
      console.log(`  ❌ Gemini — network error: ${e.message}`);
    }
  }

  // Test Groq
  if (env.GROQ_API_KEY && !env.GROQ_API_KEY.includes("your-")) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [{ role: "user", content: "hi" }],
          max_tokens: 1,
        }),
      });
      if (res.ok) {
        providerHealth.groq = { healthy: true, error: null };
        console.log("  ✅ Groq — key valid");
      } else {
        const err = await res.text();
        const classified = classifyError(res.status, err, "Groq");
        providerHealth.groq = { healthy: false, error: classified.type };
        console.log(`  ❌ Groq — ${classified.message}`);
      }
    } catch (e) {
      providerHealth.groq = { healthy: false, error: "network_error" };
      console.log(`  ❌ Groq — network error: ${e.message}`);
    }
  }

  console.log("");
}

export function getAvailableProviders(env) {
  const providers = [];
  if (env.OPENAI_API_KEY && !env.OPENAI_API_KEY.includes("your-")) {
    providers.push({
      id: "openai",
      name: "OpenAI GPT",
      models: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
      defaultModel: "gpt-4o",
      configured: true,
      healthy: providerHealth.openai.healthy,
      healthError: providerHealth.openai.error,
    });
  } else {
    providers.push({ id: "openai", name: "OpenAI GPT", configured: false });
  }

  if (env.GEMINI_API_KEY && !env.GEMINI_API_KEY.includes("your-")) {
    providers.push({
      id: "gemini",
      name: "Google Gemini",
      models: ["gemini-2.0-flash", "gemini-2.5-pro", "gemini-2.5-flash"],
      defaultModel: "gemini-2.0-flash",
      configured: true,
      healthy: providerHealth.gemini.healthy,
      healthError: providerHealth.gemini.error,
    });
  } else {
    providers.push({ id: "gemini", name: "Google Gemini", configured: false });
  }

  if (env.GROQ_API_KEY && !env.GROQ_API_KEY.includes("your-")) {
    providers.push({
      id: "groq",
      name: "Groq",
      models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"],
      defaultModel: "llama-3.3-70b-versatile",
      configured: true,
      healthy: providerHealth.groq.healthy,
      healthError: providerHealth.groq.error,
    });
  } else {
    providers.push({ id: "groq", name: "Groq", configured: false });
  }

  return providers;
}

export { UE5_SYSTEM_PROMPT, OpenAIProvider, GeminiProvider, GroqProvider };
