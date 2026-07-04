#!/usr/bin/env node

/**
 * Unreal Engine MCP Server (stdio)
 * ─────────────────────────────────
 * Connects Claude Desktop (or any MCP client) to Unreal Engine 5.
 *
 * Flow:  Claude Desktop ──stdio──▶ this server ──HTTP/TCP──▶ Unreal Engine 5
 *
 * Configure in Claude Desktop:
 * {
 *   "mcpServers": {
 *     "unreal-mcp": {
 *       "command": "node",
 *       "args": ["c:/Users/arun/Documents/antigravity/unreal-mcp/mcp-server.js"]
 *     }
 *   }
 * }
 */

import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { UnrealBridge } from "./lib/ue-bridge.js";

// ── Config ───────────────────────────────────────────────────────────────────
const UE_HOST = process.env.UE_HOST || "127.0.0.1";
const UE_HTTP_PORT = parseInt(process.env.UE_HTTP_PORT || "30010", 10);

const bridge = new UnrealBridge(UE_HOST, UE_HTTP_PORT);

// Helper: wrap result for MCP
function mcpResult(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

async function mcpCall(fn) {
  try {
    const result = await fn();
    return mcpResult(result);
  } catch (err) {
    return mcpResult({ error: err.message });
  }
}

// ── MCP Server ───────────────────────────────────────────────────────────────
const server = new McpServer({
  name: "unreal-mcp",
  version: "1.0.0",
});

// ── Tool: ping ───────────────────────────────────────────────────────────────
server.tool(
  "unreal_ping",
  "Check connection to Unreal Engine 5. Returns engine info if connected.",
  {},
  async () => mcpCall(() => bridge.ping())
);

// ── Tool: list_actors ────────────────────────────────────────────────────────
server.tool(
  "unreal_list_actors",
  "List all actors in the current UE5 level with their names, classes, locations, rotations, and scales.",
  {},
  async () => mcpCall(() => bridge.getSceneActors())
);

// ── Tool: spawn_actor ────────────────────────────────────────────────────────
server.tool(
  "unreal_spawn_actor",
  "Spawn a new actor in the UE5 level. Types: Cube, Sphere, Cylinder, Cone, Plane, PointLight, DirectionalLight, SpotLight, CameraActor.",
  {
    type: z.string().default("Cube").describe("Actor type"),
    name: z.string().optional().describe("Display name/label"),
    location: z.array(z.number()).length(3).default([0, 0, 0]).describe("[x, y, z] in centimeters"),
    rotation: z.array(z.number()).length(3).default([0, 0, 0]).describe("[pitch, yaw, roll] in degrees"),
    scale: z.array(z.number()).length(3).default([1, 1, 1]).describe("[x, y, z] scale"),
  },
  async (params) => mcpCall(() => bridge.spawnActor(params.type, params.name, params.location, params.rotation, params.scale))
);

// ── Tool: delete_actor ───────────────────────────────────────────────────────
server.tool(
  "unreal_delete_actor",
  "Delete an actor from the level by its label/name.",
  { name: z.string().describe("Actor label to delete") },
  async ({ name }) => mcpCall(() => bridge.deleteActor(name))
);

// ── Tool: set_transform ──────────────────────────────────────────────────────
server.tool(
  "unreal_set_transform",
  "Set the transform (location/rotation/scale) of an actor.",
  {
    name: z.string().describe("Actor label"),
    location: z.array(z.number()).length(3).optional().describe("[x, y, z] in cm"),
    rotation: z.array(z.number()).length(3).optional().describe("[pitch, yaw, roll] degrees"),
    scale: z.array(z.number()).length(3).optional().describe("[x, y, z] scale"),
  },
  async (params) => mcpCall(() => bridge.setActorTransform(params.name, params.location, params.rotation, params.scale))
);

// ── Tool: set_material ───────────────────────────────────────────────────────
server.tool(
  "unreal_set_material",
  "Set the material color/properties of a mesh actor.",
  {
    name: z.string().describe("Actor label"),
    color: z.array(z.number()).length(4).default([1, 0, 0, 1]).describe("[R, G, B, A] 0-1"),
    metallic: z.number().min(0).max(1).default(0).describe("Metallic value"),
    roughness: z.number().min(0).max(1).default(0.5).describe("Roughness value"),
  },
  async (params) => mcpCall(() => bridge.setMaterial(params.name, params.color, params.metallic, params.roughness))
);

// ── Tool: execute_python ─────────────────────────────────────────────────────
server.tool(
  "unreal_execute_python",
  "Execute arbitrary Python code inside Unreal Engine 5. Has access to the 'unreal' module.",
  { code: z.string().describe("Python code to execute") },
  async ({ code }) => mcpCall(() => bridge.executePython(code))
);

// ── Tool: get_assets ─────────────────────────────────────────────────────────
server.tool(
  "unreal_get_assets",
  "List assets in a content browser path.",
  { path: z.string().default("/Game").describe("Content path to list") },
  async ({ path }) => mcpCall(() => bridge.getAssets(path))
);

// ── Tool: take_screenshot ────────────────────────────────────────────────────
server.tool(
  "unreal_take_screenshot",
  "Capture a screenshot of the UE5 viewport.",
  { filepath: z.string().optional().describe("Output file path") },
  async ({ filepath }) => mcpCall(() => bridge.takeScreenshot(filepath))
);

// ── Tool: save_level ─────────────────────────────────────────────────────────
server.tool(
  "unreal_save_level",
  "Save the current level in UE5.",
  {},
  async () => mcpCall(() => bridge.saveLevel())
);

// ── Tool: get_property ───────────────────────────────────────────────────────
server.tool(
  "unreal_get_property",
  "Read a property from a UObject via Remote Control API.",
  {
    objectPath: z.string().describe("Full object path in UE5"),
    propertyName: z.string().describe("Property name to read"),
  },
  async ({ objectPath, propertyName }) => mcpCall(() => bridge.getProperty(objectPath, propertyName))
);

// ── Tool: set_property ───────────────────────────────────────────────────────
server.tool(
  "unreal_set_property",
  "Write a property on a UObject via Remote Control API.",
  {
    objectPath: z.string().describe("Full object path in UE5"),
    propertyName: z.string().describe("Property name to set"),
    value: z.any().describe("Value to set"),
  },
  async ({ objectPath, propertyName, value }) => mcpCall(() => bridge.setProperty(objectPath, propertyName, value))
);

// ── Tool: call_function ──────────────────────────────────────────────────────
server.tool(
  "unreal_call_function",
  "Call a UFUNCTION on a UObject via Remote Control API.",
  {
    objectPath: z.string().describe("Full object path"),
    functionName: z.string().describe("Function name"),
    parameters: z.record(z.any()).default({}).describe("Function parameters"),
  },
  async (params) => mcpCall(() => bridge.callFunction(params.objectPath, params.functionName, params.parameters))
);

// ── Start ────────────────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Unreal MCP Server running — waiting for Claude Desktop...");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
