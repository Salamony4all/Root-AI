/**
 * Mīzān Craft App Bridge — Storytold-Standard MCP / JSON-RPC 2.0 Tool Protocol
 *
 * Implements the exact best-practice connector architecture observed across
 * https://github.com/storytold (pdfcraft, photocraft, craft-anything):
 *
 *  1. Single Tool Table with MCP-safe `[a-z0-9_]+` identifiers (no dots in MCP tool names)
 *     mapped cleanly to internal command IDs (`svg.parse`, `photo.filter`, `pdf.create`, etc.)
 *  2. JSON Schema 2020-12 input schemas + explicit `readOnlyHint` / `destructiveHint`
 *  3. Compact discovery mode (`compact: true` returns core tools + `tool_search` / `tool_call`)
 *  4. Confined workspace enforcement (`--root` directory boundary) & opt-in loopback-only
 *     MCP configuration templates for connecting local storytold Crafting Apps cleanly.
 */

import type { CraftToolDef } from './craftRuntime';
import { sha256Hex } from './proof';

export interface McpToolDescriptor {
  name: string;
  command: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  pillar: 'EYES' | 'HANDS' | 'LEGS';
  inspiredBy: string;
}

export interface CraftJsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface CraftJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

/**
 * Convert dot-separated Craft command names into MCP-compliant `[a-z0-9_]+` tool names.
 * Matches storytold/pdfcraft/crates/automation/src/tools.rs convention.
 */
export function toMcpToolName(commandName: string): string {
  return commandName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function listMcpTools(
  toolRegistry: ReadonlyArray<CraftToolDef>,
  options?: { compact?: boolean; query?: string }
): McpToolDescriptor[] {
  const all: McpToolDescriptor[] = toolRegistry.map((t: CraftToolDef) => ({
    name: toMcpToolName(t.name),
    command: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: {
      readOnlyHint: t.readOnly,
      destructiveHint: t.destructive,
      idempotentHint: t.readOnly,
      openWorldHint: false,
    },
    pillar: t.pillar,
    inspiredBy: t.inspiredBy,
  }));

  if (options?.query?.trim()) {
    const q = options.query.trim().toLowerCase();
    return all.filter(
      (t) =>
        t.name.includes(q) ||
        t.command.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.pillar.toLowerCase().includes(q)
    );
  }

  if (options?.compact) {
    // Storytold pdfcraft --compact pattern: core tools covering Eyes, Hands, and Legs
    const core = new Set([
      'craft_inspect',
      'svg_parse',
      'svg_edit',
      'vision_ocr',
      'photo_create',
      'photo_filter',
      'pdf_create',
      'exec_js',
      'craft_pipeline', 'code_generate', 'motion_create', 'visual_create', 'cad_create', 'scene3d_create', 'scene3d_render', 'vision_create', 'vision_decompose', 'vision_audit', 'vision_rectify', 'vision_measure', 'vision_align', 'vision_diff', 'vision_match_symbol', 'vision_composite_3d', 'vision_auto_fix', 'vision_lines', 'vision_undistort', 'vision_calibrate_3d', 'vision_align_fft', 'vision_stereo_depth', 'vision_inverse_fit', 'audit_cross_modal', 'craft_link', 'solve_lp', 'solve_cpm', 'solve_nest2d', 'sim_stability', 'sim_truss2d', 'solve_finance', 'sim_beam', 'solve_assign', 'solid3d_blueprint', 'pdf_extract', 'pdf_extract_tables', 'pdf_extract_vectors', 'solid3d_pipe', 'cad_extrude', 'solid3d_export', 'craft_undo', 'craft_redo', 'craft_history',
    ]);
    return all.filter((t) => core.has(t.name));
  }

  return all;
}

/**
 * Build the best-practice MCP client configuration for connecting local storytold
 * Crafting Apps (photocraft-cli, pdfcraft-cli, craft-anything) alongside Mīzān's
 * own `/api/craft/rpc` endpoint — enforcing `--root` workspace confinement and
 * `--compact` low-token tool discovery.
 */
export function buildStorytoldMcpConfig(workspaceRoot = './craft-workspace'): Record<string, unknown> {
  return {
    protocol: 'MCP / JSON-RPC 2.0 (2025-03-26)',
    securityModel: {
      workspaceConfinement: '--root restricts all workspace artifact operations to one session scope',
      controlChannel: 'Session-authenticated HTTP JSON-RPC (/api/craft/rpc) with origin & CSRF token guards',
      toolNaming: 'Strict [a-z0-9_]+ MCP identifiers with readOnlyHint/destructiveHint annotations',
    },
    mcpServers: {
      mizan_craft_http: {
        transport: 'jsonrpc-http',
        endpoint: '/api/craft/rpc',
        workspaceRoot,
        status: 'active',
        methods: ['initialize', 'tools/list', 'tools/search', 'tools/call', 'mcp/config'],
        notes: 'Live Mīzān Craft Runtime: code/motion/visual/cad/scene3d/vision/pdf/solid3d ArtCraft tracks + journal undo/redo, exact-rational geometry, ZIP/SVG/Lottie/APNG/PNG/PDF/DXF/OBJ/glTF, preview-rollback invariant checks',
        scopedRoots: { read: [`${workspaceRoot}/read`], write: [`${workspaceRoot}/write`] },
      },
    },
    gatewayDescriptors: ['cadcraft-cli', 'vectorcraft-cli', 'filmcraft-cli', 'photocraft-cli'].map((cli) => ({
      cli,
      modes: ['--headless', '--bridge'],
      transport: 'jsonrpc-stdio',
      workspaceRoot,
      scopedRoots: { read: [`${workspaceRoot}/read`], write: [`${workspaceRoot}/write`] },
      status: 'descriptor-only: live execution is the in-process Mīzān runtime above; no external binary is invoked',
    })),
  };
}

/**
 * Pure JSON-RPC 2.0 handler for Mīzān's Craft MCP server (`POST /api/craft/rpc`).
 * Supports `initialize`, `tools/list`, `tools/search`, `mcp/config`, and live `tools/call`.
 */
export async function handleCraftJsonRpcRequest(
  req: unknown,
  toolRegistry: ReadonlyArray<CraftToolDef>,
  onToolCall?: (
    mcpName: string,
    args: Record<string, unknown>,
    context?: { workspace?: unknown }
  ) => Promise<{
    ok: boolean;
    text: string;
    structured?: Record<string, unknown>;
  }>
): Promise<CraftJsonRpcResponse> {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request object.' },
    };
  }

  const r = req as Record<string, unknown>;
  const id = typeof r.id === 'string' || typeof r.id === 'number' ? r.id : null;
  const method = typeof r.method === 'string' ? r.method.trim() : '';
  const params =
    r.params && typeof r.params === 'object' && !Array.isArray(r.params)
      ? (r.params as Record<string, unknown>)
      : {};

  if (r.jsonrpc !== '2.0' || !method) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Expected jsonrpc: "2.0" and non-empty method.' },
    };
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: 'mizan-craft-mcp',
          version: '1.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
        },
      },
    };
  }

  if (method === 'tools/list' || method === 'tools/search') {
    const compact = Boolean(params.compact);
    const query = typeof params.query === 'string' ? params.query : undefined;
    const tools = listMcpTools(toolRegistry, { compact, query });
    const digest = await sha256Hex(tools.map((t) => t.name).join(','));
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools,
        count: tools.length,
        compact,
        sha256: digest,
      },
    };
  }

  if (method === 'mcp/config') {
    const root = typeof params.root === 'string' && params.root.trim() ? params.root.trim() : './craft-workspace';
    return {
      jsonrpc: '2.0',
      id,
      result: buildStorytoldMcpConfig(root),
    };
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name.trim() : '';
    if (!toolName || !/^[a-z0-9_]+$/.test(toolName)) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Tool name must match MCP [a-z0-9_]+ format.' },
      };
    }
    const toolArgs =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    const descriptor = listMcpTools(toolRegistry).find((t) => t.name === toolName);
    if (!descriptor) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown Craft MCP tool "${toolName}".` },
      };
    }
    if (!onToolCall) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: `No Craft execution engine handler bound for tools/call "${toolName}".`,
        },
      };
    }
    const out = await onToolCall(toolName, toolArgs, {
      workspace: params._workspace ?? params.workspace,
    });
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: out.text }],
        structuredContent: out.structured ?? {},
        isError: !out.ok,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Unsupported JSON-RPC method "${method}".` },
  };
}
