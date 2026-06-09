import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";

// ── MCP JSON-RPC client ──────────────────────────────────────────────

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface McpToolContent {
  type: string;
  text?: string;
}

interface McpCallResult {
  content?: McpToolContent[];
  isError?: boolean;
}

class McpClient {
  private proc: ChildProcess | null = null;
  private reqId = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private buffer = "";

  constructor(private projectDir: string) {}

  async start(): Promise<void> {
    return new Promise((resolvePromise, rejectPromise) => {
      const proc = spawn("codegraph", ["serve", "--mcp"], {
        cwd: this.projectDir,
        stdio: ["pipe", "pipe", "pipe"],
        shell: true,
      });
      this.proc = proc;
      let started = false;

      proc.stdout?.on("data", (chunk: Buffer) => {
        this.buffer += chunk.toString();
        this.processBuffer();
      });

      proc.stderr?.on("data", (chunk: Buffer) => {
        // codegraph logs non-essential info to stderr
        const text = chunk.toString();
        if (/error|fail|exception/i.test(text)) {
          console.error("[codegraph-mcp:stderr]", text);
        }
      });

      proc.on("error", (err) => {
        if (!started) { started = true; rejectPromise(err); }
      });

      proc.on("exit", (code) => {
        if (!started) { started = true; rejectPromise(new Error(`codegraph exited with code ${code}`)); }
        for (const [, p] of this.pending) p.reject(new Error("codegraph process exited"));
        this.pending.clear();
      });

      // Initialize MCP session (no notifications/initialized — codegraph doesn't support it)
      this.request("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "pi-coding-agent", version: "1.0" },
      })
        .then(() => { started = true; resolvePromise(); })
        .catch((err) => { if (!started) { started = true; rejectPromise(err); } });
    });
  }

  private processBuffer(): void {
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const response: JsonRpcResponse = JSON.parse(trimmed);
        const pending = this.pending.get(response.id as number);
        if (pending) {
          this.pending.delete(response.id as number);
          if (response.error) pending.reject(new Error(response.error.message));
          else pending.resolve(response.result);
        }
      } catch { /* partial line */ }
    }
  }

  private async request(method: string, params?: unknown): Promise<unknown> {
    const id = ++this.reqId;
    return new Promise((resolvePromise, rejectPromise) => {
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
      const req: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
      this.proc?.stdin?.write(JSON.stringify(req) + "\n");
    });
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const result = await this.request("tools/call", { name, arguments: args });
    return result as McpCallResult;
  }

  async stop(): Promise<void> {
    if (this.proc) { this.proc.kill(); this.proc = null; }
  }
}

// ── Pi Extension (async factory — pi awaits it) ──────────────────────

export default async function (pi: ExtensionAPI) {
  const projectDir = resolve(process.cwd());
  const client = new McpClient(projectDir);

  // Initialize MCP before pi processes any prompts
  await client.start();

  pi.on("session_shutdown", async () => {
    await client.stop();
  });

  // Tool definitions
  const toolDefs: Record<string, {
    description: string;
    params: Record<string, string>;
  }> = {
    codegraph_search: {
      description: "Find symbols by name across the codebase using FTS5 full-text search.",
      params: { query: "string", kind: "string (optional)", limit: "number (optional)" },
    },
    codegraph_context: {
      description: "Build relevant code context for a task. Composes search + node + callers + callees in one call. PRIMARY tool for understanding an area.",
      params: { task: "string", maxNodes: "number (optional)", includeCode: "boolean (optional)", format: "string (optional)" },
    },
    codegraph_trace: {
      description: "Trace the call path between two symbols ('how does X reach Y') with each hop's body inline. Follows dynamic-dispatch hops that grep cannot.",
      params: { fromSymbol: "string", toSymbol: "string", maxHops: "number (optional)" },
    },
    codegraph_callers: {
      description: "Find what calls a function or method (one hop up).",
      params: { symbol: "string", limit: "number (optional)" },
    },
    codegraph_callees: {
      description: "Find what a function or method calls (one hop down).",
      params: { symbol: "string", limit: "number (optional)" },
    },
    codegraph_impact: {
      description: "Analyze what code is affected by changing a symbol (blast radius).",
      params: { symbol: "string", depth: "number (optional)" },
    },
    codegraph_node: {
      description: "Get a single symbol's source/signature/location/docstring.",
      params: { symbol: "string", includeSource: "boolean (optional)" },
    },
    codegraph_explore: {
      description: "Return source for several related symbols grouped by file, plus relationship map, in one call.",
      params: { symbols: "string", maxLinesPerSymbol: "number (optional)" },
    },
    codegraph_files: {
      description: "Get indexed file structure (faster than filesystem scanning).",
      params: { path: "string (optional)", maxDepth: "number (optional)", format: "string (optional)" },
    },
    codegraph_status: {
      description: "Check index health and statistics (file/node/edge counts, DB size).",
      params: {},
    },
  };

  for (const [toolName, def] of Object.entries(toolDefs)) {
    const props: Record<string, unknown> = {};
    for (const [key, typeStr] of Object.entries(def.params)) {
      const isOptional = typeStr.includes("(optional)");
      const baseType = typeStr.startsWith("number") ? "number" : "string";
      const desc = typeStr.replace(/ \(optional\)/, "");
      const tb = baseType === "number"
        ? Type.Number({ description: desc })
        : Type.String({ description: desc });
      props[key] = isOptional ? Type.Optional(tb) : tb;
    }

    pi.registerTool({
      name: toolName,
      label: "CodeGraph " + toolName.replace("codegraph_", "").replace(/_/g, " "),
      description: def.description,
      parameters: Type.Object(props),
      promptSnippet: `Query the CodeGraph knowledge graph (${toolName})`,
      async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
        try {
          const result = await client.callTool(toolName, params as Record<string, unknown>);
          const text = result.content?.map((c) => c.text ?? "").join("\n") ?? JSON.stringify(result, null, 2);
          return { content: [{ type: "text" as const, text }], details: {} };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `CodeGraph error: ${msg}` }],
            isError: true,
            details: {},
          };
        }
      },
    });
  }
}
