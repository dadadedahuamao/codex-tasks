// src/service/server.ts
import { createHash as createHash3 } from "node:crypto";
import { readFileSync as readFileSync2 } from "node:fs";
import { readFile as readFile2 } from "node:fs/promises";
import path3 from "node:path";
import { fileURLToPath } from "node:url";

// src/shared/methods.ts
var READS = /* @__PURE__ */ new Set(["snapshot", "events", "detail", "image.thumb", "image.read", "file.locate", "update.status"]);

// src/service/files.ts
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
var homeOf = (script) => /^(.+)[\\/]plugins[\\/]cache[\\/]/.exec(script)?.[1];
var codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
var dataDir = () => process.env.CODEX_TASKS_HOME || path.join(codexHome(), "codex-tasks");
var socketPath = (dir) => {
  const id = createHash("sha256").update(path.resolve(dir).toLowerCase()).digest("hex").slice(0, 16);
  return process.platform === "win32" ? `\\\\.\\pipe\\codex-tasks-${id}` : path.join(os.tmpdir(), `codex-tasks-${id}.sock`);
};
var pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function secret(dir) {
  const file = path.join(dir, "token");
  const read = () => readFile(file, "utf8").then((s) => s.trim(), () => "");
  const old = await read();
  if (old) return old;
  await mkdir(dir, { recursive: true });
  await writeFile(file, randomBytes(24).toString("hex"), { flag: "wx", mode: 384 }).catch(() => {
  });
  for (let i = 0; i < 20; i++) {
    const s = await read();
    if (s.length === 48) return s;
    await pause(25);
  }
  throw new Error("无法读取任务看板的数据目录");
}

// src/service/wire.ts
import { spawn, spawnSync } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir as mkdir2 } from "node:fs/promises";
import { connect as dial } from "node:net";
import path2 from "node:path";
function scriptBuildId(file) {
  try {
    return createHash2("sha256").update(readFileSync(file)).digest("hex").slice(0, 8);
  } catch {
    return void 0;
  }
}
function launchBreakawayDaemon(exe, argv, cwd) {
  if (process.platform !== "win32" || process.env.CODEX_TASKS_CODEX || process.env.CODEX_TASKS_HOME) return false;
  try {
    const cmdLine = [exe, ...argv].map((s) => `"${s.replace(/"/g, '\\"')}"`).join(" ");
    const ps = [
      "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }",
      "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:CT_CMD; CurrentDirectory = $env:CT_CWD; ProcessStartupInformation = $si }",
      "if ($r.ReturnValue -ne 0) { exit 1 }"
    ].join("; ");
    const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps], {
      env: { ...process.env, CT_CMD: cmdLine, CT_CWD: cwd },
      windowsHide: true,
      timeout: 5e3
    });
    return res.status === 0;
  } catch {
    return false;
  }
}
function lines(s, fn) {
  let buf = "";
  s.setEncoding("utf8");
  s.on("data", (d) => {
    buf += d;
    const parts = buf.split("\n");
    buf = parts.pop();
    for (const x of parts) {
      if (!x.trim()) continue;
      let m;
      try {
        m = JSON.parse(x);
      } catch {
        continue;
      }
      fn(m);
    }
  });
}
var pause2 = (ms) => new Promise((r) => setTimeout(r, ms));
var failure = (e) => Object.assign(new Error(e.message), { code: e.code });
var newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => parseInt(n) || 0));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
var Wire = class {
  dir;
  script;
  version;
  ready;
  waits = /* @__PURE__ */ new Map();
  id = 0;
  closed = false;
  /** 后台最近一次意外退出的时间 */
  lostAt = 0;
  resume = false;
  constructor(dir, script, version) {
    this.dir = dir;
    this.script = script;
    this.version = version;
  }
  async call(method, params = {}) {
    const { socket } = await this.link();
    return this.send(socket, method, params);
  }
  close() {
    this.closed = true;
    void this.ready?.then((l) => l.socket.destroy(), () => {
    });
  }
  send(socket, method, params) {
    return new Promise((ok, no) => {
      const n = ++this.id;
      this.waits.set(n, { ok, no });
      socket.write(JSON.stringify({ id: n, method, params }) + "\n");
    });
  }
  link() {
    const p = this.ready ??= this.open();
    p.catch(() => this.ready === p && (this.ready = void 0));
    return p;
  }
  async open() {
    const build = scriptBuildId(this.script);
    const found = await this.reach();
    if (found) {
      const outdated = newer(this.version, found.hello.version) || !!build && found.hello.build !== build;
      if (!outdated || found.hello.busy) return found;
      await this.send(found.socket, "quit", {}).catch(() => {
      });
      found.socket.destroy();
      for (let i = 0; i < 50 && await this.reach(true); i++) await pause2(100);
    }
    await mkdir2(this.dir, { recursive: true });
    const argv = [this.script, this.dir, ...this.resume ? ["--resume"] : []];
    if (!launchBreakawayDaemon(process.execPath, argv, this.dir)) {
      spawn(process.execPath, argv, { detached: true, stdio: "ignore", windowsHide: true, cwd: this.dir }).on("error", () => {
      }).unref();
    }
    for (let i = 0; i < 100; i++) {
      await pause2(50 + i * 2);
      const l = await this.reach();
      if (l) return l;
    }
    throw failure({ message: "任务看板的后台没有启动成功", code: "unavailable" });
  }
  /**
   * Codex 关闭会话时，会连同由这个会话启动的后台一起结束。还开着的会话在这里接管，并接着执行被打断的任务。
   * 稍等一下再接管：整个 Codex 正在退出时，这个进程也很快会结束
   */
  async takeOver() {
    if (this.closed || Date.now() - this.lostAt < 3e4) return;
    this.lostAt = Date.now();
    this.resume = true;
    await pause2(800 + Math.random() * 400);
    if (!this.closed) await this.link().catch(() => {
    });
    this.resume = false;
  }
  async reach(probe = false) {
    const token = await secret(this.dir);
    return new Promise((ok) => {
      const socket = dial(socketPath(this.dir));
      socket.on("error", () => ok(void 0));
      socket.on("close", () => {
        ok(void 0);
        if (probe) return;
        void this.ready?.then((l) => {
          if (l.socket !== socket) return;
          this.ready = void 0;
          for (const w of this.waits.values()) w.no(failure({ message: "任务看板的后台没有响应", code: "unavailable" }));
          this.waits.clear();
          void this.takeOver();
        }, () => {
        });
      });
      socket.on("connect", () => {
        if (probe) {
          ok({ socket, hello: { version: "", busy: false } });
          return void socket.destroy();
        }
        socket.write(JSON.stringify({ hello: { token, version: this.version } }) + "\n");
      });
      if (!probe)
        lines(socket, (m) => {
          if (m.hello) return ok({ socket, hello: m.hello });
          const w = this.waits.get(m.id);
          this.waits.delete(m.id);
          if (m.error) w?.no(failure(m.error));
          else w?.ok(m.result);
        });
    });
  }
};
var daemonScript = (dist2) => path2.join(dist2, "daemon.mjs");

// src/service/server.ts
var dist = path3.dirname(fileURLToPath(import.meta.url));
var home = homeOf(dist);
if (home) process.env.CODEX_HOME ||= home;
var wire = new Wire(dataDir(), daemonScript(dist), "1.5.0");
var boardHash = (() => {
  try {
    return createHash3("sha256").update(readFileSync2(path3.join(dist, "board.html"))).digest("hex").slice(0, 8);
  } catch {
    return "live";
  }
})();
var BOARD = `ui://codex-tasks/board-${"1.5.0"}-${boardHash}`;
var VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
var svgIcon = async (file, theme) => ({
  src: "data:image/svg+xml;base64," + (await readFile2(path3.join(dist, "..", "assets", file))).toString("base64"),
  mimeType: "image/svg+xml",
  sizes: ["any"],
  theme
});
var icon = () => Promise.all([svgIcon("sidebar.svg", "light"), svgIcon("sidebar-dark.svg", "dark")]);
var call = (description) => ({ type: "object", properties: { method: { type: "string", description }, params: { type: "object", additionalProperties: true } }, required: ["method"] });
var appOnly = { ui: { resourceUri: BOARD, visibility: ["app"] } };
var tools = async () => [
  {
    name: "open_board",
    title: "任务看板",
    icons: await icon(),
    description: "打开任务看板，查看和管理各个项目的任务。",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: BOARD }, "openai/ui": { entrypoints: [{ type: "global" }] } }
  },
  {
    name: "create_task",
    title: "新建任务",
    description: "在任务看板里新建一项任务。支持按条目批量逐项建单；建单时不查库、不搜代码、不预设结论，标题写对象和目标，描述用一句话写清交付物和必要约束；只有用户明确要求立即执行时才把 run 设为 true",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", description: "简短任务标题，写明对象和要做的事，不预设结论" },
        description: { type: "string", description: "一句话写清范围、交付物和必要约束，不提前写分析或方案" },
        project: { type: "string", description: "项目名称或目录。用户没有说明时传当前工作目录" },
        acceptance: { type: "array", items: { type: "string" }, description: "用户明确给出的验收标准，未提及则不填" },
        priority: { type: "string", enum: ["urgent", "high", "normal", "low"], description: "任务优先级，不填则使用默认设置" },
        model: { type: "string", description: "指定执行模型，不填则使用默认设置" },
        effort: { type: "string", description: "指定推理强度，不填则使用默认设置" },
        access: { type: "string", enum: ["ask", "auto", "full"], description: "执行权限；未明确要求受限时不要传此字段，默认沿用看板默认设置（默认完全访问）" },
        start: { type: "string", description: "开始日期，格式 2026-01-31" },
        due: { type: "string", description: "截止日期，格式 2026-01-31" },
        worktree: { type: "boolean", description: "是否在独立的 Git 工作树里执行" },
        run: { type: "boolean", description: "创建后立即交给 Codex 执行" },
        threadId: { type: "string", description: "已有 Codex 会话编号（支持纯 ID 或 codex://threads/*）；传入后直接绑定追踪该会话，不发送新消息、不打断原会话执行" }
      }
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  {
    name: "list_tasks",
    title: "查看任务",
    description: "列出任务看板里的任务和状态。",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["todo", "running", "pending", "done"], description: "只看某种状态：未开始、进行中、待处理、已完成" } } },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  { name: "board_read", title: "读取看板", description: "供看板界面读取数据。", inputSchema: call("读取的内容"), annotations: { readOnlyHint: true, openWorldHint: false }, _meta: appOnly },
  { name: "board_call", title: "操作看板", description: "供看板界面执行用户的操作。", inputSchema: call("执行的操作"), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, _meta: appOnly }
];
var text = (s) => [{ type: "text", text: s }];
async function run(name, args) {
  if (name === "open_board") return { content: text("任务看板已打开。") };
  if (name === "board_read" || name === "board_call") {
    const method2 = String(args.method ?? "");
    try {
      if (name === "board_read" && !READS.has(method2)) throw new Error("不支持的读取 " + method2);
      return { content: [], structuredContent: { value: await wire.call(method2, args.params) } };
    } catch (e) {
      const { message, code } = e;
      return { content: text(message), structuredContent: { error: { message, code } } };
    }
  }
  const method = { create_task: "tool.create", list_tasks: "tool.list" }[name];
  if (!method) throw Object.assign(new Error("没有这个工具 " + name), { rpc: -32602 });
  try {
    const r = await wire.call(method, args);
    return { content: text(JSON.stringify(r)), structuredContent: r };
  } catch (e) {
    return { isError: true, content: text(e.message) };
  }
}
var handlers = {
  initialize: async (p) => ({
    protocolVersion: VERSIONS.includes(p?.protocolVersion) ? p.protocolVersion : VERSIONS[0],
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: "codex-tasks", title: "任务看板", version: "1.5.0", icons: await icon() }
  }),
  ping: () => ({}),
  "tools/list": async () => ({ tools: await tools() }),
  "tools/call": (p) => run(p.name, p.arguments ?? {}),
  "resources/list": () => ({ resources: [{ uri: BOARD, name: "任务看板", mimeType: "text/html;profile=mcp-app" }] }),
  "resources/templates/list": () => ({ resourceTemplates: [] }),
  "resources/read": async (p) => {
    if (p.uri !== BOARD) throw Object.assign(new Error("没有这个资源"), { rpc: -32002 });
    return {
      contents: [{
        uri: BOARD,
        mimeType: "text/html;profile=mcp-app",
        text: await readFile2(path3.join(dist, "board.html"), "utf8"),
        _meta: { ui: { prefersBorder: false }, "openai/ui": { availableDisplayModes: ["fullscreen"], preferredDisplayMode: "fullscreen" } }
      }]
    };
  }
};
var send = (o) => void process.stdout.write(JSON.stringify(o) + "\n");
lines(process.stdin, async (m) => {
  if (m.id === void 0 || !m.method) return;
  const fn = Object.hasOwn(handlers, m.method) ? handlers[m.method] : void 0;
  if (!fn) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  try {
    send({ jsonrpc: "2.0", id: m.id, result: await fn(m.params) });
  } catch (e) {
    send({ jsonrpc: "2.0", id: m.id, error: { code: e.rpc ?? -32603, message: e.message } });
  }
});
process.stdin.on("end", () => {
  wire.close();
  process.exit(0);
});
process.stdout.on("error", () => process.exit(0));
