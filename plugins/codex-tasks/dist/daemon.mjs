var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/service/daemon.ts
import { execFile as execFile4 } from "node:child_process";
import { createHash as createHash3, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { appendFile, mkdir as mkdir6, rm as rm4, stat as stat5 } from "node:fs/promises";
import { createServer } from "node:net";
import path8 from "node:path";

// src/shared/util.ts
var DAY = 864e5;
var code = (t) => "CDX-" + String(t.no).padStart(3, "0");
var plain = (s2) => s2.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^#+\s+/gm, "").replace(/\*\*|`/g, "");
var findProjects = (list2, q) => {
  const k = q.trim().toLowerCase();
  const rank = (p) => {
    const i = p.name.toLowerCase().indexOf(k);
    return i === 0 ? 0 : i > 0 ? 1 : p.dir?.toLowerCase().includes(k) ? 2 : 3;
  };
  return [0, 1, 2].flatMap((n) => list2.filter((p) => rank(p) === n));
};

// src/service/service.ts
import { randomUUID } from "node:crypto";

// src/shared/prompt.ts
var FIXED_RULE = `按我的要求核对对象和数量，信息不足时只问缺口。
直接调用 Codex Tasks 任务看板的 create_task（或 mcp__codex_tasks__create_task）逐项建单，按下方项目和默认状态执行，权限默认沿用看板默认设置（不额外传 access 降级），单项另有要求时以该项为准。
标题写对象和目标，描述用一句话写清交付物和必要约束。
建单时不查库、不搜代码、不预设结论，分析和方案留到任务执行时完成；建单完成后仅用一两句话简短汇报编号与状态。`;
function normalizeDisplayPath(raw) {
  return raw ? raw.replace(/\\/g, "/").replace(/\/+$/, "") : "";
}
function buildPromptText(input) {
  const projectTarget = normalizeDisplayPath(input.projectPath) || input.projectName || "当前会话项目";
  const settings = [`项目：${projectTarget}`, `默认状态：${input.status}（${input.status === "执行中" ? "立即执行，run=true" : "仅保存，run=false"}）`];
  if (input.imageCount > 0) settings.push(`请先读取全部 ${input.imageCount} 张图片`);
  const request = input.request.trim() || (input.imageCount ? "请根据图片内容建单。" : "");
  return [FIXED_RULE, settings.join(" · "), "", `需求：${request}`].join("\n");
}

// src/service/service.ts
import { stat as stat3 } from "node:fs/promises";
import path4 from "node:path";

// src/service/files.ts
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
var homeOf = (script) => /^(.+)[\\/]plugins[\\/]cache[\\/]/.exec(script)?.[1];
var codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
var dataDir = () => process.env.CODEX_TASKS_HOME || path.join(codexHome(), "codex-tasks");
var socketPath = (dir2) => {
  const id = createHash("sha256").update(path.resolve(dir2).toLowerCase()).digest("hex").slice(0, 16);
  return process.platform === "win32" ? `\\\\.\\pipe\\codex-tasks-${id}` : path.join(os.tmpdir(), `codex-tasks-${id}.sock`);
};
var pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function writeAtomic(file, text, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, { mode });
  for (let i = 0; ; i++)
    try {
      return await rename(tmp, file);
    } catch (e) {
      if (i >= 8 || !["EPERM", "EACCES", "EBUSY"].includes(e.code ?? "")) {
        await rm(tmp, { force: true });
        throw e;
      }
      await pause(20 << i);
    }
}
function fileKV(dir2) {
  const file = (key) => path.join(dir2, key.replace(/:/g, "~") + ".json");
  return {
    async get(key) {
      const text = await readFile(file(key), "utf8").catch((e) => {
        if (e.code === "ENOENT") return null;
        throw e;
      });
      return text === null ? null : JSON.parse(text);
    },
    async set(key, value) {
      await mkdir(dir2, { recursive: true });
      await writeAtomic(file(key), JSON.stringify(value));
    },
    delete: (key) => rm(file(key), { force: true }),
    keys: async () => (await readdir(dir2).catch(() => [])).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5).replace(/~/g, ":"))
  };
}
async function secret(dir2) {
  const file = path.join(dir2, "token");
  const read = () => readFile(file, "utf8").then((s2) => s2.trim(), () => "");
  const old = await read();
  if (old) return old;
  await mkdir(dir2, { recursive: true });
  await writeFile(file, randomBytes(24).toString("hex"), { flag: "wx", mode: 384 }).catch(() => {
  });
  for (let i = 0; i < 20; i++) {
    const s2 = await read();
    if (s2.length === 48) return s2;
    await pause(25);
  }
  throw new Error("无法读取任务看板的数据目录");
}

// src/service/git.ts
var git_exports = {};
__export(git_exports, {
  addTree: () => addTree,
  baselineOf: () => baselineOf,
  changes: () => changes,
  head: () => head,
  removeTree: () => removeTree,
  sinceBaseline: () => sinceBaseline,
  top: () => top,
  trees: () => trees
});
import { execFile } from "node:child_process";
import { mkdir as mkdir2, readFile as readFile2, stat } from "node:fs/promises";
import path2 from "node:path";
var run = (cwd, args2, timeout = 1e4) => new Promise(
  (ok, no) => execFile(
    "git",
    ["-c", "core.quotepath=off", "-c", "core.longpaths=true", ...args2],
    { cwd, windowsHide: true, timeout, maxBuffer: 8 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
    (e, out, err) => e ? no(new Error(err.trim() || e.message)) : ok(out)
  )
);
var git = (cwd, ...args2) => run(cwd, ["--no-optional-locks", ...args2]);
var MAX = 200;
async function lineCount(file) {
  try {
    const s2 = await stat(file);
    if (!s2.isFile() || s2.size > 1 << 20) return 0;
    const t = await readFile2(file);
    if (t.includes(0)) return 0;
    let n = 0;
    for (const b of t) if (b === 10) n++;
    return t.length && t.at(-1) !== 10 ? n + 1 : n;
  } catch {
    return 0;
  }
}
var top = (dir2) => git(dir2, "rev-parse", "--show-toplevel").then((s2) => s2.trim(), () => void 0);
async function changes(root, base) {
  try {
    const dir2 = await top(root);
    if (!dir2) return null;
    const [num, extra] = await Promise.all([
      base ? git(dir2, "diff", "--numstat", "-z", "--no-renames", base, "--") : Promise.resolve(""),
      git(dir2, "ls-files", "--others", "--exclude-standard", "-z")
    ]);
    const out = [];
    for (const rec of num.split("\0").filter(Boolean)) {
      const [add, del, ...rest] = rec.split("	");
      const p = rest.join("	");
      if (p) out.push({ path: p, add: Number(add) || 0, del: Number(del) || 0 });
    }
    for (const p of extra.split("\0").filter(Boolean).slice(0, MAX)) out.push({ path: p, add: await lineCount(path2.join(dir2, p)), del: 0 });
    return out;
  } catch {
    return null;
  }
}
var head = (root) => git(root, "rev-parse", "--verify", "HEAD").then((s2) => s2.trim(), () => void 0);
var sig = (f) => `${f.add}/${f.del}`;
var baselineOf = (list2) => Object.fromEntries(list2.slice(0, MAX).map((f) => [f.path, sig(f)]));
var sinceBaseline = (list2, baseline = {}) => list2.filter((f) => baseline[f.path] !== sig(f)).slice(0, MAX);
async function trees(root) {
  const out = await git(root, "worktree", "list", "--porcelain").catch(() => null);
  if (out === null) return null;
  return out.split(/\r?\n\r?\n/).filter((b) => b.startsWith("worktree ") && !/^(bare|prunable)/m.test(b)).map((b) => ({
    path: path2.normalize(/^worktree (.+)$/m.exec(b)[1]),
    branch: /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? /^HEAD (\w{7})/m.exec(b)?.[1] ?? ""
  }));
}
async function addTree(root, dir2, branch) {
  if (!await head(root)) throw new Error("仓库还没有任何提交，不能新建工作树");
  await mkdir2(path2.dirname(dir2), { recursive: true });
  const taken = async (n, p) => await stat(p).then(() => true, () => false) || await git(root, "show-ref", "--verify", "--quiet", "refs/heads/" + n).then(() => true, () => false);
  for (let i = 1; i < 50; i++) {
    const end = i > 1 ? "-" + i : "";
    if (await taken(branch + end, dir2 + end)) continue;
    await run(root, ["worktree", "add", "-b", branch + end, dir2 + end], 3e5);
    return { path: dir2 + end, branch: branch + end };
  }
  throw new Error(`分支 ${branch} 已经存在`);
}
async function removeTree(dir2) {
  const list2 = await trees(dir2);
  if (!list2) throw new Error("工作树已经不存在");
  await run(list2[0].path, ["worktree", "remove", dir2], 6e4);
}

// src/service/images.ts
import { mkdir as mkdir3, readdir as readdir2, readFile as readFile3, rm as rm2, stat as stat2, writeFile as writeFile2 } from "node:fs/promises";
import path3 from "node:path";
var NAME = /^[a-z0-9]+-[a-z0-9]+\.(png|jpg|gif|webp)$/;
var TYPE = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
var THUMB = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
var MAX_PARTS = 80;
var PART = 192 * 1024;
var KEEP = 864e5;
var invalid = (m) => Object.assign(new Error(m), { code: "invalid_params" });
var Images = class _Images {
  uploads = /* @__PURE__ */ new Map();
  dir;
  constructor(dir2) {
    this.dir = dir2;
  }
  static valid = (id) => typeof id === "string" && NAME.test(id);
  file(id) {
    if (!_Images.valid(id)) throw invalid("图片编号不正确");
    return path3.join(this.dir, id);
  }
  /** 单条请求有大小上限，图片分段上传。收到最后一段时返回编号 */
  async put(p) {
    const now = Date.now();
    for (const [k, u2] of this.uploads) if (now - u2.at > 12e4) this.uploads.delete(k);
    const ext = Object.keys(TYPE).find((k) => TYPE[k] === p.type);
    if (!ext || !(p.n > 0 && p.n <= MAX_PARTS) || !(p.i >= 0 && p.i < p.n) || typeof p.data !== "string") throw invalid("不支持这种图片");
    const u = this.uploads.get(p.key) ?? { at: now, parts: [] };
    if (p.i !== u.parts.length) throw invalid("图片上传中断，请重新添加");
    u.at = now;
    u.parts.push(p.data);
    this.uploads.set(p.key, u);
    if (u.parts.length < p.n) return null;
    this.uploads.delete(p.key);
    const all = u.parts.join("");
    const at = all.indexOf("\n");
    const thumb = all.slice(0, Math.max(0, at));
    if (!THUMB.test(thumb)) throw invalid("不支持这种图片");
    const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10) || "0"}.${ext}`;
    await mkdir3(this.dir, { recursive: true });
    await writeFile2(this.file(id), Buffer.from(all.slice(at + 1), "base64"));
    await writeFile2(this.file(id) + ".thumb", thumb);
    return id;
  }
  /** 文件已经丢失时返回空 */
  thumb(id) {
    return readFile3(this.file(id) + ".thumb", "utf8").catch(() => null);
  }
  async read(id, i) {
    const b = await readFile3(this.file(id)).catch(() => null);
    if (!b) return null;
    return { n: Math.max(1, Math.ceil(b.length / PART)), type: TYPE[id.split(".")[1]], data: b.subarray(i * PART, (i + 1) * PART).toString("base64") };
  }
  /** 删除没有被引用的图片。only 只检查指定的几张，不看存放时间 */
  async clean(used, only) {
    const ids = only ?? (await readdir2(this.dir).catch(() => [])).filter(_Images.valid);
    for (const id of ids) {
      if (used.has(id)) continue;
      const f = this.file(id);
      if (!only) {
        const at = (await stat2(f).catch(() => null))?.mtimeMs;
        if (!at || Date.now() - at < KEEP) continue;
      }
      await rm2(f, { force: true });
      await rm2(f + ".thumb", { force: true });
    }
  }
};

// src/service/text.ts
var asksQuestion = (msg) => {
  const last = msg.replace(/```[\s\S]*?(```|$)/g, "").trim().split(/\n\s*\n/).at(-1);
  const s2 = last.replace(/`[^`]*`|\]\([^)]*\)|https?:\S+/g, "");
  return /[?？]/.test(s2) || WAITING.test(s2);
};
var WAITING = /(请|等待?|麻烦|需要)(你|您|先)?[^。！!；;\n]{0,24}(确认|拍板|批准|答复|回复)|(确认|拍板|同意|批准|答复|回复)(无误|通过|我)?[^。！!；;，,\n]{0,6}(后|即可)[，,\s]*(我|再|就|会|将|立刻|立即|马上|即可|开始|继续)|please (confirm|approve)|let me know|once you (confirm|approve)|waiting for your/i;
var DONE_MARK = "任务已完成";
var isMark = (s2) => s2.replace(/[\s*_`#>「」【】[\]。.!！✅]/g, "") === DONE_MARK;
function splitMark(s2) {
  const lines2 = s2.trimEnd().split("\n");
  const at = lines2.findLastIndex(isMark);
  if (at < 0 || lines2.slice(at + 1).filter((x) => x.trim()).length > 2) return { text: s2, done: false };
  return { text: lines2.filter((_, i) => i !== at).join("\n").trim(), done: true };
}

// src/service/items.ts
var cut = (s2, n) => s2.length > n ? s2.slice(0, n - 1) + "…" : s2;
var oneLine = (s2) => s2.replace(/\s+/g, " ").trim();
var MAX_FEED = 60;
function relative(file, root) {
  const f = file.replace(/\\/g, "/");
  const r = root.replace(/\\/g, "/").replace(/\/+$/, "") + "/";
  return f.toLowerCase().startsWith(r.toLowerCase()) ? f.slice(r.length) : f;
}
function bare(command) {
  const m = /^(?:"[^"]*[\\/]|\S*[\\/])?(?:powershell|pwsh|bash|zsh|sh|cmd)(?:\.exe)?"?\s+(?:-\w+\s+)*(?:-Command|-lc|-c|\/c)\s+([\s\S]+)$/i.exec(command.trim());
  const s2 = (m?.[1] ?? command).trim();
  if (!/^['"]/.test(s2)) return s2;
  let out = "";
  for (const [part, single, double] of s2.matchAll(/'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\S+|\s+/g)) {
    if (/^\s/.test(part)) return s2;
    out += single ?? double?.replace(/\\(["\\$`])/g, "$1") ?? part;
  }
  return out.trim() || s2;
}
var VERB = { read: "读取", search: "搜索", edit: "修改", run: "运行", web: "查阅" };
var MERGED = { read: "个文件", search: "处内容", edit: "个文件" };
function describe(item, root) {
  let kind = "other";
  let names = [];
  let target = "";
  if (item.type === "commandExecution") {
    const acts = item.commandActions ?? [];
    const all = (...types) => acts.length > 0 && acts.every((a) => types.includes(a.type));
    if (all("read")) {
      kind = "read";
      names = acts.map((a) => relative(a.path || a.name || "", root)).filter(Boolean);
    } else if (all("read", "search", "listFiles")) {
      kind = "search";
      names = acts.filter((a) => a.type !== "read").map((a) => a.query || relative(a.path ?? "", root) || "项目目录");
    } else {
      kind = "run";
      target = bare(item.command ?? "");
    }
  } else if (item.type === "fileChange") {
    kind = "edit";
    names = (item.changes ?? []).map((c) => relative(c.path, root));
  } else if (item.type === "webSearch") {
    kind = "web";
    target = item.query || item.action?.query || item.action?.queries?.[0] || item.action?.url || "";
  } else if (item.type === "imageView") {
    kind = "read";
    names = [relative(item.path ?? "", root)];
  } else if (item.type === "mcpToolCall") target = [item.server, item.tool].filter(Boolean).join(" ");
  else if (item.type === "dynamicToolCall") target = item.tool ?? "";
  else if (item.type === "imageGeneration") target = "图片生成";
  else if (item.type === "collabAgentToolCall") target = "子任务";
  else return void 0;
  names = [...new Set(names)];
  target = cut(oneLine(target || (names.length > 1 ? `${names[0]} 等 ${names.length} ${kind === "search" ? "处" : "个文件"}` : names[0] ?? "")), 160);
  const verb = VERB[kind];
  return { kind, target, names, now: verb ? `${verb} ${target || (kind === "web" ? "网页" : "文件")}` : `使用 ${target || "工具"}` };
}
function pushFeed(run2, item) {
  run2.feed.unshift(item);
  run2.feed.length = Math.min(run2.feed.length, MAX_FEED);
}
function addActivity(run2, a, at) {
  run2.now = a.now;
  const minute = Math.floor(at / 6e4);
  const last = run2.calls.at(-1);
  if (last && last[0] === minute) last[1]++;
  else run2.calls.push([minute, 1]);
  run2.calls = run2.calls.filter(([m]) => m > minute - 12);
  const top2 = run2.feed[0];
  const unit = MERGED[a.kind];
  if (top2 && unit && top2.kind === a.kind && at - top2.at < 6e4) {
    top2.names = [.../* @__PURE__ */ new Set([...top2.names ?? [], ...a.names])].slice(-50);
    top2.at = at;
    if (top2.names.length > 1) {
      top2.text = `${VERB[a.kind]} ${top2.names.length} ${unit}`;
      top2.detail = cut(top2.names.slice(-3).map((n) => n.split("/").at(-1)).join("、"), 160);
    }
    return;
  }
  const many = unit && a.names.length > 1;
  const text = many ? `${VERB[a.kind]} ${a.names.length} ${unit}` : a.kind === "run" ? "运行命令" : a.kind === "web" ? "查阅网页" : a.kind === "other" ? a.now : `${VERB[a.kind]}${a.kind === "search" ? "内容" : "文件"}`;
  pushFeed(run2, { at, kind: a.kind, text, detail: a.kind === "other" ? void 0 : a.target || void 0, names: a.names.length ? a.names : void 0 });
}
var ends = (s2) => s2.length > 4e3 ? s2.slice(0, 2500) + "\n\n…\n\n" + s2.slice(-1400) : s2;
var UNIT = { read: ["读取", "个文件"], search: ["搜索", "次"], edit: ["修改", "次文件"], run: ["运行", "条命令"], web: ["查阅", "个网页"] };
var steps = (kind, n) => UNIT[kind] ? `${UNIT[kind][0]} ${n} ${UNIT[kind][1]}` : `执行 ${n} 步操作`;
var said = (content) => (content ?? []).map((c) => c.type === "text" ? c.text : "").join("\n").trim();
function addMsg(list2, item, root = "") {
  const push = (m) => {
    list2.push(m);
    let size2 = 0;
    const from = list2.findLastIndex((x) => (size2 += x.text.length) > 3e4) + 1;
    list2.splice(0, Math.max(from, list2.length - 60));
    return true;
  };
  if (item.type === "userMessage") {
    const text = said(item.content);
    return !!text && push({ role: "user", text: cut(text, 4e3) });
  }
  if (item.type === "agentMessage" || item.type === "plan") {
    const text = splitMark(item.text ?? "").text.trim();
    return !!text && push({ role: "agent", text: ends(text) });
  }
  const kind = describe(item, root)?.kind;
  if (!kind) return false;
  const last = list2.at(-1);
  if (last?.role === "tool" && last.kind === kind) {
    last.n = (last.n ?? 1) + 1;
    last.text = steps(kind, last.n);
    return true;
  }
  return push({ role: "tool", kind, n: 1, text: steps(kind, 1) });
}
function toMessages(turns, root = "") {
  const out = [];
  let first = true;
  for (const t of turns) {
    for (const item of t.items ?? []) {
      if (item.type === "userMessage" && first) first = false;
      else addMsg(out, item, root);
    }
    if (t.status === "failed" && t.error) out.push({ role: "error", text: explain(t.error) });
  }
  return out;
}
var lastWords = (items) => (items ?? []).findLast((i) => i.type === "agentMessage" && i.text?.trim())?.text.trim() ?? "";
var headline = (text) => cut(plain(splitMark(text).text).trim().split("\n")[0], 120);
var fits = (schema) => schema?.type === "object" ? Object.entries(schema.properties ?? {}) : [];
var choices = (p) => p.type === "boolean" ? [{ name: "是", value: true }, { name: "否", value: false }] : (p.oneOf ?? p.anyOf)?.map((o) => ({ name: String(o.title ?? o.const), value: o.const })) ?? p.enum?.map((v, i) => ({ name: String(p.enumNames?.[i] ?? v), value: v })) ?? [];
var paths = (p) => [...new Set([...p?.write ?? [], ...p?.read ?? [], ...(p?.entries ?? []).map((e) => e.path?.path ?? e.path?.value ?? "")].filter((x) => typeof x === "string" && x))];
function toRequest(method, p, id, root) {
  const why = p.reason ? cut(String(p.reason).trim(), 600) : void 0;
  if (method === "item/commandExecution/requestApproval") {
    const has = (d) => !p.availableDecisions || p.availableDecisions.includes(d);
    const net = p.networkApprovalContext;
    return {
      request: {
        id,
        kind: net && !p.command ? "access" : "command",
        why,
        session: has("acceptForSession"),
        cwd: p.cwd ?? void 0,
        what: cut(net && !p.command ? `访问 ${net.host}` : bare(p.command ?? ""), 2e3)
      },
      decide: (d) => ({ decision: d === "allow" ? "accept" : d === "session" ? "acceptForSession" : has("decline") ? "decline" : "cancel" })
    };
  }
  if (method === "item/fileChange/requestApproval")
    return {
      request: { id, kind: "file", why, session: true, what: p.grantRoot ? cut(p.grantRoot, 500) : void 0 },
      decide: (d) => ({ decision: d === "allow" ? "accept" : d === "session" ? "acceptForSession" : "decline" })
    };
  if (method === "item/permissions/requestApproval") {
    const files = paths(p.permissions?.fileSystem).map((f) => relative(f, root));
    const what = [p.permissions?.network?.enabled ? "访问网络" : "", files.length ? "读写 " + files.join("、") : ""].filter(Boolean).join("；");
    return {
      request: { id, kind: "access", why, session: true, cwd: p.cwd ?? void 0, what: cut(what || "更多权限", 1e3) },
      decide: (d) => ({
        scope: d === "session" ? "session" : "turn",
        permissions: d === "deny" ? {} : Object.fromEntries(Object.entries(p.permissions ?? {}).filter(([, v]) => v))
      })
    };
  }
  if (method === "item/tool/requestUserInput") {
    const questions = (p.questions ?? []).map((q) => ({
      id: q.id,
      title: q.header ?? "",
      text: q.question ?? "",
      options: (q.options ?? []).map((o) => ({ name: o.label, note: o.description || void 0 }))
    }));
    return {
      request: { id, kind: "question", questions },
      answer: (a) => ({ answers: Object.fromEntries(questions.map((q) => [q.id, { answers: [a[q.id] ?? ""] }])) })
    };
  }
  if (method === "mcpServer/elicitation/request") {
    const from = p.serverName ? `来自 ${p.serverName}` : void 0;
    const fields = fits(p.requestedSchema);
    if (fields.length && /form/i.test(p.mode))
      return {
        request: {
          id,
          kind: "question",
          why: cut(String(p.message ?? ""), 600) || from,
          questions: fields.map(([key, f]) => ({ id: key, title: f.title ?? key, text: f.description ?? f.title ?? key, options: choices(f).map((o) => ({ name: o.name })) }))
        },
        answer: (a) => ({
          action: "accept",
          _meta: null,
          content: Object.fromEntries(
            fields.flatMap(([key, f]) => {
              const v = a[key]?.trim();
              if (!v) return [];
              const hit = choices(f).find((o) => o.name === v);
              return [[key, hit ? hit.value : /number|integer/.test(f.type) ? Number(v) : f.type === "array" ? [v] : v]];
            })
          )
        }),
        decide: () => ({ action: "decline", content: null, _meta: null })
      };
    return {
      request: { id, kind: "other", why: from, what: cut([p.message ?? p.title ?? "请求确认", p.url].filter(Boolean).join("\n"), 1e3) },
      decide: (d) => ({ action: d === "deny" ? "decline" : "accept", content: d === "deny" ? null : {}, _meta: null })
    };
  }
  return void 0;
}
function askText(r) {
  const what = cut(oneLine(r.what ?? ""), 300);
  if (r.kind === "command") return `想运行 ${what}`;
  if (r.kind === "file") return what ? `想修改 ${what} 里的文件` : "想修改项目目录之外的文件";
  if (r.kind === "access") return `想要${what.startsWith("访问") || what.startsWith("读写") ? "" : "获得"}${what}`;
  if (r.kind === "question") return r.questions?.map((q) => q.text).filter(Boolean).join("\n") || r.why || "有问题需要你回答";
  return what || "有一项请求需要你确认";
}
var WHY = {
  usageLimitExceeded: "当前账号的额度已经用完，恢复后可以继续会话。",
  sessionBudgetExceeded: "这次会话的额度已经用完。",
  rateLimitExceeded: "请求过于频繁，请稍后继续会话。",
  serverOverloaded: "服务繁忙，请稍后继续会话。",
  internalServerError: "服务出现异常，请稍后继续会话。",
  modelNotFound: "当前账号用不了这个模型，请编辑任务换一个模型，再重新执行。",
  contextWindowExceeded: "会话内容太长，超出了模型能处理的范围，请重新执行。",
  unauthorized: "登录已经失效，请在 Codex 里重新登录。",
  sandboxError: "Codex 的沙盒没有启动成功。",
  httpConnectionFailed: "连接不上服务，请检查网络后继续会话。",
  responseStreamConnectionFailed: "连接不上服务，请检查网络后继续会话。",
  responseStreamDisconnected: "连接中断，请检查网络后继续会话。"
};
function explain(e) {
  const info = e?.codexErrorInfo;
  const key = typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info)[0] : "";
  let raw = String(e?.message ?? "").trim();
  try {
    raw = JSON.parse(raw).detail ?? JSON.parse(raw).error?.message ?? raw;
  } catch {
  }
  raw = cut(String(raw), 400);
  const why = WHY[key] ?? (/model\b.*(?:not supported|not found|does not exist|no access|not have access)/i.test(raw) ? WHY.modelNotFound : "");
  return [why, raw].filter(Boolean).join("\n") || "Codex 没有说明失败原因。";
}

// src/service/store.ts
var PRIORITIES = /* @__PURE__ */ new Set(["urgent", "high", "normal", "low"]);
var ACCESS_SET = /* @__PURE__ */ new Set(["ask", "auto", "full"]);
function normalizeTaskDefaults(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const src = raw;
  const model = typeof src.model === "string" && src.model.trim() ? src.model.trim() : void 0;
  const effort = typeof src.effort === "string" && src.effort.trim() ? src.effort.trim() : void 0;
  const rawAccess = typeof src.access === "string" ? src.access : void 0;
  const access3 = rawAccess && ACCESS_SET.has(rawAccess) ? rawAccess : void 0;
  const rawPriority = typeof src.priority === "string" ? src.priority : void 0;
  const priority = rawPriority && PRIORITIES.has(rawPriority) ? rawPriority : void 0;
  if (!model && !effort && !access3 && !priority) return void 0;
  return {
    ...model ? { model } : {},
    ...effort ? { effort } : {},
    ...access3 ? { access: access3 } : {},
    ...priority ? { priority } : {}
  };
}
var VERSION = 1;
var CHUNK = 150 * 1024;
var LAZY = 2e3;
var size = (v) => Buffer.byteLength(JSON.stringify(v));
var Store = class {
  tasks = /* @__PURE__ */ new Map();
  settings = { autoArchiveDays: 7, archiveChatWithTask: true };
  pendingDeleteThreads = [];
  readOnly = false;
  /** 最近一次写入失败的原因 */
  lastError = "";
  nextNo = 1;
  chunks = /* @__PURE__ */ new Map();
  queue = Promise.resolve();
  timers = /* @__PURE__ */ new Map();
  /** 写入失败、等待重试的任务 */
  dirty = /* @__PURE__ */ new Set();
  kv;
  log;
  constructor(kv2, log2 = () => {
  }) {
    this.kv = kv2;
    this.log = log2;
  }
  async load() {
    const meta = await this.kv.get("meta") ?? {};
    if ((meta.version ?? VERSION) > VERSION) this.readOnly = true;
    if (meta.settings) {
      const taskDefaults = normalizeTaskDefaults(meta.settings.taskDefaults);
      this.settings = {
        autoArchiveDays: typeof meta.settings.autoArchiveDays === "number" ? meta.settings.autoArchiveDays : this.settings.autoArchiveDays,
        archiveChatWithTask: typeof meta.settings.archiveChatWithTask === "boolean" ? meta.settings.archiveChatWithTask : true,
        ...taskDefaults ? { taskDefaults } : {}
      };
    }
    if (Array.isArray(meta.pendingDeleteThreads)) {
      this.pendingDeleteThreads = meta.pendingDeleteThreads.filter((x) => !!x && typeof x.threadId === "string" && x.threadId.length > 0).map((x) => ({
        threadId: x.threadId,
        taskCode: typeof x.taskCode === "string" ? x.taskCode : "",
        queuedAt: typeof x.queuedAt === "number" ? x.queuedAt : Date.now(),
        attempts: typeof x.attempts === "number" ? x.attempts : 0
      }));
    } else {
      this.pendingDeleteThreads = [];
    }
    const keys = await this.kv.keys();
    const stale = [];
    for (const key of keys.filter((k) => k.startsWith("arc:"))) {
      const list2 = await this.kv.get(key) ?? [];
      this.chunks.set(key, list2.map((t) => t.id));
      for (const t of list2) this.tasks.set(t.id, t);
    }
    for (const key of keys.filter((k) => k.startsWith("task:"))) {
      const t = await this.kv.get(key);
      if (!t?.id) continue;
      const old = this.tasks.get(t.id);
      if (old && old.updatedAt > t.updatedAt) {
        stale.push(async () => void await this.kv.delete(key));
        continue;
      }
      if (old) stale.push(() => this.dropFromChunk(t.id));
      this.tasks.set(t.id, t);
    }
    this.nextNo = Math.max(meta.nextNo ?? 1, 1 + Math.max(0, ...[...this.tasks.values()].map((t) => t.no)));
    if (!this.readOnly) for (const fn of stale) this.enqueue(fn);
  }
  takeNo() {
    const n = this.nextNo++;
    this.saveMeta();
    return n;
  }
  /** 持久化看板元数据、设置与待补删会话队列 */
  saveMeta() {
    this.enqueue(
      () => this.kv.set("meta", {
        version: VERSION,
        nextNo: this.nextNo,
        settings: this.settings,
        ...this.pendingDeleteThreads.length ? { pendingDeleteThreads: this.pendingDeleteThreads } : {}
      })
    );
  }
  /** lazy 用于动态等高频变化，合并后写入 */
  put(t, lazy = false) {
    this.tasks.set(t.id, t);
    if (lazy) {
      if (!this.timers.has(t.id)) {
        const timer = setTimeout(() => {
          this.timers.delete(t.id);
          this.write(t.id);
        }, LAZY);
        timer.unref?.();
        this.timers.set(t.id, timer);
      }
      return;
    }
    this.cancel(t.id);
    this.write(t.id);
  }
  remove(id) {
    this.cancel(id);
    this.tasks.delete(id);
    this.enqueue(async () => {
      await this.dropFromChunk(id);
      await this.kv.delete("task:" + id);
    });
  }
  /** 等全部写入完成。仍在合并等待中的先写出 */
  async flush() {
    for (const id of [...this.timers.keys()]) {
      this.cancel(id);
      this.write(id);
    }
    await this.queue;
  }
  cancel(id) {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }
  /** 重试之前失败的写入 */
  retry() {
    if (this.lastError) for (const id of [...this.dirty]) this.write(id);
  }
  write(id) {
    this.dirty.add(id);
    this.enqueue(async () => {
      const t = this.tasks.get(id);
      if (!t) return void this.dirty.delete(id);
      if (t.archivedAt) {
        await this.putInChunk(t);
        await this.kv.delete("task:" + id);
      } else {
        await this.kv.set("task:" + id, t);
        await this.dropFromChunk(id);
      }
      this.dirty.delete(id);
    });
  }
  async putInChunk(t) {
    const own = [...this.chunks].find(([, ids]) => ids.includes(t.id))?.[0];
    if (own) {
      const list2 = this.listOf(own);
      return void await this.kv.set(own, list2);
    }
    const extra = size(t);
    for (const [key, ids] of this.chunks) {
      const list2 = this.listOf(key);
      if (size(list2) + extra > CHUNK) continue;
      await this.kv.set(key, [...list2, t]);
      ids.push(t.id);
      return;
    }
    let n = 1;
    while (this.chunks.has("arc:" + n)) n++;
    await this.kv.set("arc:" + n, [t]);
    this.chunks.set("arc:" + n, [t.id]);
  }
  listOf(key) {
    return (this.chunks.get(key) ?? []).map((id) => this.tasks.get(id)).filter((t) => !!t);
  }
  async dropFromChunk(id) {
    for (const [key, ids] of this.chunks) {
      if (!ids.includes(id)) continue;
      const left = ids.filter((x) => x !== id);
      if (left.length) {
        await this.kv.set(key, left.map((x) => this.tasks.get(x)).filter(Boolean));
        this.chunks.set(key, left);
      } else {
        await this.kv.delete(key);
        this.chunks.delete(key);
      }
      return;
    }
  }
  enqueue(fn) {
    if (this.readOnly) return;
    this.queue = this.queue.then(fn).then(
      () => void (this.lastError = ""),
      (e) => {
        this.lastError = String(e?.message ?? e);
        this.log("保存失败：" + this.lastError);
      }
    );
  }
};

// src/service/service.ts
var UserError = class extends Error {
  code;
  constructor(message, code2 = "action_failed") {
    super(message);
    this.code = code2;
  }
};
var UNDO_FOR = 3e4;
var CODEX_FOR = 5 * 6e4;
var FILES_FOR = 8e3;
var READER_FOR = 12e4;
var QUEUE_WAIT = 6e4;
var WAKE_WAIT = 4500;
var WAKE_POLL = 180;
var WAKE_COOLDOWN = 6e4;
var OUTSIDE_WAIT = 30 * 6e4;
var BOARD_PLUGIN_ID = "codex-tasks@codex-tasks";
var PENDING_DELETE_TTL = 7 * DAY;
var PENDING_DELETE_MAX_ERRORS = 5;
var ARCHIVE_RETRY = 3e3;
var ARCHIVE_RETRY_SLOW = 10 * 6e4;
var ARCHIVE_GIVE_UP = 7 * DAY;
var ARCHIVE_SYNC_WAIT = 1500;
var ACTIVE_SYNC_KEEP = 2 * 36e5;
var POLICY = {
  ask: { sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "user" },
  auto: { sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "auto_review" },
  full: { sandbox: "danger-full-access", approvalPolicy: "never", approvalsReviewer: "user" }
};
var PRIORITY = ["urgent", "high", "normal", "low"];
var textOf = (e) => String(e?.message ?? e);
var norm = (p) => process.platform === "win32" ? path4.resolve(p).toLowerCase() : path4.resolve(p);
var within = (p, root) => norm(p) === norm(root) || norm(p).startsWith(norm(root) + path4.sep);
var occupied = (e) => /active writer|already (?:has|being)|locked|in use|another process/i.test(textOf(e));
var Service = class _Service {
  projects = [];
  workspaces = [];
  codex = { ready: true, models: [] };
  images;
  /** 视图、筛选和未提交的表单，关闭看板后再打开时还原 */
  ui = null;
  d;
  now;
  git;
  pace;
  lives = /* @__PURE__ */ new Map();
  busy = /* @__PURE__ */ new Set();
  posting = /* @__PURE__ */ new Map();
  filing = /* @__PURE__ */ new Map();
  undos = /* @__PURE__ */ new Map();
  metaJson = "";
  refreshing;
  codexAt = 0;
  /** 只用于查询的连接，不占用任何会话 */
  reader;
  readAt = 0;
  resting;
  /** 会话最近一次的更新时间，没有变化就不必再读 */
  seen = /* @__PURE__ */ new Map();
  active = /* @__PURE__ */ new Map();
  /** 外部（客户端托管）会话中已经同步到动态流的条目编号集合，防止轮询重复计入 */
  syncedItems = /* @__PURE__ */ new Map();
  /** 客户端唤醒回退后的冷却截止时间 */
  wakeCoolUntil = 0;
  looking = false;
  flushingDeletes = false;
  /** 会话归档依次执行，避免归档和撤销交错 */
  archiveJobs = Promise.resolve();
  /** 下次重试会话归档的时间，排队或执行中为无穷大 */
  archiveRetryAt = /* @__PURE__ */ new Map();
  constructor(d) {
    this.d = d;
    this.now = d.now ?? Date.now;
    this.git = d.git ?? git_exports;
    this.pace = d.pace ?? 1;
    this.images = new Images(path4.join(d.dir, "images"));
  }
  get store() {
    return this.d.store;
  }
  log(m) {
    this.d.log?.(m);
  }
  get treeRoot() {
    return path4.join(this.d.dir, "worktrees");
  }
  /** 正在执行或正在处理的数量，不为零时后台不能退出 */
  get running() {
    return this.lives.size + this.busy.size;
  }
  /** 是否存在交由 Codex 桌面客户端运行中的任务，用于加快只读轮询与保持后台活跃 */
  get hasOutsideRunning() {
    for (const t of this.store.tasks.values()) {
      if (!t.archivedAt && t.status === "running" && t.run?.outside) return true;
    }
    return false;
  }
  /** 收到前端桌面端在线信号时立即清除唤醒冷却，恢复优先交由客户端无锁执行 */
  noteDesktopOnline() {
    this.wakeCoolUntil = 0;
  }
  /** 是否存在尚未完成的会话归档或延迟补删待办 */
  get hasPendingSync() {
    if (this.store.readOnly) return false;
    if (this.store.pendingDeleteThreads.length > 0) return true;
    for (const t of this.store.tasks.values()) if (t.run?.archiving) return true;
    return false;
  }
  /** 是否存在近期产生的会话归档或补删待办，用于在客户端关闭释放写锁期间保持后台守候 */
  hasActiveSync(maxAgeMs = ACTIVE_SYNC_KEEP) {
    if (this.store.readOnly) return false;
    const now = this.now();
    if (this.store.pendingDeleteThreads.some((x) => now - x.queuedAt < maxAgeMs)) return true;
    for (const t of this.store.tasks.values()) {
      if (t.run?.archiving && now - t.run.archiving.since < maxAgeMs) return true;
    }
    return false;
  }
  /** 初始化存储、归档巡检、异常任务恢复以及待补删会话重试 */
  async init(resume = false) {
    await this.store.load();
    this.sweep();
    for (const t of this.store.tasks.values())
      if (!t.archivedAt && t.run && !t.run.outside && (t.status === "running" || t.run.request)) void this.recover(t, resume);
    if (this.store.pendingDeleteThreads.length) void this.flushPendingThreadDeletes();
  }
  async dispose() {
    clearTimeout(this.resting);
    for (const x of [...this.posting.values(), ...this.filing.values()]) clearTimeout(x);
    await Promise.all([...[...this.lives.values()].map((l) => l.link.close()), this.reader?.then((l) => l.close(), () => {
    })]);
    await this.store.flush();
  }
  /* ---------- 项目、目录与模型 ---------- */
  read(method, params = {}, timeout) {
    this.readAt = this.now();
    if (!this.reader) {
      const p = this.d.connect();
      this.reader = p;
      const drop = () => void (this.reader === p && (this.reader = void 0));
      p.then((l) => l.lost(drop), drop);
      this.rest();
    }
    return this.reader.then((l) => l.call(method, params, timeout));
  }
  rest() {
    clearTimeout(this.resting);
    this.resting = setTimeout(() => {
      if (this.now() - this.readAt < READER_FOR) return this.rest();
      const p = this.reader;
      this.reader = void 0;
      void p?.then((l) => l.close(), () => {
      });
    }, READER_FOR / 2);
    this.resting.unref?.();
  }
  async pages(method) {
    const out = [];
    let cursor = null;
    do {
      const r = await this.read(method, { limit: 100, cursor });
      out.push(...r.data);
      cursor = r.nextCursor;
    } while (cursor && out.length < 1e3);
    return out;
  }
  /** force 时重新读取模型和登录状态 */
  refresh(force = false) {
    if (force) this.codexAt = 0;
    this.refreshing ??= this.load().finally(() => this.refreshing = void 0);
    return this.refreshing;
  }
  async load() {
    const stale = this.now() - this.codexAt > (this.codex.ready && this.codex.models.length ? CODEX_FOR : 1e4);
    try {
      await Promise.all([this.loadProjects(), stale && this.loadCodex()]);
    } catch (e) {
      this.log("读取 Codex 信息失败：" + textOf(e));
      if (!this.projects.length) this.codex = { ...this.codex, ready: false, problem: textOf(e) };
    }
    this.postMeta();
  }
  postMeta() {
    const json = JSON.stringify(this.meta());
    if (json === this.metaJson) return;
    this.metaJson = json;
    this.d.post("meta", this.meta());
  }
  async loadProjects() {
    const own = [this.treeRoot, path4.join(codexHome(), "worktrees")];
    const found = await Promise.all(
      (await this.pages("project/list")).map(async (p) => {
        const list2 = [];
        let git2 = false;
        const add = (dir2, branch) => {
          if (!list2.some((w) => norm(w.path) === norm(dir2))) list2.push({ id: dir2, projectId: p.id, name: path4.basename(dir2) || dir2, branch, path: dir2 });
        };
        for (const { path: root } of p.roots ?? []) {
          if (!root || !await stat3(root).then((s2) => s2.isDirectory(), () => false)) continue;
          const trees2 = await this.git.trees(root);
          if (!trees2) {
            add(root, "");
            continue;
          }
          git2 = true;
          const here = trees2.find((x) => norm(x.path) === norm(root));
          if (here) {
            add(root, here.branch);
            for (const x of trees2) if (!own.some((o) => within(x.path, o))) add(x.path, x.branch);
          } else {
            const top2 = await this.git.top(root);
            add(root, top2 && trees2.find((x) => norm(x.path) === norm(top2))?.branch || "");
          }
        }
        return list2.length ? { project: { id: p.id, name: p.name, git: git2, dir: path4.basename(list2[0].path) }, list: list2 } : null;
      })
    );
    this.projects = found.flatMap((f) => f ? [f.project] : []);
    this.workspaces = found.flatMap((f) => f?.list ?? []);
  }
  async loadCodex() {
    this.codexAt = this.now();
    const [models, conf] = await Promise.all([this.pages("model/list"), this.read("config/read").then((r) => r.config ?? {}, () => ({}))]);
    this.codex = {
      ready: this.codex.ready || !this.codex.models.length,
      problem: this.codex.models.length ? this.codex.problem : void 0,
      models: models.filter((m) => !m.hidden).map((m) => ({ id: m.model ?? m.id, name: m.displayName || m.id, note: m.description || void 0, efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort), effort: m.defaultReasoningEffort })),
      model: conf.model ?? void 0,
      effort: conf.model_reasoning_effort ?? void 0
    };
    void this.read("account/read", {}, 2e4).then(
      (a) => {
        const out = a.requiresOpenaiAuth && !a.account;
        this.codex = { ...this.codex, ready: !out, problem: out ? "还没有登录 Codex。请先在 Codex 里登录，再回来执行任务。" : void 0 };
        this.postMeta();
      },
      () => {
      }
    );
  }
  meta() {
    return { projects: this.projects, workspaces: this.workspaces, codex: this.codex, settings: this.store.settings };
  }
  async snapshot() {
    const wait = this.refresh();
    await (this.metaJson ? Promise.race([wait, new Promise((r) => setTimeout(r, 400 * this.pace))]) : wait);
    const tasks = [...this.store.tasks.values()];
    const last = tasks.reduce((a, b) => a && a.no > b.no ? a : b, void 0);
    return {
      ...this.meta(),
      tasks: tasks.map((t) => this.view(t)),
      promptRequests: this.promptRequests(),
      prefer: last ? { workspaceId: last.workspaceId, model: last.model, effort: last.effort, access: last.access, worktree: last.worktree } : {},
      ui: this.ui,
      readOnly: this.store.readOnly
    };
  }
  /** 生成供前端展示的任务摘要视图，包含尚未完成的会话同步状态 */
  view(t) {
    const { run: r, ...rest } = t;
    if (!r) return rest;
    const { startedAt, endedAt, now, calls, ask, request, thread, worktree, outside, archiving } = r;
    return {
      ...rest,
      branch: r.branch,
      path: r.path,
      run: { startedAt, endedAt, now, calls, ask, request, thread, worktree, outside, ...archiving ? { archiving } : {} }
    };
  }
  detail(id) {
    const r = this.need(id).run;
    return { id, feed: (r?.feed ?? []).map(({ names: _, ...f }) => f), files: r?.files ?? [], messages: r?.messages ?? [], result: r?.result };
  }
  need(id) {
    const t = this.store.tasks.get(id);
    if (!t) throw new UserError("任务已经不存在", "invalid_params");
    return t;
  }
  writable() {
    if (this.store.readOnly) throw new UserError("任务数据由更新版本的插件创建，请先升级插件", "conflict");
  }
  /* ---------- 保存与推送 ---------- */
  /** lazy 用于动态等高频变化：合并写入，也不改变更新时间 */
  touch(t, lazy = false) {
    if (this.store.tasks.get(t.id) !== t) return t;
    if (!lazy) t.updatedAt = this.now();
    this.store.put(t, lazy);
    if (!this.posting.has(t.id))
      this.posting.set(
        t.id,
        setTimeout(() => {
          this.posting.delete(t.id);
          const cur = this.store.tasks.get(t.id);
          if (cur) this.d.post("task", this.view(cur));
        }, 200 * this.pace)
      );
    return t;
  }
  /** 整理界面传来的内容，只保留有效的图片编号 */
  pics(list2, max) {
    const ids = Array.isArray(list2) ? [...new Set(list2.filter(Images.valid))].slice(0, max) : [];
    return ids.length ? ids : void 0;
  }
  checks(list2) {
    return (list2 ?? []).map((a) => ({ text: String(a?.text ?? "").trim().slice(0, 300), done: !!a?.done, images: this.pics(a?.images, 4) })).filter((a) => a.text || a.images).slice(0, 30).map((a) => ({ ...a, text: a.text || "与图片一致" }));
  }
  /** 从会话编号或 codex://threads/ 链接中提取纯 Codex 会话编号 */
  static normalizeThreadId(raw) {
    const text = raw.trim();
    if (!text) return "";
    return text.replace(/^codex:\/\/threads\//i, "").trim();
  }
  /** 只读查询指定 Codex 会话详情，不发送消息也不打断原会话执行 */
  async inspectThread(rawThreadId) {
    const threadId = _Service.normalizeThreadId(rawThreadId);
    if (!threadId) throw new UserError("请提供有效的 Codex 会话编号", "invalid_params");
    const res = await this.read("thread/read", { threadId, includeTurns: true }).catch((e) => {
      throw new UserError("未找到指定的 Codex 会话：" + textOf(e), "invalid_params");
    });
    const thread = res?.thread;
    if (!thread?.id) throw new UserError("未找到指定的 Codex 会话，请确认会话编号是否正确", "invalid_params");
    return { threadId: String(thread.id), thread };
  }
  /** 将新建任务直接绑定到已有 Codex 会话，仅同步状态与消息而不发送新指令 */
  async attachExistingThread(t, w, threadId, thread) {
    const now = this.now();
    const turns = Array.isArray(thread.turns) ? thread.turns : [];
    const lastTurn = turns.at(-1);
    const going = !!lastTurn && !lastTurn.completedAt && (lastTurn.status === "inProgress" || lastTurn.status === "interrupted");
    const messages = toMessages(turns, w.path);
    const lastMsg = messages.at(-1);
    const run2 = {
      branch: w.branch,
      path: w.path,
      thread: threadId,
      turn: lastTurn?.id,
      outside: going ? true : void 0,
      startedAt: now,
      reported: true,
      now: going ? lastMsg && lastMsg.role !== "user" ? lastMsg.role === "agent" ? headline(lastMsg.text) : lastMsg.text : "Codex 会话正在处理" : "已关联已有会话",
      calls: [],
      feed: [],
      files: [],
      messages
    };
    run2.base = await this.git.head(w.path);
    pushFeed(run2, { at: now, kind: "start", text: "关联已有 Codex 会话", detail: run2.branch || run2.path });
    Object.assign(t, { status: "running", reason: void 0, doneAt: void 0, run: run2 });
    if (typeof thread.updatedAt === "number") this.seen.set(threadId, thread.updatedAt);
    this.active.set(threadId, now);
    if (going) {
      this.touch(t);
    } else {
      this.finish(t, lastTurn);
    }
    void this.collect(t);
    this.log(`已将任务 ${code(t)} 绑定到已有 Codex 会话：${threadId}（状态：${t.status}${t.reason ? `/${t.reason}` : ""}）`);
    return this.view(t);
  }
  /** 创建或更新任务；创建时传入 threadId 可直接绑定已有 Codex 会话而不启动新会话 */
  async save(v) {
    this.writable();
    const title = String(v.title ?? "").trim().slice(0, 120);
    if (!title) throw new UserError("请填写任务名称", "invalid_params");
    const old = v.id ? this.need(v.id) : void 0;
    const common = {
      title,
      desc: String(v.desc ?? "").trim().slice(0, 2e4),
      images: this.pics(v.images, 9),
      accept: this.checks(v.accept),
      priority: PRIORITY.includes(v.priority) ? v.priority : "normal",
      model: v.model || void 0,
      effort: v.effort || void 0,
      access: Object.hasOwn(POLICY, v.access) ? v.access : "full",
      start: v.start || void 0,
      due: v.due || void 0
    };
    if (old && old.status !== "todo") return { task: this.view(this.touch(Object.assign(old, common))) };
    const at = () => this.workspaces.find((x) => x.id === v.workspaceId);
    if (!at()) await this.refresh();
    const w = at();
    if (!w && old?.workspaceId !== v.workspaceId) throw new UserError("请选择一个可用的项目", "invalid_params");
    const place = w ? { projectId: w.projectId, projectName: this.projects.find((p) => p.id === w.projectId)?.name ?? w.name, workspaceId: w.id, branch: w.branch, path: w.path } : {};
    const extra = { ...common, ...place, worktree: !!v.worktree };
    if (old) return { task: this.view(this.touch(Object.assign(old, extra))) };
    const rawThreadId = typeof v.threadId === "string" ? v.threadId.trim() : "";
    let attached;
    if (rawThreadId) {
      attached = await this.inspectThread(rawThreadId);
      const conflict = [...this.store.tasks.values()].find(
        (x) => !x.archivedAt && (x.status === "running" || x.status === "pending") && x.run?.thread === attached.threadId
      );
      if (conflict) throw new UserError(`该会话已关联到任务 ${code(conflict)}`, "conflict");
    }
    const now = this.now();
    const no = this.store.takeNo();
    const t = { id: `t${no}-${now.toString(36)}`, no, status: "todo", createdAt: now, updatedAt: now, ...extra };
    this.store.tasks.set(t.id, t);
    if (attached) {
      return { task: await this.attachExistingThread(t, w, attached.threadId, attached.thread) };
    }
    this.touch(t);
    if (!v.run) return { task: this.view(t) };
    try {
      return { task: await this.run(t.id, t.worktree ? "new" : "here") };
    } catch (e) {
      return { task: this.view(t), error: textOf(e) };
    }
  }
  patch(id, p) {
    this.writable();
    const t = this.need(id);
    const at = t.updatedAt;
    if (p.priority && PRIORITY.includes(p.priority)) t.priority = p.priority;
    if (p.accept) t.accept = this.checks(p.accept);
    this.touch(t);
    t.updatedAt = at;
    return this.view(t);
  }
  /* ---------- 执行 ---------- */
  async exclusive(id, fn) {
    this.writable();
    if (this.busy.has(id)) throw new UserError("上一步操作还没有完成，请稍候", "conflict");
    this.busy.add(id);
    try {
      return await fn();
    } finally {
      this.busy.delete(id);
    }
  }
  /** 交给 Codex 的任务说明。图片随消息一起发送，正文里按顺序编号 */
  brief(t) {
    const pics = [];
    const label = (ids) => ids.map((id) => `图片 ${pics.push(id)}`).join("、");
    const parts = [t.title];
    if (t.desc) parts.push(t.desc);
    if (t.images?.length) parts.push(`任务图片：${label(t.images)}`);
    if (t.accept.length) parts.push("验收标准：\n" + t.accept.map((a, i) => `${i + 1}. ${a.text}${a.images?.length ? `（见${label(a.images)}）` : ""}`).join("\n"));
    if (pics.length) parts.push(`随消息附上了 ${pics.length} 张图片，按上面的编号排列。它们是需求的一部分。`);
    parts.push("完成后请用几句话说明改了什么、怎么验证的。如果需要我做决定，请直接提问并等待我的回复。");
    parts.push(`只有全部要求都做完并验证过，才在回复的最后单独写一行「${DONE_MARK}」。只完成了其中一步，或者还要等我确认才能继续时，不要写这一行。`);
    return { text: parts.join("\n\n"), pics };
  }
  input(text, pics = []) {
    return [{ type: "text", text, text_elements: [] }, ...pics.map((id) => ({ type: "localImage", path: this.images.file(id) }))];
  }
  /** 仅向界面展示独立建单会话的待答复请求，不写入任务库 */
  promptRequests() {
    return [...this.lives.values()].flatMap((live) => live.prompt && live.asked ? [this.view(live.prompt)] : []);
  }
  /** 新建项目会话，使用看板选定的模型与执行权限 */
  async newSession(t, link, cwd) {
    const { thread } = await link.call("thread/start", { cwd, model: t.model ?? null, projectId: t.projectId, serviceName: "codex-tasks", ...POLICY[t.access] });
    if (!thread?.id) throw new UserError("创建会话失败，未收到会话编号");
    return thread.id;
  }
  /** 判断当前是否具备唤醒 Codex 桌面客户端同进程执行的条件 */
  async canTryWake() {
    if (!this.d.wake || this.now() < this.wakeCoolUntil) return false;
    if (!this.d.desktopOnline) return true;
    return this.d.desktopOnline().catch(() => false);
  }
  /** 构造供 thread/settings/update 持久化写入的沙盒策略对象 */
  sandboxPolicyFor(access3, cwd) {
    if (access3 === "full") return { type: "dangerFullAccess" };
    return { type: "workspaceWrite", writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false };
  }
  /** 将任务的模型、推理强度、沙盒权限及插件开关持久化写入会话配置，确保客户端跨进程恢复时完整继承 */
  async saveThreadSettings(link, threadId, cwd, t, allowPlugin) {
    await link.call("thread/settings/update", {
      threadId,
      approvalPolicy: POLICY[t.access].approvalPolicy,
      approvalsReviewer: POLICY[t.access].approvalsReviewer,
      sandboxPolicy: this.sandboxPolicyFor(t.access, cwd),
      ...t.model ? { model: t.model } : {},
      ...t.effort ? { effort: t.effort } : {},
      disabledPluginIds: allowPlugin ? [] : [BOARD_PLUGIN_ID]
    }).catch((e) => this.log(`持久化会话配置失败（${threadId}，将沿用默认配置）：${textOf(e)}`));
  }
  /** 无锁入队消息并静默唤醒 Codex 桌面客户端接管执行，超时未消费时安全撤回并返回回退标记 */
  async handoffToClient(threadId, input, prevTurnId) {
    const clientMsgId = `codex-tasks-${this.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    let queuedId;
    try {
      const added = await this.read("thread/queue/add", { threadId, clientUserMessageId: clientMsgId, input });
      queuedId = added?.queuedSubmission?.id;
    } catch (e) {
      this.log(`入队等待客户端接管失败（${threadId}），将回退本地连接：${textOf(e)}`);
      return { handedOff: false };
    }
    const cancelQueued = async () => {
      if (!queuedId) return false;
      try {
        const res = await this.read("thread/queue/delete", { threadId, queuedSubmissionId: queuedId });
        return res?.deleted === false;
      } catch (e) {
        this.log(`撤回未消费队列消息异常（${threadId}）：${textOf(e)}`);
        return false;
      }
    };
    try {
      await this.d.wake(threadId);
    } catch (e) {
      this.log(`发送客户端静默唤醒失败（${threadId}），将回退本地连接：${textOf(e)}`);
      const alreadyConsumed = await cancelQueued();
      return alreadyConsumed ? { handedOff: true } : { handedOff: false };
    }
    const waitMs = Math.max(40, Math.round(WAKE_WAIT * this.pace));
    const pollMs = Math.max(8, Math.round(WAKE_POLL * this.pace));
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, pollMs));
      const list2 = await this.read("thread/queue/list", { threadId, limit: 10 }).catch(() => void 0);
      const items = Array.isArray(list2?.data) ? list2.data : [];
      const stillQueued = queuedId ? items.some((x) => x?.id === queuedId) : items.length > 0;
      if (!stillQueued) {
        const latest = await this.latest(threadId).catch(() => void 0);
        const turn = latest && latest.id !== prevTurnId ? latest : void 0;
        this.log(`Codex 桌面客户端已无锁接管会话：${threadId}${turn?.id ? `（turn=${turn.id}）` : ""}`);
        return { handedOff: true, turn };
      }
    }
    const consumedOnCancel = await cancelQueued();
    if (consumedOnCancel) {
      const latest = await this.latest(threadId).catch(() => void 0);
      const turn = latest && latest.id !== prevTurnId ? latest : void 0;
      this.log(`Codex 桌面客户端在撤回前完成接管：${threadId}`);
      return { handedOff: true, turn };
    }
    this.wakeCoolUntil = this.now() + WAKE_COOLDOWN;
    this.log(`Codex 桌面客户端未在 ${waitMs}ms 内接管会话 ${threadId}，已撤回排队消息并回退本地连接`);
    return { handedOff: false };
  }
  /** 在已登记的工作区启动独立会话，优先交由 Codex 桌面客户端无锁接管并立即打开，客户端离线时回退本地连接 */
  async startPrompt(v, defaults, deferOpen = false) {
    this.writable();
    if (!Array.isArray(v.images) || !v.images.every(Images.valid)) throw new UserError("图片编号无效，请重新添加图片");
    if (typeof v.request !== "string" || !v.request.trim() && !v.images.length) throw new UserError("请填写需求或添加图片");
    if (v.status !== "执行中" && v.status !== "待执行") throw new UserError("请选择建单状态");
    const w = this.workspaces.find((item) => item.id === v.workspaceId && item.projectId === v.projectId);
    if (!w) throw new UserError("项目或工作区已不可用，请重新选择项目");
    const agent = this.codex;
    if (!agent.ready && agent.problem) throw new UserError(agent.problem);
    for (const image of v.images) {
      const file = await stat3(this.images.file(image)).catch(() => null);
      if (!file?.isFile() || !file.size) throw new UserError("图片已失效，请重新添加");
    }
    const cwd = w.path;
    const now = this.now();
    const projectName = this.projects.find((p) => p.id === w.projectId)?.name ?? w.name;
    const text = buildPromptText({ projectName, projectPath: cwd, status: v.status, request: v.request, imageCount: v.images.length });
    const t = {
      id: "prompt:" + randomUUID(),
      no: 0,
      title: "提示词建单",
      desc: "",
      accept: [],
      projectId: w.projectId,
      projectName,
      workspaceId: w.id,
      branch: w.branch,
      path: cwd,
      ...defaults,
      priority: "normal",
      worktree: false,
      status: "todo",
      createdAt: now,
      updatedAt: now
    };
    const run2 = { path: cwd, branch: w.branch, startedAt: now, now: "正在启动 Codex", calls: [], feed: [], files: [], messages: [] };
    this.log(`正在启动建单会话：${projectName}，${v.status}，图片 ${v.images.length} 张`);
    return this.exclusive(t.id, async () => {
      let link;
      const payload = this.input(text, v.images);
      try {
        link = await this.d.connect(cwd, { allowPlugin: true });
        run2.thread = await this.newSession(t, link, cwd);
        if (await this.canTryWake()) {
          await link.call("thread/name/set", { threadId: run2.thread, name: cut(`提示词建单 · ${projectName}`, 80) }).catch((e) => this.log("建单会话命名失败：" + textOf(e)));
          await this.saveThreadSettings(link, run2.thread, cwd, t, true);
          await link.close();
          link = void 0;
          const handoff = await this.handoffToClient(run2.thread, payload);
          if (handoff.handedOff) {
            const url = `codex://threads/${run2.thread}`;
            if (!deferOpen) await this.d.launch?.(url).catch((e) => this.log("自动打开建单会话失败：" + textOf(e)));
            this.log(`已由 Codex 桌面客户端无锁接管建单会话：${run2.thread}`);
            return { thread: run2.thread, opened: true, url };
          }
          link = await this.d.connect(cwd, { allowPlugin: true });
          await link.call("thread/resume", { threadId: run2.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] });
        }
        await this.begin(t, run2, link, payload, true);
      } catch (error) {
        await link?.close();
        this.log(`建单会话启动失败：${error?.name}`);
        if (error instanceof UserError) throw error;
        throw new UserError("Codex 建单会话启动失败，请先检查项目会话，避免重复建单");
      }
      this.log(`已启动建单会话：${run2.thread}（等待本轮结束释放写锁后自动打开）`);
      return { thread: run2.thread, opened: false };
    });
  }
  /** 启动任务执行，优先预建落盘并唤醒 Codex 桌面客户端同进程无锁执行，离线或未接管时回退本地连接 */
  run(id, mode) {
    return this.exclusive(id, async () => {
      const t = this.need(id);
      if (t.status === "running") throw new UserError("任务正在执行", "conflict");
      if (t.run?.request) throw new UserError("Codex 正在等你答复，请先处理或停止", "conflict");
      const at = () => this.workspaces.find((x) => x.id === t.workspaceId);
      if (!at()) await this.refresh();
      const w = at();
      if (!w) throw new UserError(t.status === "todo" ? "项目目录已经不存在，请编辑任务重新选择" : "项目目录已经不存在，可以移回「未开始」后重新选择");
      if (!this.codex.ready && this.codex.problem) throw new UserError(this.codex.problem);
      let tree;
      if (mode === "new") {
        if (!this.projects.find((p) => p.id === w.projectId)?.git) throw new UserError("这个项目不是 Git 仓库，不能新建工作树");
        const name = code(t).toLowerCase();
        tree = await this.git.addTree(w.path, path4.join(this.treeRoot, path4.basename(w.path) || "project", name), "codex/" + name).catch((e) => {
          throw new UserError("新建工作树失败：" + textOf(e));
        });
      }
      const cwd = tree?.path ?? w.path;
      const run2 = { branch: tree?.branch ?? w.branch, path: cwd, worktree: tree?.path, startedAt: this.now(), now: "正在启动 Codex", calls: [], feed: [], files: [], messages: [] };
      let link;
      try {
        run2.base = await this.git.head(cwd);
        if (!tree) run2.baseline = this.git.baselineOf(await this.git.changes(cwd, run2.base) ?? []);
        link = await this.d.connect(cwd);
        run2.thread = await this.newSession(t, link, cwd);
        await link.call("thread/name/set", { threadId: run2.thread, name: cut(`${code(t)} ${t.title}`, 80) }).catch((e) => this.log("会话命名失败：" + textOf(e)));
        const { text, pics } = this.brief(t);
        const payload = this.input(text, pics);
        if (await this.canTryWake()) {
          await this.saveThreadSettings(link, run2.thread, cwd, t, false);
          await link.close();
          link = void 0;
          const handoff = await this.handoffToClient(run2.thread, payload);
          if (handoff.handedOff) {
            this.syncedItems.delete(t.id);
            pushFeed(run2, { at: run2.startedAt, kind: "start", text: "交由 Codex 客户端执行", detail: run2.branch || run2.path });
            Object.assign(run2, {
              outside: true,
              turn: handoff.turn?.id,
              queued: handoff.turn ? void 0 : this.now(),
              now: "Codex 客户端正在处理"
            });
            Object.assign(t, { status: "running", reason: void 0, doneAt: void 0, run: run2 });
            this.active.set(run2.thread, this.now());
            this.log(`任务 ${code(t)} 已交由 Codex 桌面客户端无锁执行：${run2.thread}`);
            const view = this.view(this.touch(t));
            void this.peek(t).catch(() => {
            });
            return view;
          }
          link = await this.d.connect(cwd);
          await link.call("thread/resume", { threadId: run2.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] });
        }
        pushFeed(run2, { at: run2.startedAt, kind: "start", text: "启动 Codex", detail: run2.branch || run2.path });
        await this.begin(t, run2, link, payload);
      } catch (e) {
        await link?.close();
        if (tree) await this.git.removeTree(tree.path).catch(() => {
        });
        throw new UserError("Codex 启动失败：" + explain({ message: textOf(e) }));
      }
      return this.view(this.touch(t));
    });
  }
  /** 启动任务或独立建单会话的一轮，保留授权通道，发送失败时恢复原状态 */
  async begin(t, run2, link, input, isPrompt = false) {
    const live = { prompt: isPrompt ? t : void 0, link, run: run2, turn: "", items: [], queue: [], extra: [], over: false };
    const before = { status: t.status, reason: t.reason, doneAt: t.doneAt, run: t.run };
    const { endedAt, ask, outside, queued } = run2;
    Object.assign(run2, { endedAt: void 0, ask: void 0, request: void 0, outside: void 0, queued: void 0 });
    Object.assign(t, { status: "running", reason: void 0, doneAt: void 0, run: run2 });
    this.lives.set(t.id, live);
    link.listen((n) => this.hear(t, live, n));
    link.lost((why) => {
      if (live.over || !live.turn) return;
      this.end(t, live);
      if (live.prompt) this.d.post("notice", "建单会话连接中断，请检查会话 " + live.run.thread);
      this.pend(t, "lost", `${why}
会话仍然保留，可以继续。`, { kind: "fail", text: "Codex 意外退出" });
    });
    try {
      const { turn } = await link.call("turn/start", { threadId: run2.thread, input, model: t.model ?? null, effort: t.effort ?? null });
      if (!turn?.id) throw new UserError("未收到首条消息回执，请先检查会话再重试");
      live.turn = run2.turn = turn.id;
      if (run2.now.startsWith("正在")) run2.now = "正在思考";
    } catch (e) {
      if (live.over) return;
      this.end(t, live);
      Object.assign(run2, { endedAt, ask, outside, queued });
      Object.assign(t, before);
      throw e;
    }
  }
  /** 结束本轮并移除建单会话中尚未答复的请求，建单会话正常结束后等待连接完全关闭再自动打开 */
  end(t, live, openAfterClose = false) {
    live.over = true;
    live.run.request = void 0;
    if (live.extra.length) live.run.unsent = live.extra;
    if (this.lives.get(t.id) === live) this.lives.delete(t.id);
    if (live.prompt) this.d.post("promptRequests", this.promptRequests());
    const closing = live.link.close().catch(() => {
    });
    if (openAfterClose && live.prompt && live.run.thread && this.d.launch) {
      const threadId = live.run.thread;
      const launch2 = this.d.launch;
      void closing.then(async () => {
        try {
          await launch2(`codex://threads/${threadId}`);
          this.log(`建单会话已结束并释放写锁，已自动打开会话：${threadId}`);
        } catch {
          this.log(`建单会话已结束，但未能自动打开：${threadId}`);
        }
      });
    }
  }
  hear(t, live, n) {
    if (live.over) return;
    const r = live.run;
    const p = n.params ?? {};
    if (n.id !== void 0) return this.asked(t, live, n);
    if (n.method === "item/started") {
      const a = describe(p.item, r.path);
      if (!a || a.kind === "web" && !a.target) return;
      addActivity(r, a, this.now());
      this.touch(t, true);
    } else if (n.method === "item/completed") {
      const { item } = p;
      live.items.push(item);
      if (item.type === "agentMessage" && item.text?.trim()) r.now = headline(item.text) || r.now;
      if (item.type === "userMessage") live.extra = live.extra.filter((x) => !item.content?.some((c) => c.text === x));
      if (item.type === "webSearch") {
        const a = describe(item, r.path);
        if (a?.target) addActivity(r, a, this.now());
      }
      if (item.type === "fileChange") this.note(r, item);
      if (item.type === "fileChange" || item.type === "commandExecution") this.queueFiles(t);
      if (item.type !== "userMessage" && addMsg(r.messages ??= [], item, r.path)) this.touch(t, true);
    } else if (n.method === "serverRequest/resolved") {
      if (live.asked?.rpc === p.requestId) this.next(t, live);
      else live.queue = live.queue.filter((x) => x.rpc !== p.requestId);
    } else if (n.method === "turn/completed" && (!live.turn || p.turn.id === live.turn)) {
      live.turn = r.turn = p.turn.id;
      this.end(t, live, !!live.prompt);
      if (live.prompt) return;
      this.settle(t, p.turn, lastWords(live.items) || lastWords(p.turn.items));
    }
  }
  /** 不是 Git 目录时，从会话里记录改过的文件 */
  note(r, item) {
    if (r.base) return;
    for (const c of item.changes ?? []) {
      const file = path4.isAbsolute(c.path) ? path4.relative(r.path, c.path).replace(/\\/g, "/") : c.path;
      if (!r.files.some((f) => f.path === file)) r.files.push({ path: file, add: -1, del: -1 });
    }
  }
  /** 一轮结束，决定是等确认、等验收还是失败 */
  settle(t, turn, last) {
    const r = t.run;
    const { text, done } = splitMark(last);
    if (text) r.result = text;
    r.outside = void 0;
    if (turn.status === "failed") {
      const why = explain(turn.error);
      (r.messages ??= []).push({ role: "error", text: why });
      this.pend(t, "failed", why, { kind: "fail", text: "执行失败" });
    } else if (turn.status === "interrupted") this.pend(t, "stopped", "执行被中断，会话仍然保留，可以继续。", { kind: "stop", text: "执行被中断" });
    else if (!done && asksQuestion(text)) this.pend(t, "question", text, { kind: "ask", text: "等你确认" });
    else if (!done && text && !r.reported) this.pend(t, "paused", text, { kind: "ask", text: "Codex 停下了，没有报告任务完成" });
    else this.pend(t, "review", text || "本轮执行已结束，请检查结果。", { kind: "done", text: "本轮执行结束" });
    if (done && turn.status === "completed") r.reported = true;
    void this.collect(t);
  }
  pend(t, reason, ask, feed2) {
    const r = t.run;
    const now = this.now();
    Object.assign(r, { ask, endedAt: now, queued: void 0 });
    pushFeed(r, { at: now, ...feed2 });
    Object.assign(t, { status: "pending", reason, doneAt: void 0 });
    this.touch(t);
  }
  /* ---------- 请求与答复 ---------- */
  asked(t, live, n) {
    const a = toRequest(n.method, n.params ?? {}, `${n.params?.turnId ?? ""}:${n.id}`, live.run.path);
    if (!a) return live.link.refuse(n.id);
    if (t.access === "full" && a.request.kind !== "question" && a.decide) {
      const reply = a.decide(a.request.session ? "session" : "allow");
      queueMicrotask(() => {
        if (!live.over) live.link.answer(n.id, reply);
      });
      pushFeed(live.run, { at: this.now(), kind: "reply", text: "已按完全访问自动放行", detail: this.what(a) });
      this.touch(t, true);
      return;
    }
    const item = { ...a, rpc: n.id };
    if (live.asked) live.queue.push(item);
    else this.show(t, live, item);
  }
  /** 展示授权或提问，独立建单会话通过专用事件通知看板 */
  show(t, live, item) {
    live.asked = item;
    live.run.request = item.request;
    const q = item.request.kind === "question";
    this.pend(t, q ? "question" : "permission", askText(item.request), { kind: "ask", text: q ? "提出问题" : "请求授权", detail: this.what(item) });
    if (live.prompt) this.d.post("promptRequests", this.promptRequests());
  }
  what = (a) => a.request.what ? cut(a.request.what.split("\n")[0], 160) : void 0;
  /** 处理当前请求后切到下一项或清空对应的会话请求 */
  next(t, live) {
    live.asked = void 0;
    live.run.request = void 0;
    const more = live.queue.shift();
    if (more) return this.show(t, live, more);
    Object.assign(live.run, { ask: void 0, endedAt: void 0, now: "正在思考" });
    Object.assign(t, { status: "running", reason: void 0 });
    this.touch(t);
    if (live.prompt) this.d.post("promptRequests", this.promptRequests());
  }
  /** 校验答复与当前待处理请求一致，建单会话只从运行中的连接取回 */
  pending(id, request) {
    this.writable();
    const live = this.lives.get(id);
    const t = live?.prompt ?? this.need(id);
    if (!live?.asked || live.asked.request.id !== request) throw new UserError("这项请求已经处理过了", "conflict");
    return { t, live, a: live.asked };
  }
  decide(id, request, decision) {
    const { t, live, a } = this.pending(id, request);
    const text = { allow: "你允许了一次", session: "你允许了这次会话里的同类操作", deny: "你拒绝了请求" }[decision];
    if (!a.decide || !text) throw new UserError("这项请求需要填写内容", "invalid_params");
    live.link.answer(a.rpc, a.decide(decision));
    pushFeed(live.run, { at: this.now(), kind: "reply", text, detail: this.what(a) });
    this.next(t, live);
    return this.view(t);
  }
  answer(id, request, answers) {
    const { t, live, a } = this.pending(id, request);
    if (!a.answer) throw new UserError("这项请求不需要填写内容", "invalid_params");
    live.link.answer(a.rpc, a.answer(Object.fromEntries(Object.entries(answers ?? {}).map(([k, v]) => [k, String(v).slice(0, 4e3)]))));
    pushFeed(live.run, { at: this.now(), kind: "reply", text: "你回答了问题" });
    this.next(t, live);
    return this.view(t);
  }
  /** 让正在进行的一轮停下并关闭它的进程 */
  async halt(t, live) {
    live.over = true;
    await live.link.call("turn/interrupt", { threadId: live.run.thread, turnId: live.turn }, 5e3).catch((e) => this.log("停止请求失败：" + textOf(e)));
    await new Promise((r) => setTimeout(r, 300 * this.pace));
    this.end(t, live);
  }
  stop(id) {
    return this.exclusive(id, async () => {
      const t = this.need(id);
      const live = this.lives.get(id);
      if (t.run?.outside) throw new UserError("这一轮在 Codex 的会话里进行，请打开会话停止");
      if (live) await this.halt(t, live);
      else if (t.status !== "running") throw new UserError("任务没有在执行", "conflict");
      this.pend(t, "stopped", "执行已中断，会话仍然保留。请检查已经写入的改动，再决定继续会话、重新执行或标记完成。", { kind: "stop", text: "你停止了执行" });
      void this.collect(t);
      return this.view(t);
    });
  }
  async reply(id, text, as = "你回复了 Codex") {
    const msg = String(text ?? "").trim().slice(0, 1e4);
    if (!msg) throw new UserError("请填写内容", "invalid_params");
    return this.exclusive(id, async () => {
      const t = this.need(id);
      const r = t.run;
      if (!r?.thread || t.status === "todo" || t.archivedAt) throw new UserError("任务当前不能回复", "conflict");
      if (r.request) throw new UserError("请先处理上面的请求", "conflict");
      const record = (what) => {
        ;
        (r.messages ??= []).push({ role: "user", text: cut(msg, 4e3) });
        pushFeed(r, { at: this.now(), kind: "reply", text: what, detail: cut(msg, 160) });
        return this.view(this.touch(t));
      };
      const live = this.lives.get(id);
      if (live) {
        const sent = await live.link.call("turn/steer", { threadId: r.thread, expectedTurnId: live.turn, input: this.input(msg) }).then(
          () => true,
          (e) => {
            if (live.over) return false;
            throw new UserError("发送失败：" + textOf(e));
          }
        );
        if (sent) {
          live.extra.push(msg);
          return record("你补充了要求");
        }
      }
      if (r.outside) return this.enqueue(t, msg, record, true);
      const fullMsg = [...r.unsent ?? [], msg].join("\n\n");
      if (await this.canTryWake()) {
        const cwd = await stat3(r.path).then(() => r.path, () => void 0);
        if (cwd) {
          let prep;
          try {
            prep = await this.d.connect(cwd);
            await prep.call("thread/resume", { threadId: r.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] });
            await this.saveThreadSettings(prep, r.thread, cwd, t, false);
          } catch (e) {
            if (!occupied(e)) this.log(`同步回复会话配置跳过（${r.thread}）：${textOf(e)}`);
          } finally {
            await prep?.close();
          }
        }
        const handoff = await this.handoffToClient(r.thread, this.input(fullMsg), r.turn);
        if (handoff.handedOff) {
          r.unsent = void 0;
          Object.assign(r, {
            outside: true,
            endedAt: void 0,
            ask: void 0,
            request: void 0,
            turn: handoff.turn?.id ?? r.turn,
            queued: handoff.turn ? void 0 : this.now(),
            now: "Codex 客户端正在处理"
          });
          Object.assign(t, { status: "running", reason: void 0, doneAt: void 0 });
          this.active.set(r.thread, this.now());
          const view = record(as);
          void this.peek(t).catch(() => {
          });
          return view;
        }
      }
      const before = r.now;
      let link;
      try {
        link = await this.d.connect(await stat3(r.path).then(() => r.path, () => void 0));
        await link.call("thread/resume", { threadId: r.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] });
        r.now = "正在处理你的回复";
        record(as);
        try {
          await this.begin(t, r, link, this.input(fullMsg));
          r.unsent = void 0;
        } catch (e) {
          r.messages.pop();
          r.feed.shift();
          throw e;
        }
        return this.view(this.touch(t));
      } catch (e) {
        await link?.close();
        r.now = before;
        this.touch(t);
        if (occupied(e)) return this.enqueue(t, msg, record, true);
        if (/no rollout found|not found|no such/i.test(textOf(e))) throw new UserError("原来的会话已经不在，请重新执行");
        throw new UserError("发送失败：" + explain({ message: textOf(e) }));
      }
    });
  }
  /** 会话正在 Codex 里打开：把回复放进它的队列，并按需静默唤醒客户端处理 */
  async enqueue(t, msg, record, tryWake = false) {
    const r = t.run;
    await this.read("thread/queue/add", { threadId: r.thread, clientUserMessageId: `codex-tasks-${this.now().toString(36)}`, input: this.input(msg) }).catch((e) => {
      throw new UserError("发送失败：" + textOf(e));
    });
    if (tryWake && r.thread && await this.canTryWake()) {
      void this.d.wake(r.thread).catch((e) => this.log(`唤醒客户端消费补充消息失败（${r.thread}）：${textOf(e)}`));
    }
    if (t.status !== "running") {
      Object.assign(r, { outside: true, queued: this.now(), endedAt: void 0, ask: void 0, now: "等 Codex 会话处理你的回复" });
      Object.assign(t, { status: "running", reason: void 0, doneAt: void 0 });
    }
    return record("你回复了 Codex");
  }
  /* ---------- 在 Codex 里继续的会话 ---------- */
  /** 后台重启后，核对中断时正在进行的任务 */
  async recover(t, resume) {
    const r = t.run;
    r.request = void 0;
    const turn = r.thread && await this.latest(r.thread).catch(() => void 0);
    if (t.run !== r || this.lives.has(t.id)) return;
    if (turn && turn.id === r.turn && turn.completedAt && turn.status !== "interrupted") return this.finish(t, turn);
    this.pend(t, "lost", "Codex 关闭时任务还没有做完。会话仍然保留，可以继续。", { kind: "fail", text: "执行中断" });
    void this.collect(t);
    if (resume && r.thread)
      await this.reply(t.id, "刚才的执行被打断了。请先检查已经完成的部分，再接着完成任务。", "自动接着执行").catch((e) => this.log("自动继续失败：" + textOf(e)));
  }
  async latest(thread) {
    return (await this.read("thread/turns/list", { threadId: thread, limit: 1, sortDirection: "desc", itemsView: "full" })).data[0];
  }
  /** 定时检查：用户可能直接在 Codex 的会话窗口里继续了任务 */
  async look() {
    if (this.looking || this.store.readOnly) return;
    const list2 = [...this.store.tasks.values()].filter((t) => t.run?.thread && !t.archivedAt && !this.lives.has(t.id) && !this.busy.has(t.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100);
    if (!list2.length) return;
    this.looking = true;
    try {
      const { data } = await this.read("thread/list", { includedThreadIds: list2.map((t) => t.run.thread), limit: 100 });
      const at = new Map(data.map((x) => [x.id, x.updatedAt]));
      for (const t of list2) {
        const id = t.run?.thread;
        const stamp = id && at.get(id);
        if (!id || !stamp) continue;
        const moved = this.seen.get(id) !== stamp;
        if (moved) {
          this.seen.set(id, stamp);
          this.active.set(id, this.now());
        }
        if (moved || t.run.outside) await this.peek(t).catch((e) => this.log("读取会话失败：" + textOf(e)));
      }
    } catch (e) {
      this.log("检查会话失败：" + textOf(e));
    } finally {
      this.looking = false;
    }
  }
  async peek(t) {
    const r = t.run;
    const turn = await this.latest(r.thread);
    if (t.run !== r || this.lives.has(t.id) || this.busy.has(t.id)) return;
    const going = !!turn && !turn.completedAt && (turn.status === "inProgress" || turn.status === "interrupted");
    if (!turn || turn.id === r.turn) {
      if (!r.outside) return;
      if (r.queued) {
        if (this.now() - r.queued < QUEUE_WAIT) return;
        r.outside = void 0;
        return this.pend(t, "paused", "回复已经放进会话的队列，但 Codex 还没有处理。请打开会话查看。", { kind: "ask", text: "回复还没有处理" });
      }
      if (!turn) return;
      if (!going) return this.finish(t, turn);
      if (this.now() - (this.active.get(r.thread) ?? this.now()) > OUTSIDE_WAIT) return this.finish(t, { ...turn, status: "interrupted" });
      return this.follow(t);
    }
    r.turn = turn.id;
    r.queued = void 0;
    if (!going) return this.finish(t, turn);
    if (t.status !== "running") pushFeed(r, { at: this.now(), kind: "reply", text: "你在 Codex 会话里继续了工作" });
    Object.assign(r, { outside: true, endedAt: void 0, ask: void 0, now: "Codex 会话正在处理" });
    Object.assign(t, { status: "running", reason: void 0, doneAt: void 0 });
    this.touch(t);
    await this.follow(t);
  }
  /** 读取会话全部轮次并同步客户端托管会话的新增工具动态与对话消息 */
  async readTurns(r) {
    const res = await this.read("thread/read", { threadId: r.thread, includeTurns: true });
    return Array.isArray(res?.thread?.turns) ? res.thread.turns : [];
  }
  /** 将客户端托管会话里新出现的工具步骤补充到任务动态和活动计数，按条目编号去重 */
  syncOutsideActivities(t, turns) {
    const r = t.run;
    let seen = this.syncedItems.get(t.id);
    if (!seen) {
      seen = /* @__PURE__ */ new Set();
      this.syncedItems.set(t.id, seen);
    }
    let changed = false;
    for (const turn of turns) {
      for (const item of turn?.items ?? []) {
        const itemId = typeof item?.id === "string" && item.id ? item.id : void 0;
        if (!itemId || seen.has(itemId)) continue;
        seen.add(itemId);
        if (item.type === "fileChange") this.note(r, item);
        const act = describe(item, r.path);
        if (act && (act.kind !== "web" || act.target)) {
          addActivity(r, act, this.now());
          changed = true;
        }
      }
    }
    return changed;
  }
  /** 同步会话里的新内容 */
  async follow(t) {
    const r = t.run;
    const turns = await this.readTurns(r);
    if (t.run !== r) return;
    const list2 = toMessages(turns, r.path);
    const activityChanged = this.syncOutsideActivities(t, turns);
    const msgChanged = JSON.stringify(list2) !== JSON.stringify(r.messages);
    if (!msgChanged && !activityChanged) return;
    if (msgChanged) {
      r.messages = list2;
      const last = list2.at(-1);
      if (last && last.role !== "user") r.now = last.role === "agent" ? headline(last.text) : last.text;
    }
    this.queueFiles(t);
    this.touch(t, true);
  }
  /** 结束客户端托管轮次，补齐最终动态与消息后进入结算状态 */
  async finish(t, turn) {
    const r = t.run;
    const turns = await this.readTurns(r).catch(() => void 0);
    const list2 = turns ? toMessages(turns, r.path) : r.messages ?? [];
    if (t.run !== r || this.lives.has(t.id)) return;
    if (turns) this.syncOutsideActivities(t, turns);
    r.messages = turn.status === "failed" && list2.at(-1)?.role === "error" ? list2.slice(0, -1) : list2;
    this.settle(t, turn, lastWords(turn.items));
  }
  /** 通过系统默认方式直接打开指定 Codex 会话链接，仅允许合法的 codex://threads/ 地址 */
  async openThreadUrl(url) {
    if (!/^codex:\/\/threads\/[\w-]+$/i.test(String(url ?? "").trim())) throw new UserError("会话链接无效", "invalid_params");
    await this.d.launch?.(url.trim());
  }
  /** 返回会话链接，direct 为真时由系统打开 */
  async open(id, direct = false) {
    const t = this.need(id);
    const r = t.run;
    if (!r?.thread) throw new UserError("任务还没有会话");
    const url = `codex://threads/${r.thread}`;
    this.log(`打开任务 ${code(t)} 会话（direct=${direct}，url=${url}）`);
    if (direct) await this.d.launch?.(url);
    return { url };
  }
  async locate(id, file) {
    const r = this.need(id).run;
    if (!r) throw new UserError("任务还没有执行过");
    const root = await this.git.top(r.path) ?? r.path;
    const full = path4.resolve(root, String(file));
    if (!within(full, root)) throw new UserError("文件不在项目里", "invalid_params");
    if (!await stat3(full).catch(() => null)) throw new UserError("文件已经不存在");
    return full;
  }
  /* ---------- 文件变更 ---------- */
  queueFiles(t) {
    if (this.filing.has(t.id)) return;
    this.filing.set(
      t.id,
      setTimeout(() => {
        this.filing.delete(t.id);
        void this.collect(t);
      }, FILES_FOR * this.pace)
    );
  }
  async collect(t) {
    const r = t.run;
    if (!r?.base) return;
    const list2 = await this.git.changes(r.path, r.base);
    if (!list2 || t.run !== r) return;
    const files = this.git.sinceBaseline(list2, r.baseline);
    if (JSON.stringify(files) === JSON.stringify(r.files)) return;
    r.files = files;
    this.touch(t, true);
  }
  tidy(id) {
    return this.exclusive(id, async () => {
      const t = this.need(id);
      const r = t.run;
      if (!r?.worktree) throw new UserError("这个任务没有独立的工作树", "conflict");
      if (t.status === "running" || r.request) throw new UserError("任务正在执行，请先停止", "conflict");
      if (!within(r.worktree, this.treeRoot)) throw new UserError("这个目录不是任务看板创建的，不能删除");
      if (await stat3(r.worktree).catch(() => null))
        await this.git.removeTree(r.worktree).catch((e) => {
          const m = textOf(e);
          throw new UserError(/modified or untracked/i.test(m) ? "工作树里还有没提交的改动，请先提交或处理后再删除" : "删除失败：" + m);
        });
      r.worktree = void 0;
      pushFeed(r, { at: this.now(), kind: "other", text: "删除了工作树", detail: `分支 ${r.branch} 仍然保留` });
      return this.view(this.touch(t));
    });
  }
  /* ---------- 完成、归档与撤销 ---------- */
  undoable(id, change) {
    this.writable();
    const t = this.need(id);
    const before = structuredClone(t);
    change(t);
    this.touch(t);
    for (const [k, u] of this.undos) if (this.now() - u.at > UNDO_FOR) this.undos.delete(k);
    const token2 = `${id}:${this.now()}:${this.undos.size}`;
    this.undos.set(token2, { at: this.now(), before });
    return { task: this.view(t), undo: token2 };
  }
  /** 撤销最近一次可撤销的任务状态变更，若撤销的是归档则按会话实际同步状态抵消待办或取消归档 */
  undo(token2) {
    const u = this.undos.get(token2);
    this.undos.delete(token2);
    if (!u || this.now() - u.at > UNDO_FOR || this.lives.has(u.before.id)) throw new UserError("已经超过可撤销的时间");
    const cur = this.store.tasks.get(u.before.id);
    const pendingArchive = cur?.run?.archiving;
    const unarchiving = !!cur?.archivedAt && !u.before.archivedAt;
    this.store.tasks.set(u.before.id, u.before);
    const view = this.view(this.touch(u.before));
    if (unarchiving) {
      if (pendingArchive?.to === true && this.archiveRetryAt.get(u.before.id) !== Infinity) {
        this.archiveRetryAt.delete(u.before.id);
        this.log(`撤销任务归档：${code(u.before)}（原会话归档尚未执行，已直接取消待办）`);
      } else {
        this.log(`撤销任务归档：${code(u.before)}`);
        void this.syncThreadArchive(u.before, false);
      }
    }
    return { task: view };
  }
  idle(id) {
    const t = this.need(id);
    if (t.status === "running" || this.lives.has(id)) throw new UserError("任务正在执行，请先停止或等待结束", "conflict");
  }
  accept(id) {
    this.idle(id);
    return this.undoable(id, (t) => {
      const now = this.now();
      t.run ??= { branch: t.branch, path: t.path, startedAt: now, now: "", calls: [], feed: [], files: [] };
      t.run.endedAt ??= now;
      pushFeed(t.run, { at: now, kind: "done", text: t.run.thread ? "验收通过" : "手动标记完成" });
      Object.assign(t, { status: "done", reason: void 0, doneAt: now });
    });
  }
  reopen(id) {
    this.idle(id);
    return this.undoable(id, (t) => Object.assign(t, { status: "todo", reason: void 0, doneAt: void 0, run: void 0 }));
  }
  /** 归档已完成任务，并在开启同步归档会话时通过 Codex app-server 同步归档对应会话 */
  archive(id) {
    if (this.need(id).status !== "done") throw new UserError("只有已完成的任务可以归档", "conflict");
    const res = this.undoable(id, (t2) => this.slim(t2));
    const t = this.store.tasks.get(id);
    if (t) {
      this.log(`手动归档任务：${code(t)}`);
      void this.syncThreadArchive(t, true);
    }
    return res;
  }
  /** 归档时精简记录，控制存储占用 */
  slim(t) {
    t.archivedAt = this.now();
    const r = t.run;
    if (!r) return;
    r.messages = r.messages?.slice(-6).map((m) => ({ ...m, text: cut(m.text, 800) }));
    r.baseline = void 0;
    r.feed = r.feed.slice(0, 12).map(({ names: _, ...f }) => f);
    r.files = r.files.slice(0, 50);
  }
  /** 恢复已归档任务到看板，并在开启同步归档会话时同步取消归档对应会话 */
  restore(id) {
    this.writable();
    const t = this.need(id);
    const days = this.store.settings.autoArchiveDays;
    t.archivedAt = void 0;
    if (days && t.doneAt && this.now() - t.doneAt > days * DAY) t.doneAt = this.now();
    this.log(`恢复归档任务：${code(t)}`);
    const view = this.view(this.touch(t));
    void this.syncThreadArchive(t, false);
    return { task: view };
  }
  /** 按同步归档会话开关记下要归档或取消归档的会话并立即尝试一次，反向待办未执行时直接抵消 */
  async syncThreadArchive(t, archived) {
    if (!this.store.settings.archiveChatWithTask || !t.run?.thread) {
      if (t.run?.archiving) {
        t.run.archiving = void 0;
        this.archiveRetryAt.delete(t.id);
        this.store.put(t);
        this.d.post("task", this.view(t));
      }
      return;
    }
    if (t.run.archiving && t.run.archiving.to !== archived && this.archiveRetryAt.get(t.id) !== Infinity) {
      t.run.archiving = void 0;
      this.archiveRetryAt.delete(t.id);
      this.store.put(t);
      this.d.post("task", this.view(t));
      this.log(`已抵消任务 ${code(t)} 尚未执行的 Codex 会话${archived ? "取消归档" : "归档"}待办`);
      return;
    }
    t.run.archiving = { to: archived, since: this.now() };
    this.store.put(t);
    this.d.post("task", this.view(t));
    await this.queueThreadArchive(t.id, true);
  }
  /** 等待当前首次会话归档同步尝试完成或到达短超时，返回任务最新摘要视图 */
  async waitArchiveSync(id, timeoutMs = ARCHIVE_SYNC_WAIT) {
    await Promise.race([
      this.archiveJobs.catch(() => {
      }),
      new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.max(10, timeoutMs * this.pace));
        timer.unref?.();
      })
    ]);
    return this.view(this.need(id));
  }
  /** 将任务的会话归档待办排入队列，first 表示首次尝试，失败时记录原因 */
  queueThreadArchive(id, first = false) {
    this.archiveRetryAt.set(id, Infinity);
    this.archiveJobs = this.archiveJobs.then(() => this.applyThreadArchive(id, first)).catch((e) => this.log("同步 Codex 会话归档异常：" + textOf(e)));
    return this.archiveJobs;
  }
  /** 执行任务当前的会话归档待办，失败时保留待办等待重试，完成或放弃后清除并推送最新状态 */
  async applyThreadArchive(id, first) {
    const t = this.store.tasks.get(id);
    const threadId = t?.run?.thread;
    const want = t?.run?.archiving;
    if (!t || !threadId || !want) return void this.archiveRetryAt.delete(id);
    const what = `任务 ${code(t)} 的 Codex 会话 ${threadId}`;
    const verb = want.to ? "归档" : "取消归档";
    let note;
    if (!this.store.settings.archiveChatWithTask) note = `「同步归档会话」已关闭，不再${verb}${what}`;
    else if (want.to && [...this.store.tasks.values()].some((o) => o.id !== id && !o.archivedAt && o.run?.thread === threadId))
      note = `${what}仍被其他未归档任务使用，暂不归档`;
    else
      try {
        await this.read(want.to ? "thread/archive" : "thread/unarchive", { threadId });
        note = `已同步${verb}${what}`;
      } catch (e) {
        if (/no (?:archived )?rollout found|not[_\s-]*found|no such thread|does not exist/i.test(textOf(e))) note = `${what}无需${verb}，已经处理过或会话不存在`;
        else {
          const waited = this.now() - want.since;
          if (waited < ARCHIVE_GIVE_UP) {
            if (first) this.log(`${what}暂时无法${verb}，${occupied(e) ? "会话正在别处打开，" : ""}稍后自动重试：${textOf(e)}`);
            this.archiveRetryAt.set(id, this.now() + (waited < 36e5 ? ARCHIVE_RETRY : ARCHIVE_RETRY_SLOW));
            return;
          }
          note = `放弃${verb}${what}，已重试超过 7 天：${textOf(e)}`;
        }
      }
    this.log(note);
    const cur = this.store.tasks.get(id);
    if (cur?.run?.archiving !== want) return;
    cur.run.archiving = void 0;
    this.archiveRetryAt.delete(id);
    this.store.put(cur);
    this.d.post("task", this.view(cur));
  }
  /** 重试到期的会话归档待办，force 为真时忽略冷却时间立即抢占重试 */
  retryThreadArchives(force = false) {
    if (this.store.readOnly) return;
    const now = this.now();
    for (const t of this.store.tasks.values()) {
      if (!t.run?.archiving) continue;
      const retryAt = this.archiveRetryAt.get(t.id) ?? 0;
      if (retryAt === Infinity) continue;
      if (force || retryAt <= now) void this.queueThreadArchive(t.id);
    }
  }
  /** 调用 Codex app-server 删除指定会话，若会话已不存在则幂等视为已清理 */
  async deleteThread(threadId) {
    try {
      await this.read("thread/delete", { threadId }, 15e3);
    } catch (e) {
      const msg = textOf(e);
      if (/not[_\s-]*found|no such thread|does not exist/i.test(msg)) {
        this.log(`Codex 会话已不存在，幂等视为已清理：${threadId}`);
        return;
      }
      throw new Error(`删除 Codex 会话 ${threadId} 失败：${msg}`);
    }
  }
  /** 清除指定任务关联的定时推送、文件收集和撤销快照，避免残留异步引用 */
  clearTaskRefs(id) {
    const p = this.posting.get(id);
    if (p) {
      clearTimeout(p);
      this.posting.delete(id);
    }
    const f = this.filing.get(id);
    if (f) {
      clearTimeout(f);
      this.filing.delete(id);
    }
    for (const [k, u] of this.undos) if (u.before.id === id) this.undos.delete(k);
    this.archiveRetryAt.delete(id);
    this.syncedItems.delete(id);
  }
  /** 将被 Codex 桌面端占用的待删会话登记到持久化队列，等待写锁释放后后台自动补删 */
  enqueuePendingThreadDelete(threadId, taskCode) {
    const existing = this.store.pendingDeleteThreads.find((x) => x.threadId === threadId);
    if (existing) {
      if (taskCode && !existing.taskCode) existing.taskCode = taskCode;
      return;
    }
    this.store.pendingDeleteThreads.push({ threadId, taskCode, queuedAt: this.now(), attempts: 0 });
    this.store.saveMeta();
  }
  /** 从待补删会话队列中移除指定会话并持久化元数据 */
  dropPendingThreadDelete(threadId) {
    const before = this.store.pendingDeleteThreads.length;
    if (!before) return;
    this.store.pendingDeleteThreads = this.store.pendingDeleteThreads.filter((x) => x.threadId !== threadId);
    if (this.store.pendingDeleteThreads.length !== before) this.store.saveMeta();
  }
  /** 后台重试因写锁被占用而延迟删除的 Codex 会话，释放后自动完成清理 */
  async flushPendingThreadDeletes() {
    if (this.flushingDeletes || this.store.readOnly || !this.store.pendingDeleteThreads.length) return 0;
    this.flushingDeletes = true;
    let cleaned = 0;
    try {
      const activeThreads = /* @__PURE__ */ new Set();
      for (const t of this.store.tasks.values()) {
        if (t.run?.thread) activeThreads.add(t.run.thread);
      }
      const next = [];
      let changed = false;
      const now = this.now();
      for (const item of [...this.store.pendingDeleteThreads]) {
        if (activeThreads.has(item.threadId)) {
          this.log(`取消延迟补删 Codex 会话 ${item.threadId}（已有任务重新引用该会话）`);
          changed = true;
          continue;
        }
        if (now - item.queuedAt > PENDING_DELETE_TTL) {
          this.log(`放弃延迟补删 Codex 会话 ${item.threadId}（原任务 ${item.taskCode || "未知"}，等待释放已超过 7 天）`);
          changed = true;
          continue;
        }
        try {
          await this.deleteThread(item.threadId);
          cleaned++;
          changed = true;
          this.log(`后台自动补删 Codex 会话成功：${item.threadId}（原任务 ${item.taskCode || "未知"}）`);
        } catch (e) {
          if (occupied(e)) {
            next.push(item);
            continue;
          }
          const attempts = item.attempts + 1;
          changed = true;
          if (attempts >= PENDING_DELETE_MAX_ERRORS) {
            this.log(`放弃延迟补删 Codex 会话 ${item.threadId}（连续失败 ${attempts} 次）：${textOf(e)}`);
          } else {
            this.log(`后台补删 Codex 会话失败（第 ${attempts} 次，稍后重试）：${item.threadId} - ${textOf(e)}`);
            next.push({ ...item, attempts });
          }
        }
      }
      if (changed) {
        this.store.pendingDeleteThreads = next;
        this.store.saveMeta();
      }
    } finally {
      this.flushingDeletes = false;
    }
    return cleaned;
  }
  /** 执行任务删除及关联独占会话清理的核心逻辑，绝不删除项目代码、工作目录或工作树 */
  async removeTasks(ids, initialSkipped, single) {
    const deletedIds = [];
    const skipped = [...initialSkipped];
    const removed = [];
    const imgs = [];
    for (const id of ids) {
      await this.exclusive(id, async () => {
        const t = this.store.tasks.get(id);
        if (!t) {
          if (single) throw new UserError("任务已经不存在", "invalid_params");
          return;
        }
        const live = this.lives.get(id);
        if (live) {
          this.log(`删除进行中任务前中止执行：${code(t)}`);
          await this.halt(t, live);
        }
        this.clearTaskRefs(id);
        this.store.remove(id);
        removed.push(t);
        deletedIds.push(id);
        imgs.push(...this.imagesOf(t));
        this.d.post("removed", { id });
        this.log(`已删除任务：${code(t)}（${t.title}）`);
      });
    }
    if (!removed.length && skipped.length) throw new UserError("进行中的任务无法删除，请先停止", "conflict");
    if (imgs.length) void this.cleanImages(imgs);
    const remainingThreads = /* @__PURE__ */ new Set();
    for (const rest of this.store.tasks.values()) {
      if (rest.run?.thread) remainingThreads.add(rest.run.thread);
    }
    const retainedThreads = /* @__PURE__ */ new Set();
    const exclusiveThreads = /* @__PURE__ */ new Map();
    for (const t of removed) {
      const threadId = t.run?.thread;
      if (!threadId) continue;
      if (remainingThreads.has(threadId)) {
        if (!retainedThreads.has(threadId)) {
          retainedThreads.add(threadId);
          this.log(`保留共享会话 ${threadId}（仍有其他任务关联），已解除任务 ${code(t)} 关联`);
        }
      } else if (!exclusiveThreads.has(threadId)) {
        exclusiveThreads.set(threadId, code(t));
        this.log(`标记独占会话待清理：${threadId}（关联任务 ${code(t)}）`);
      }
    }
    let deletedSessions = 0;
    let queuedSessions = 0;
    const sessionFailures = [];
    for (const [sessionId, taskCode] of exclusiveThreads) {
      try {
        await this.deleteThread(sessionId);
        this.dropPendingThreadDelete(sessionId);
        deletedSessions++;
        this.log(`已清理任务 ${taskCode} 关联会话：${sessionId}`);
      } catch (e) {
        const message = textOf(e);
        if (occupied(e)) {
          this.enqueuePendingThreadDelete(sessionId, taskCode);
          queuedSessions++;
          this.log(`任务 ${taskCode} 关联会话正被 Codex 打开，已加入后台自动补删队列（${sessionId}）：${message}`);
        } else {
          this.log(`清理任务 ${taskCode} 关联会话失败（${sessionId}）：${message}`);
          sessionFailures.push({ sessionId, taskCode, message });
        }
      }
    }
    const result = {
      deletedIds,
      skipped,
      deletedSessions,
      retainedSessions: retainedThreads.size,
      ...queuedSessions > 0 ? { queuedSessions } : {},
      sessionFailures
    };
    this.log(
      `任务删除汇总：已删任务 ${result.deletedIds.length} 个，跳过 ${result.skipped.length} 个，已删会话 ${result.deletedSessions} 个，延迟补删会话 ${queuedSessions} 个，保留共享会话 ${result.retainedSessions} 个，会话清理失败 ${result.sessionFailures.length} 个`
    );
    return result;
  }
  /** 删除单个任务并同步清理其独占关联会话，支持任意状态 */
  async delete(id) {
    this.writable();
    const t = this.need(id);
    this.log(`开始删除单个任务：${code(t)}`);
    return this.removeTasks([id], [], true);
  }
  /** 批量删除任务并同步清理独占关联会话，支持所有任务状态 */
  async deleteMany(ids) {
    this.writable();
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string" && x.length > 0))];
    if (!unique.length) return { deletedIds: [], skipped: [], deletedSessions: 0, retainedSessions: 0, sessionFailures: [] };
    const targetIds = [];
    for (const id of unique) {
      if (!this.store.tasks.has(id)) continue;
      targetIds.push(id);
    }
    if (!targetIds.length) return { deletedIds: [], skipped: [], deletedSessions: 0, retainedSessions: 0, sessionFailures: [] };
    this.log(`开始批量删除任务：待删 ${targetIds.length} 个`);
    return this.removeTasks(targetIds, [], false);
  }
  imagesOf(t) {
    return [...t.images ?? [], ...(t.accept ?? []).flatMap((a) => a?.images ?? [])];
  }
  /** 清理没有任务使用的图片。复制出来的任务、可撤销的旧内容和未提交的表单也算在用 */
  async cleanImages(only) {
    if (this.store.readOnly || only?.length === 0) return;
    const used = new Set([...this.store.tasks.values(), ...[...this.undos.values()].map((u) => u.before)].flatMap((t) => this.imagesOf(t)));
    const draft = this.ui?.modal?.init;
    if (draft) for (const id of this.imagesOf({ images: draft.images, accept: [...draft.accept ?? [], ...draft.line ? [draft.line] : []] })) used.add(id);
    await this.images.clean(used, only).catch((e) => this.log("清理图片失败：" + textOf(e)));
  }
  /** 保存看板设置，支持兼容单传自动归档天数或按字段增量更新归档与新建任务默认配置 */
  saveSettings(input) {
    this.writable();
    const patch = typeof input === "number" ? { autoArchiveDays: input } : input ?? {};
    const days = patch.autoArchiveDays ?? this.store.settings.autoArchiveDays;
    if (![0, 3, 7, 30].includes(days)) throw new UserError("不支持的天数", "invalid_params");
    const archiveChatWithTask = typeof patch.archiveChatWithTask === "boolean" ? patch.archiveChatWithTask : this.store.settings.archiveChatWithTask;
    const hasTaskDefaults = Object.hasOwn(patch, "taskDefaults");
    const taskDefaults = hasTaskDefaults ? patch.taskDefaults === null ? void 0 : normalizeTaskDefaults(patch.taskDefaults) : this.store.settings.taskDefaults;
    this.store.settings = {
      autoArchiveDays: days,
      archiveChatWithTask,
      ...taskDefaults ? { taskDefaults } : {}
    };
    this.store.saveMeta();
    this.log(
      `更新看板设置：autoArchiveDays=${days}，archiveChatWithTask=${archiveChatWithTask}，taskDefaults=${JSON.stringify(taskDefaults ?? null)}`
    );
    this.sweep();
    this.postMeta();
    return this.store.settings;
  }
  /** 自动归档已到期的已完成任务，并按配置同步归档会话 */
  sweep() {
    const days = this.store.settings.autoArchiveDays;
    if (!days || this.store.readOnly) return;
    for (const t of this.store.tasks.values()) {
      if (t.status !== "done" || t.archivedAt || !t.doneAt || this.now() - t.doneAt <= days * DAY) continue;
      this.slim(t);
      this.touch(t);
      this.log(`到期自动归档任务：${code(t)}`);
      void this.syncThreadArchive(t, true);
    }
  }
};

// src/service/api.ts
var Feed = class {
  list = [];
  // 用时间作起点，后台重启后旧序号一定对不上，界面会重新读取
  seq = Date.now() * 1e3;
  push(...change) {
    this.list.push({ seq: ++this.seq, change });
    if (this.list.length > 400) this.list.splice(0, 200);
  }
  get last() {
    return this.seq;
  }
  since(n) {
    const from = Number(n);
    const first = this.list[0]?.seq ?? this.seq + 1;
    if (!(from <= this.seq) || from < first - 1) return { seq: this.seq, list: [], reset: true };
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const { seq, change } of [...this.list].reverse()) {
      if (seq <= from) break;
      const key = change[0] === "task" || change[0] === "removed" ? change[1].id : change[0] === "meta" ? "meta" : change[0] === "update" ? "update" : String(seq);
      if (!seen.has(key)) out.unshift(change);
      seen.add(key);
    }
    return { seq: this.seq, list: out };
  }
};
function makeApi(s2, feed2, saveUi = () => {
}, updater2) {
  const table = {
    snapshot: async () => {
      const seq = feed2.last;
      return { ...await s2.snapshot(), seq };
    },
    events: (p) => feed2.since(p.since),
    refresh: async () => {
      await s2.refresh(true);
      return s2.meta();
    },
    detail: (p) => s2.detail(p.id),
    "ui.save": (p) => {
      s2.ui = p;
      saveUi(p);
      return null;
    },
    "settings.save": (p) => s2.saveSettings({
      ...typeof p.autoArchiveDays === "number" ? { autoArchiveDays: p.autoArchiveDays } : {},
      ...typeof p.archiveChatWithTask === "boolean" ? { archiveChatWithTask: p.archiveChatWithTask } : {},
      ...Object.hasOwn(p, "taskDefaults") ? { taskDefaults: p.taskDefaults } : {}
    }),
    // 优先复用已缓存的工作区与模型列表，仅在未命中时全量刷新，并采用低推理强度加速建单
    "prompt.start": async (p) => {
      const hit = s2.workspaces.some((item) => item.id === p.workspaceId && item.projectId === p.projectId);
      if (!hit || !s2.codex.models.length) await s2.refresh();
      const defaults = s2.store.settings.taskDefaults;
      return s2.startPrompt(p, { ...promptModelFor(s2, defaults), access: accessFor(defaults) }, !!p.inApp);
    },
    "prompt.open": async (p) => {
      await s2.openThreadUrl(String(p.url ?? ""));
      return null;
    },
    "task.save": (p) => s2.save(p),
    "task.patch": (p) => s2.patch(p.id, p),
    "task.run": (p) => s2.run(p.id, p.mode === "new" ? "new" : "here"),
    "task.stop": (p) => s2.stop(p.id),
    "task.reply": (p) => s2.reply(p.id, p.text),
    "task.decide": (p) => s2.decide(p.id, p.request, p.decision),
    "task.answer": (p) => s2.answer(p.id, p.request, p.answers),
    "task.open": (p) => s2.open(p.id, !!p.direct),
    "task.tidy": (p) => s2.tidy(p.id),
    "task.accept": (p) => s2.accept(p.id),
    "task.reopen": (p) => s2.reopen(p.id),
    "task.archive": async (p) => {
      const res = s2.archive(p.id);
      return { ...res, task: await s2.waitArchiveSync(p.id) };
    },
    "task.restore": async (p) => {
      s2.restore(p.id);
      return { task: await s2.waitArchiveSync(p.id) };
    },
    "task.delete": (p) => s2.delete(p.id),
    "task.deleteMany": (p) => s2.deleteMany(p.ids),
    "task.undo": async (p) => {
      const res = s2.undo(p.token);
      return { task: await s2.waitArchiveSync(res.task.id) };
    },
    "image.put": (p) => s2.images.put(p),
    "image.thumb": (p) => s2.images.thumb(p.id),
    "image.read": (p) => s2.images.read(p.id, Number(p.i) || 0),
    "file.locate": (p) => s2.locate(p.id, p.path),
    "update.status": () => updater2?.status() ?? { phase: "idle", currentVersion: true ? "1.6.5" : "1.1.0", available: false },
    "update.check": (p) => updater2?.check({ force: !!p.force, silent: !!p.silent }) ?? { phase: "idle", currentVersion: true ? "1.6.5" : "1.1.0", available: false },
    "update.install": (p) => updater2?.install({ forceStandalone: !!p.forceStandalone }) ?? { phase: "idle", currentVersion: true ? "1.6.5" : "1.1.0", available: false },
    "update.dismiss": (p) => updater2?.dismiss(typeof p.version === "string" ? p.version : void 0) ?? { phase: "idle", currentVersion: true ? "1.6.5" : "1.1.0", available: false },
    "tool.create": (p) => create(s2, p),
    "tool.list": (p) => list(s2, p)
  };
  return async (method, params) => {
    const fn = Object.hasOwn(table, method) ? table[method] : void 0;
    if (!fn) throw new UserError(`不支持的操作 ${method}`, "invalid_params");
    return fn(params ?? {});
  };
}
var STATUS = { todo: "未开始", running: "进行中", pending: "待处理", done: "已完成" };
var line = (t) => ({ code: code(t), title: t.title, project: t.projectName, status: STATUS[t.status], priority: t.priority, due: t.due, waiting_for: t.status === "pending" ? t.run?.ask?.slice(0, 300) : void 0 });
var PRIORITIES2 = /* @__PURE__ */ new Set(["urgent", "high", "normal", "low"]);
var ACCESS_SET2 = /* @__PURE__ */ new Set(["ask", "auto", "full"]);
function modelFor(s2, defaults, requested) {
  const { models, model: codexDefault } = s2.codex;
  const findModel = (val) => {
    const q = val?.trim();
    if (!q) return void 0;
    return models.find((m) => m.id === q || m.name.toLowerCase() === q.toLowerCase());
  };
  const has = (id) => models.some((m) => m.id === id);
  const reqModel = findModel(requested.model);
  const defModel = defaults?.model && has(defaults.model) ? defaults.model : void 0;
  let model;
  if (reqModel) model = reqModel.id;
  else if (defModel) model = defModel;
  else if (!models.length || !codexDefault || has(codexDefault)) model = void 0;
  else model = models[0].id;
  const targetObj = findModel(model ?? codexDefault);
  const validEffort = (val) => {
    const q = val?.trim();
    if (!q) return void 0;
    if (!targetObj?.efforts.length || targetObj.efforts.includes(q)) return q;
    return void 0;
  };
  const effort = validEffort(requested.effort) ?? (reqModel && reqModel.id !== defModel ? void 0 : validEffort(defaults?.effort));
  return { model, effort };
}
function promptModelFor(s2, defaults) {
  const base = modelFor(s2, defaults, {});
  const targetId = base.model ?? s2.codex.model;
  const targetObj = targetId ? s2.codex.models.find((m) => m.id === targetId || m.name.toLowerCase() === targetId.toLowerCase()) : void 0;
  const efforts = targetObj?.efforts ?? [];
  const effort = !efforts.length ? "low" : efforts.includes("low") ? "low" : efforts.includes("minimal") ? "minimal" : base.effort;
  return { model: base.model, effort };
}
function accessFor(defaults, requested) {
  const pick = (val) => val && ACCESS_SET2.has(val) ? val : void 0;
  return pick(requested?.trim()) ?? pick(defaults?.access) ?? "full";
}
function resolveWorkspace(s2, want, wantInput) {
  const flat = (x) => x.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  const byPath = s2.workspaces.filter((w2) => want && (flat(want) + "/").startsWith(flat(w2.path) + "/")).sort((a, b) => b.path.length - a.path.length)[0];
  const named = want && !byPath ? findProjects(s2.projects, want) : [];
  const exact = named.filter((x) => x.name.toLowerCase() === want.toLowerCase());
  const pick = exact.length === 1 ? exact[0] : named.length === 1 ? named[0] : void 0;
  let lastWorkspaceId;
  let maxNo = -1;
  for (const t of s2.store.tasks.values()) {
    if (t.no > maxNo) {
      maxNo = t.no;
      lastWorkspaceId = t.workspaceId;
    }
  }
  const w = byPath ?? (pick && s2.workspaces.find((x) => x.projectId === pick.id)) ?? (wantInput ? void 0 : s2.workspaces.find((x) => x.id === lastWorkspaceId) ?? s2.workspaces[0]);
  return { w, named };
}
async function create(s2, p) {
  const rawThreadId = typeof p.threadId === "string" && p.threadId.trim() ? p.threadId.trim() : "";
  const rawWant = String(p.project ?? "").trim();
  const wantInput = rawWant === "当前会话项目" || rawWant.toLowerCase() === "current" ? "" : rawWant;
  const inspected = rawThreadId ? await s2.inspectThread(rawThreadId) : void 0;
  const want = wantInput || (typeof inspected?.thread?.cwd === "string" ? inspected.thread.cwd : "");
  let matched = resolveWorkspace(s2, want, wantInput);
  if (!matched.w || !s2.codex.models.length) {
    await s2.refresh();
    matched = resolveWorkspace(s2, want, wantInput);
  }
  const { w, named } = matched;
  const defaults = s2.store.settings.taskDefaults;
  if (!w) throw new UserError(`请指定项目。可选：${(named.length ? named : s2.projects).slice(0, 30).map((x) => x.name).join("、") || "还没有项目，请先在 Codex 里添加"}`, "invalid_params");
  const rawPriority = typeof p.priority === "string" ? p.priority : void 0;
  const priority = rawPriority && PRIORITIES2.has(rawPriority) ? rawPriority : defaults?.priority ?? "normal";
  const chosenModel = modelFor(s2, defaults, {
    model: typeof p.model === "string" ? p.model : void 0,
    effort: typeof p.effort === "string" ? p.effort : void 0
  });
  const access3 = accessFor(defaults, typeof p.access === "string" ? p.access : void 0);
  const r = await s2.save({
    title: p.title,
    desc: p.description ?? "",
    accept: (Array.isArray(p.acceptance) ? p.acceptance : []).map((text) => ({ text: String(text), done: false })),
    projectId: w.projectId,
    workspaceId: w.id,
    ...chosenModel,
    access: access3,
    priority,
    worktree: !!p.worktree,
    start: p.start,
    due: p.due,
    run: rawThreadId ? false : !!p.run,
    ...rawThreadId ? { threadId: inspected?.threadId ?? rawThreadId } : {}
  });
  const created = s2.store.tasks.get(r.task.id);
  console.info(
    `codex-tasks tool.create 已建单：${code(created)} ${created.title}（${created.projectName}，model=${created.model ?? "default"}，effort=${created.effort ?? "default"}，access=${created.access}，priority=${created.priority}，run=${!rawThreadId && !!p.run}${rawThreadId ? `，threadId=${created.run?.thread ?? rawThreadId}` : ""}）`
  );
  return { ...line(created), ...rawThreadId ? { threadId: created.run?.thread ?? rawThreadId } : {}, error: r.error };
}
function list(s2, p) {
  const all = [...s2.store.tasks.values()].filter((t) => !t.archivedAt && (!p.status || t.status === p.status)).sort((a, b) => b.updatedAt - a.updatedAt);
  return { total: all.length, tasks: all.slice(0, 50).map(line) };
}

// src/service/codex.ts
import { spawn } from "node:child_process";
import { access, readdir as readdir3, stat as stat4 } from "node:fs/promises";
import os2 from "node:os";
import path5 from "node:path";
var CodexError = class extends Error {
  info;
  constructor(message, info) {
    super(message);
    this.info = info;
  }
};
var exists = (f) => access(f).then(() => true, () => false);
async function newest(root, name) {
  const list2 = await Promise.all(
    (await readdir3(root).catch(() => [])).map(async (d) => {
      const file = path5.join(root, d, name);
      return { file, at: (await stat4(file).catch(() => null))?.mtimeMs ?? 0 };
    })
  );
  return list2.filter((x) => x.at).sort((a, b) => b.at - a.at)[0]?.file;
}
async function locate(env = process.env) {
  const given = env.CODEX_TASKS_CODEX;
  if (given) return /\.m?js$/.test(given) ? [process.execPath, given] : [given];
  const win = process.platform === "win32";
  if (win && env.LOCALAPPDATA) {
    const file = await newest(path5.join(env.LOCALAPPDATA, "OpenAI", "Codex", "bin"), "codex.exe");
    if (file) return [file];
  }
  if (process.platform === "darwin")
    for (const dir2 of ["/Applications", path5.join(os2.homedir(), "Applications")]) {
      const file = path5.join(dir2, "Codex.app", "Contents", "Resources", "codex");
      if (await exists(file)) return [file];
    }
  const dirs = [...(env.PATH ?? env.Path ?? "").split(path5.delimiter), ...win ? [] : ["/opt/homebrew/bin", "/usr/local/bin", path5.join(os2.homedir(), ".local", "bin")]].filter(Boolean);
  for (const dir2 of dirs) {
    if (await exists(path5.join(dir2, win ? "codex.exe" : "codex"))) return [path5.join(dir2, win ? "codex.exe" : "codex")];
    const js = path5.join(dir2, "node_modules", "@openai", "codex", "bin", "codex.js");
    if (win && await exists(js)) return [process.execPath, js];
  }
  return void 0;
}
function buildAppServerArgs(options) {
  return options?.allowPlugin ? ["app-server"] : ["app-server", "-c", "plugins.codex-tasks@codex-tasks.enabled=false"];
}
var TIMEOUT = 6e4;
var connect = async (cwd, options) => {
  const cmd = await locate();
  if (!cmd) throw new CodexError("没有找到 Codex，请先安装 Codex 桌面端或命令行");
  const p = spawn(cmd[0], [...cmd.slice(1), ...buildAppServerArgs(options)], { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const waits = /* @__PURE__ */ new Map();
  const heard = [];
  const gone = [];
  let id = 0;
  let closing = false;
  let ended = false;
  let tail = "";
  const end = (why) => {
    if (ended) return;
    ended = true;
    for (const w of waits.values()) {
      clearTimeout(w.timer);
      w.no(new CodexError(why));
    }
    waits.clear();
    if (!closing) for (const fn of gone) fn(why);
  };
  p.on("error", (e) => end("Codex 启动失败：" + e.message));
  p.on("exit", (code2) => end(`Codex 意外退出${code2 ? `（代码 ${code2}）` : ""}${tail ? "：" + tail.trim().split("\n").at(-1).slice(0, 300) : ""}`));
  p.stdin.on("error", () => {
  });
  p.stderr.setEncoding("utf8").on("data", (d) => tail = (tail + d).slice(-2e3));
  let buf = "";
  p.stdout.setEncoding("utf8").on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      const line2 = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line2) continue;
      let m;
      try {
        m = JSON.parse(line2);
      } catch {
        continue;
      }
      if (m.method) {
        for (const fn of heard) fn(m);
        continue;
      }
      const w = waits.get(m.id);
      if (!w) continue;
      waits.delete(m.id);
      clearTimeout(w.timer);
      if (m.error) w.no(new CodexError(m.error.message ?? "请求失败", m.error.data));
      else w.ok(m.result);
    }
  });
  const send = (o) => void (!ended && p.stdin.write(JSON.stringify(o) + "\n"));
  const link = {
    call: (method, params = {}, timeout = TIMEOUT) => new Promise((ok, no) => {
      if (ended) return no(new CodexError("Codex 已经退出"));
      const n = ++id;
      const timer = setTimeout(() => {
        waits.delete(n);
        no(new CodexError("Codex 没有响应"));
      }, timeout);
      waits.set(n, { ok, no, timer });
      send({ id: n, method, params });
    }),
    listen: (fn) => void heard.push(fn),
    answer: (n, result) => send({ id: n, result }),
    refuse: (n) => send({ id: n, error: { code: -32601, message: "not supported" } }),
    lost: (fn) => void gone.push(fn),
    close: () => new Promise((ok) => {
      closing = true;
      if (ended || p.exitCode !== null) return ok();
      const timer = setTimeout(() => p.kill(), 4e3);
      p.once("exit", () => {
        clearTimeout(timer);
        ok();
      });
      p.stdin.end();
    })
  };
  try {
    await link.call("initialize", { clientInfo: { name: "codex-tasks", title: "Codex Tasks", version: "1.6.5" }, capabilities: { experimentalApi: true } }, 3e4);
    send({ method: "initialized" });
  } catch (e) {
    void link.close();
    throw e;
  }
  return link;
};

// src/shared/update.ts
var UPDATE_INTERVAL_MS = 2 * 60 * 60 * 1e3;
var UPDATE_RETRY_MS = 10 * 60 * 1e3;
var UPDATE_INITIAL_DELAY_MS = 10 * 1e3;
var UPDATE_POLL_TICK_MS = 5 * 60 * 1e3;
var TRUSTED_DOWNLOAD_HOSTS = /* @__PURE__ */ new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com"
]);
function normalizeVersion(raw) {
  const parts = parseVersion(raw);
  return parts ? `${parts[0]}.${parts[1]}.${parts[2]}` : "";
}
function parseVersion(raw) {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(String(raw ?? ""));
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}
function isNewerVersion(remote, current) {
  return compareVersions(remote, current) > 0;
}
function isTrustedReleaseUrl(rawUrl, repo) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!TRUSTED_DOWNLOAD_HOSTS.has(host)) return false;
    if (host === "github.com") {
      const prefix = `/${repo.toLowerCase()}/releases/`;
      return u.pathname.toLowerCase().startsWith(prefix);
    }
    return true;
  } catch {
    return false;
  }
}
function isValidSha256(value) {
  return /^[0-9a-f]{64}$/i.test(String(value ?? "").trim());
}
function parseSha256Sums(content, filename) {
  const target = filename.trim().toLowerCase();
  for (const line2 of String(content ?? "").split(/\r?\n/)) {
    const m = /^\s*([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line2);
    if (!m) continue;
    const name = m[2].split(/[\\/]/).pop()?.toLowerCase();
    if (name === target) return m[1].toLowerCase();
  }
  return "";
}
function summarizeReleaseNotes(notes, maxLines = 4, maxChars = 220) {
  const lines2 = String(notes ?? "").replace(/\r\n/g, "\n").split("\n").map((line2) => line2.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*[-*•]\s*/, "").replace(/\*\*(.+?)\*\*/g, "$1").trim()).filter((line2) => line2 && !/^v?\d+\.\d+\.\d+/.test(line2) && !/^---+$/.test(line2));
  const picked = lines2.slice(0, maxLines).join("\n");
  if (!picked) return "包含最新功能改进与问题修复";
  return picked.length > maxChars ? `${picked.slice(0, maxChars - 1)}…` : picked;
}

// src/service/updater.ts
import { execFile as execFile3 } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { access as access2, cp, mkdir as mkdir5, readFile as readFile4, rename as rename2, rm as rm3 } from "node:fs/promises";
import os3 from "node:os";
import path7 from "node:path";

// src/service/http.ts
import { execFile as execFile2 } from "node:child_process";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
var PROXY_CACHE_TTL_MS = 3e4;
var MAX_REDIRECTS = 5;
var cachedSystemProxy;
function parseProxyUrl(raw, bypass = [], source = "env") {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (trimmed.includes("=") && !trimmed.includes("://")) {
    const map = /* @__PURE__ */ new Map();
    for (const part of trimmed.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      map.set(part.slice(0, idx).trim().toLowerCase(), part.slice(idx + 1).trim());
    }
    candidate = map.get("https") || map.get("http") || "";
    if (!candidate) return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) ? candidate : `http://${candidate}`;
  try {
    const parsed = new URL(withScheme);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    const host = parsed.hostname;
    const port = Number(parsed.port) || (parsed.protocol === "https:" ? 443 : 80);
    if (!host || !port) return null;
    const auth = parsed.username || parsed.password ? `Basic ${Buffer.from(`${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`).toString("base64")}` : void 0;
    return { url: `${parsed.protocol}//${host}:${port}`, host, port, auth, bypass, source };
  } catch {
    return null;
  }
}
function shouldBypassProxy(hostname, bypass) {
  const host = hostname.toLowerCase();
  for (const item of bypass) {
    const rule = item.trim().toLowerCase();
    if (!rule) continue;
    if (rule === "*") return true;
    if (rule === "<local>" && !host.includes(".")) return true;
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(1);
      if (host.endsWith(suffix) || host === suffix.slice(1)) return true;
      continue;
    }
    if (rule.startsWith(".")) {
      if (host.endsWith(rule) || host === rule.slice(1)) return true;
      continue;
    }
    if (host === rule || host.endsWith(`.${rule}`)) return true;
  }
  return false;
}
function readEnvProxy(env = process.env) {
  const raw = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy;
  if (!raw?.trim()) return null;
  const noProxy = (env.NO_PROXY || env.no_proxy || "").split(/[,;]/).map((s2) => s2.trim()).filter(Boolean);
  return parseProxyUrl(raw, noProxy, "env");
}
async function readWindowsSystemProxy() {
  return new Promise((resolve) => {
    execFile2(
      "reg",
      ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"],
      { windowsHide: true, timeout: 3e3, maxBuffer: 1 << 20 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const enabled = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(stdout)?.[1];
        if (!enabled || parseInt(enabled, 16) === 0) return resolve(null);
        const server2 = /ProxyServer\s+REG_SZ\s+([^\r\n]+)/i.exec(stdout)?.[1]?.trim();
        if (!server2) return resolve(null);
        const override = /ProxyOverride\s+REG_SZ\s+([^\r\n]+)/i.exec(stdout)?.[1]?.trim() ?? "";
        const bypass = override.split(/[;,]/).map((s2) => s2.trim()).filter(Boolean);
        resolve(parseProxyUrl(server2, bypass, "windows-system"));
      }
    );
  });
}
async function readMacSystemProxy() {
  return new Promise((resolve) => {
    execFile2("scutil", ["--proxy"], { timeout: 3e3, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const enabled = /HTTPSEnable\s*:\s*1/.test(stdout);
      if (!enabled) return resolve(null);
      const host = /HTTPSProxy\s*:\s*(\S+)/.exec(stdout)?.[1];
      const port = /HTTPSPort\s*:\s*(\d+)/.exec(stdout)?.[1];
      if (!host || !port) return resolve(null);
      resolve(parseProxyUrl(`http://${host}:${port}`, [], "macos-system"));
    });
  });
}
async function detectProxy(targetHostname) {
  const fromEnv = readEnvProxy();
  if (fromEnv) return shouldBypassProxy(targetHostname, fromEnv.bypass) ? null : fromEnv;
  const now = Date.now();
  if (!cachedSystemProxy || now - cachedSystemProxy.at > PROXY_CACHE_TTL_MS) {
    let found = null;
    if (process.platform === "win32") found = await readWindowsSystemProxy();
    else if (process.platform === "darwin") found = await readMacSystemProxy();
    cachedSystemProxy = { at: now, value: found };
  }
  const sys = cachedSystemProxy.value;
  if (!sys) return null;
  return shouldBypassProxy(targetHostname, sys.bypass) ? null : sys;
}
function buildResponse(status, headers, body, finalUrl) {
  const h = new Headers();
  for (const [k, v] of Object.entries(headers)) {
    if (v === void 0) continue;
    if (Array.isArray(v)) {
      for (const item of v) h.append(k, item);
    } else {
      h.set(k, v);
    }
  }
  const hasBody = status !== 204 && status !== 304 && status !== 205;
  const res = new Response(hasBody ? new Uint8Array(body) : null, { status, headers: h });
  Object.defineProperty(res, "url", { value: finalUrl, configurable: true });
  return res;
}
function openProxyTunnel(proxy, targetHost, targetPort, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("请求已取消"), { name: "AbortError" }));
    let settled = false;
    let tlsSocket;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const headers = { Host: `${targetHost}:${targetPort}` };
    if (proxy.auth) headers["Proxy-Authorization"] = proxy.auth;
    const req = http.request({
      host: proxy.host,
      port: proxy.port,
      method: "CONNECT",
      path: `${targetHost}:${targetPort}`,
      headers
    });
    const onAbort = () => {
      req.destroy();
      tlsSocket?.destroy();
      finish(() => reject(Object.assign(new Error("连接代理超时"), { name: "AbortError" })));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("connect", (res, socket, head2) => {
      if (settled) {
        socket.destroy();
        return;
      }
      if (res.statusCode !== 200) {
        socket.destroy();
        return finish(() => reject(new Error(`代理隧道建立失败（HTTP ${res.statusCode}）`)));
      }
      if (head2?.length) socket.unshift(head2);
      tlsSocket = tls.connect({ socket, servername: targetHost });
      tlsSocket.once("error", (err) => {
        tlsSocket?.destroy();
        finish(() => reject(err));
      });
      tlsSocket.once("secureConnect", () => finish(() => resolve(tlsSocket)));
    });
    req.on("error", (err) => finish(() => reject(err)));
    req.end();
  });
}
async function sendOnce(target, headers, proxy, signal, openTunnel = openProxyTunnel) {
  const isHttps = target.protocol === "https:";
  const port = Number(target.port) || (isHttps ? 443 : 80);
  if (proxy && isHttps) {
    const tlsSocket = await openTunnel(proxy, target.hostname, port, signal);
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: target.hostname,
          port,
          path: target.pathname + target.search,
          method: "GET",
          headers: { Host: target.host, ...headers, Connection: "close" },
          createConnection: () => tlsSocket
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            tlsSocket.destroy();
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) });
          });
          res.on("error", (err) => {
            tlsSocket.destroy();
            reject(err);
          });
        }
      );
      const onAbort = () => {
        req.destroy();
        tlsSocket.destroy();
        reject(Object.assign(new Error("请求超时"), { name: "AbortError" }));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      req.on("error", (err) => {
        signal?.removeEventListener("abort", onAbort);
        tlsSocket.destroy();
        reject(err);
      });
      req.on("close", () => signal?.removeEventListener("abort", onAbort));
      req.end();
    });
  }
  return new Promise((resolve, reject) => {
    const client = isHttps ? https : http;
    const reqOpts = proxy ? {
      host: proxy.host,
      port: proxy.port,
      path: target.toString(),
      method: "GET",
      headers: { ...headers, Host: target.host, ...proxy.auth ? { "Proxy-Authorization": proxy.auth } : {} }
    } : {
      hostname: target.hostname,
      port,
      path: target.pathname + target.search,
      method: "GET",
      headers: { ...headers, Connection: "close" }
    };
    const req = client.request(reqOpts, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    const onAbort = () => {
      req.destroy();
      reject(Object.assign(new Error("请求超时"), { name: "AbortError" }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
    req.on("close", () => signal?.removeEventListener("abort", onAbort));
    req.end();
  });
}
function createProxyAwareFetch(logOrOpts) {
  const opts = typeof logOrOpts === "function" ? { log: logOrOpts } : logOrOpts ?? {};
  const log2 = opts.log;
  const resolveProxy = opts.detectProxy ?? detectProxy;
  const openTunnel = opts.openTunnel ?? openProxyTunnel;
  return (async (input, init) => {
    const initialUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const signal = init?.signal ?? void 0;
    const baseHeaders = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        baseHeaders[k] = v;
      });
    }
    let currentUrl = new URL(initialUrl);
    let currentHeaders = { ...baseHeaders };
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const proxy = await resolveProxy(currentUrl.hostname);
      let raw;
      try {
        raw = await sendOnce(currentUrl, currentHeaders, proxy, signal, openTunnel);
      } catch (err) {
        if (proxy && err?.name !== "AbortError") {
          log2?.(`通过代理（${proxy.source}: ${proxy.url}）请求 ${currentUrl.hostname} 失败（${err.message}），尝试直连回退`);
          raw = await sendOnce(currentUrl, currentHeaders, null, signal, openTunnel);
        } else {
          throw err;
        }
      }
      if ([301, 302, 303, 307, 308].includes(raw.status) && raw.headers.location) {
        if (hop === MAX_REDIRECTS) throw new Error("重定向次数过多");
        const nextUrl = new URL(raw.headers.location, currentUrl);
        if (nextUrl.origin !== currentUrl.origin) {
          const filtered = {};
          for (const [k, v] of Object.entries(currentHeaders)) {
            if (!["if-none-match", "if-modified-since", "authorization"].includes(k.toLowerCase())) filtered[k] = v;
          }
          currentHeaders = filtered;
        }
        currentUrl = nextUrl;
        continue;
      }
      return buildResponse(raw.status, raw.headers, raw.body, currentUrl.toString());
    }
    throw new Error("请求未返回有效响应");
  });
}

// src/service/zip.ts
import { mkdir as mkdir4, writeFile as writeFile3 } from "node:fs/promises";
import path6 from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
var CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();
function crc32(buf) {
  let c = 4294967295;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
function findEocd(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 101010256) return i;
  }
  throw new Error("安装包格式无效：未找到 ZIP 索引");
}
function safeEntryPath(destDir, entryName) {
  const normalized = entryName.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`安装包包含非法绝对路径：${entryName}`);
  }
  const resolvedRoot = path6.resolve(destDir);
  const resolvedTarget = path6.resolve(resolvedRoot, normalized);
  const rel = path6.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel.startsWith("..") || path6.isAbsolute(rel)) {
    throw new Error(`安装包包含越界路径：${entryName}`);
  }
  return resolvedTarget;
}
function parseZip(archive) {
  const eocd = findEocd(archive);
  const totalEntries = archive.readUInt16LE(eocd + 10);
  const centralSize = archive.readUInt32LE(eocd + 12);
  const centralOffset = archive.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > eocd) throw new Error("安装包索引损坏");
  const entries = [];
  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > archive.length || archive.readUInt32LE(cursor) !== 33639248) {
      throw new Error("安装包目录项损坏");
    }
    const method = archive.readUInt16LE(cursor + 10);
    const expectedCrc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const uncompressedSize = archive.readUInt32LE(cursor + 24);
    const nameLen = archive.readUInt16LE(cursor + 28);
    const extraLen = archive.readUInt16LE(cursor + 30);
    const commentLen = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (localOffset + 30 > archive.length || archive.readUInt32LE(localOffset) !== 67324752) {
      throw new Error(`安装包文件头损坏：${name}`);
    }
    const localNameLen = archive.readUInt16LE(localOffset + 26);
    const localExtraLen = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > archive.length) throw new Error(`安装包文件截断：${name}`);
    const compressed = archive.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error(`不支持的压缩方式（${method}）：${name}`);
    if (data.length !== uncompressedSize) throw new Error(`安装包解压长度不匹配：${name}`);
    if (crc32(data) !== expectedCrc) throw new Error(`安装包校验失败（CRC32 不匹配）：${name}`);
    entries.push({ name: name.replace(/\\/g, "/"), data });
  }
  return entries;
}
async function extractZip(archive, destDir) {
  const entries = parseZip(archive);
  await mkdir4(destDir, { recursive: true });
  const extracted = [];
  for (const entry of entries) {
    const target = safeEntryPath(destDir, entry.name);
    await mkdir4(path6.dirname(target), { recursive: true });
    await writeFile3(target, entry.data);
    extracted.push(entry.name);
  }
  return extracted;
}

// src/service/updater.ts
var STORAGE_KEY = "update-state";
var REQUEST_TIMEOUT_MS = 15e3;
var DOWNLOAD_TIMEOUT_MS = 9e4;
var REQUIRED_FILES = [
  ".agents/plugins/marketplace.json",
  "plugins/codex-tasks/.codex-plugin/plugin.json",
  "plugins/codex-tasks/.mcp.json",
  "plugins/codex-tasks/dist/board.html",
  "plugins/codex-tasks/dist/server.mjs",
  "plugins/codex-tasks/dist/daemon.mjs"
];
function findCodexExecutable() {
  const explicit = process.env.CODEX_TASKS_CODEX?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  if (process.platform === "darwin") {
    const appBin = "/Applications/Codex.app/Contents/Resources/codex";
    if (existsSync(appBin)) return appBin;
  }
  if (process.platform === "win32") {
    const dir2 = path7.join(process.env.LOCALAPPDATA || path7.join(os3.homedir(), "AppData", "Local"), "OpenAI", "Codex", "bin");
    if (existsSync(dir2)) {
      const bins = readdirSync(dir2).map((n) => path7.join(dir2, n, "codex.exe")).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      if (bins[0]) return bins[0];
    }
  }
  return "codex";
}
async function defaultRunPluginCli(args2) {
  const exe = findCodexExecutable();
  return new Promise((resolve) => {
    execFile3(exe, ["plugin", ...args2], { windowsHide: true, timeout: 6e4, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      const output = `${stdout ?? ""}
${stderr ?? ""}`.trim();
      if (err) {
        const msg = err.code === "ENOENT" ? "没有找到 Codex 命令行程序" : output || err.message;
        return resolve({ ok: false, output: msg });
      }
      resolve({ ok: true, output });
    });
  });
}
async function defaultCheckDirtyRepo(dir2) {
  if (!dir2 || !existsSync(path7.join(dir2, ".git"))) return false;
  return new Promise((resolve) => {
    execFile3(
      "git",
      ["--no-optional-locks", "status", "--porcelain"],
      { cwd: dir2, windowsHide: true, timeout: 5e3, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (err, stdout) => {
        if (err) return resolve(false);
        resolve(stdout.trim().length > 0);
      }
    );
  });
}
async function readConfiguredMarketplaceSource(homeDir) {
  try {
    const text = await readFile4(path7.join(homeDir, "config.toml"), "utf8");
    const section = /\[marketplaces\.codex-tasks\]([\s\S]*?)(?:\r?\n\[|$)/.exec(text)?.[1];
    if (!section) return void 0;
    const raw = /\bsource\s*=\s*(?:'([^']+)'|"([^"]+)")/.exec(section);
    const val = (raw?.[1] ?? raw?.[2] ?? "").trim();
    return val ? val.replace(/^\\\\\?\\/, "") : void 0;
  } catch {
    return void 0;
  }
}
async function exists2(file) {
  try {
    await access2(file);
    return true;
  } catch {
    return false;
  }
}
function describeErrorDetail(err) {
  const e = err;
  const parts = [e?.code, e?.message, e?.cause?.code, e?.cause?.message].filter((v) => typeof v === "string" && v.trim().length > 0);
  return [...new Set(parts)].join(" | ") || String(err);
}
function classifyError(err, fallbackTitle) {
  const e = err;
  const msg = describeErrorDetail(err);
  if (e?.name === "AbortError" || /timeout|timed out|ETIMEDOUT/i.test(msg)) {
    return { title: "连接 GitHub 超时", message: "请检查网络或代理设置后重试。" };
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|EAI_AGAIN|fetch failed|network|socket hang up/i.test(msg)) {
    return { title: "无法连接 GitHub", message: "当前网络无法访问 GitHub Releases，请检查网络或代理后重试。" };
  }
  return { title: fallbackTitle, message: String(e?.message ?? err ?? "").trim() || "请稍后重试。" };
}
var Updater = class {
  deps;
  now;
  fetchImpl;
  codexHomeDir;
  updatesDir;
  runPluginCli;
  checkDirtyRepo;
  cache = {};
  state;
  checkingTask;
  installingTask;
  loaded = false;
  /** 初始化更新管理器默认状态 */
  constructor(deps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.fetchImpl = deps.fetchImpl ?? createProxyAwareFetch(deps.log);
    this.codexHomeDir = deps.codexHomeDir ?? codexHome();
    this.updatesDir = path7.join(deps.dataDir, "updates");
    this.runPluginCli = deps.runPluginCli ?? defaultRunPluginCli;
    this.checkDirtyRepo = deps.checkDirtyRepo ?? defaultCheckDirtyRepo;
    this.state = {
      phase: "idle",
      currentVersion: normalizeVersion(deps.currentVersion) || deps.currentVersion,
      available: false
    };
  }
  /** 读取持久化更新缓存并在存在未安装新版时恢复蓝点提醒 */
  async init() {
    if (this.loaded) return this.status();
    this.loaded = true;
    try {
      const saved = await this.deps.kv.get(STORAGE_KEY);
      if (saved && typeof saved === "object") {
        this.cache = {
          lastCheckedAt: typeof saved.lastCheckedAt === "number" ? saved.lastCheckedAt : void 0,
          lastAttemptAt: typeof saved.lastAttemptAt === "number" ? saved.lastAttemptAt : void 0,
          etag: typeof saved.etag === "string" ? saved.etag : void 0,
          latest: this.sanitizeRelease(saved.latest),
          dismissedVersion: typeof saved.dismissedVersion === "string" ? normalizeVersion(saved.dismissedVersion) || void 0 : void 0
        };
      }
      if (this.cache.latest && isNewerVersion(this.cache.latest.version, this.state.currentVersion)) {
        this.setState({
          phase: "available",
          available: true,
          latest: this.cache.latest,
          lastCheckedAt: this.cache.lastCheckedAt,
          dismissedVersion: this.cache.dismissedVersion
        });
        this.deps.log(`已从本地缓存恢复新版提醒：v${this.cache.latest.version}`);
      } else {
        this.state.lastCheckedAt = this.cache.lastCheckedAt;
        this.state.dismissedVersion = this.cache.dismissedVersion;
      }
    } catch (err) {
      this.deps.log(`读取更新缓存失败：${err.message}`);
    }
    return this.status();
  }
  /** 获取当前更新状态快照并附带实时运行任务数 */
  status() {
    return {
      ...this.state,
      runningCount: Math.max(0, this.deps.runningCount())
    };
  }
  /** 记录用户忽略的更新版本号，使右下角浮卡不再主动弹出同一版本 */
  async dismiss(version) {
    await this.init();
    const target = normalizeVersion(version ?? this.state.latest?.version ?? this.cache.latest?.version ?? "");
    if (!target) return this.status();
    this.cache.dismissedVersion = target;
    await this.persistCache();
    this.deps.log(`用户已忽略版本更新浮卡提醒：v${target}`);
    this.setState({ dismissedVersion: target });
    return this.status();
  }
  /** 判断当前是否满足后台自动检测周期或失败重试周期 */
  shouldAutoCheck() {
    if (this.state.phase === "updating" || this.state.phase === "checking") return false;
    const now = this.now();
    const lastSuccess = this.cache.lastCheckedAt ?? 0;
    const lastAttempt = this.cache.lastAttemptAt ?? 0;
    if (lastAttempt > lastSuccess) return now - lastAttempt >= UPDATE_RETRY_MS;
    if (!lastSuccess) return true;
    return now - lastSuccess >= UPDATE_INTERVAL_MS;
  }
  /** 按周期触发后台静默检测，未到间隔时直接返回缓存状态 */
  async maybeAutoCheck() {
    await this.init();
    if (!this.shouldAutoCheck()) return this.status();
    return this.check({ force: false, silent: true });
  }
  /** 执行版本更新检测，支持手动强制检测与后台静默检测 */
  async check(opts = {}) {
    await this.init();
    const force = !!opts.force;
    const silent = !!opts.silent;
    if (this.state.phase === "updating") return this.status();
    if (!force && !this.shouldAutoCheck()) return this.status();
    if (this.checkingTask) return this.checkingTask;
    const task = this.runCheck(silent).finally(() => {
      if (this.checkingTask === task) this.checkingTask = void 0;
    });
    this.checkingTask = task;
    return task;
  }
  /** 内部执行远端清单拉取、条件请求缓存判断与版本比较 */
  async runCheck(silent) {
    const prevPhase = this.state.phase;
    const prevAvailable = this.state.available;
    const prevLatest = this.state.latest;
    this.deps.log(`开始检查插件更新（模式：${silent ? "后台静默" : "手动触发"}，当前版本：v${this.state.currentVersion}）`);
    if (!silent) {
      this.setState({ phase: "checking", errorTitle: void 0, errorMessage: void 0 });
    }
    this.cache.lastAttemptAt = this.now();
    try {
      const fetched = await this.fetchLatestRelease();
      const checkedAt = this.now();
      this.cache.lastCheckedAt = checkedAt;
      this.cache.lastAttemptAt = checkedAt;
      if (fetched.etag) this.cache.etag = fetched.etag;
      if (fetched.release) this.cache.latest = fetched.release;
      await this.persistCache();
      const release = fetched.release ?? this.cache.latest;
      const baseVersion = this.state.installedVersion ?? this.state.currentVersion;
      if (release && isNewerVersion(release.version, baseVersion)) {
        this.deps.log(`检测到可用新版本：v${release.version}（当前 v${baseVersion}）`);
        this.setState({
          phase: "available",
          available: true,
          latest: release,
          lastCheckedAt: checkedAt,
          errorTitle: void 0,
          errorMessage: void 0
        });
      } else {
        this.deps.log(`当前已是最新版本：v${baseVersion}`);
        this.setState({
          phase: silent && prevPhase === "idle" ? "idle" : "latest",
          available: false,
          latest: release,
          lastCheckedAt: checkedAt,
          errorTitle: void 0,
          errorMessage: void 0
        });
      }
    } catch (err) {
      await this.persistCache();
      const classified = classifyError(err, "检查更新失败");
      this.deps.log(`检查插件更新失败（${silent ? "静默跳过" : "展示错误"}）：${classified.title} - ${describeErrorDetail(err)}`);
      if (silent) {
        this.setState({
          phase: prevAvailable && prevLatest ? "available" : prevPhase === "checking" ? "idle" : prevPhase,
          available: prevAvailable,
          latest: prevLatest
        });
      } else {
        this.setState({
          phase: "error",
          available: prevAvailable,
          latest: prevLatest,
          errorTitle: classified.title,
          errorMessage: classified.message
        });
      }
    }
    return this.status();
  }
  /** 下载、校验并安装最新版本发行包到独立托管目录及 Codex 插件缓存 */
  async install(opts = {}) {
    await this.init();
    if (this.installingTask) return this.installingTask;
    const task = this.runInstall(!!opts.forceStandalone).finally(() => {
      if (this.installingTask === task) this.installingTask = void 0;
    });
    this.installingTask = task;
    return task;
  }
  /** 内部执行完整的下载、SHA-256 校验、独立发行目录部署与 Codex 插件注册 */
  async runInstall(forceStandalone) {
    let release = this.state.latest ?? this.cache.latest;
    if (!release || !isNewerVersion(release.version, this.state.installedVersion ?? this.state.currentVersion)) {
      await this.check({ force: true, silent: false });
      release = this.state.latest;
      if (!release || !isNewerVersion(release.version, this.state.installedVersion ?? this.state.currentVersion)) {
        return this.status();
      }
    }
    if (!isTrustedReleaseUrl(release.downloadUrl, this.deps.repo)) {
      this.deps.log(`拒绝不受信任的安装包下载地址：${release.downloadUrl}`);
      this.setState({
        phase: "error",
        errorTitle: "安装包地址不受信任",
        errorMessage: "仅允许从官方 GitHub Releases 下载更新。"
      });
      return this.status();
    }
    if (!isValidSha256(release.sha256)) {
      this.deps.log(`发行清单缺少有效的 SHA-256 校验值：v${release.version}`);
      this.setState({
        phase: "error",
        errorTitle: "缺少完整性校验信息",
        errorMessage: "该版本的发布清单缺少 SHA-256 校验值，已取消安装。"
      });
      return this.status();
    }
    const managedDir = path7.join(this.updatesDir, "current");
    const prevSource = await readConfiguredMarketplaceSource(this.codexHomeDir);
    if (!forceStandalone && prevSource && path7.resolve(prevSource).toLowerCase() !== path7.resolve(managedDir).toLowerCase()) {
      const dirty = await this.checkDirtyRepo(prevSource);
      if (dirty) {
        this.deps.log(`检测到本地源码仓库存在未提交改动，已跳过自动更新：${prevSource}`);
        this.setState({
          phase: "dirty",
          available: true,
          latest: release,
          errorTitle: void 0,
          errorMessage: void 0
        });
        return this.status();
      }
    }
    const stamp = this.now();
    const stageDir = path7.join(this.updatesDir, `stage-${release.version}-${stamp}`);
    const backupDir = path7.join(this.updatesDir, `backup-${stamp}`);
    let movedOld = false;
    this.deps.log(`开始下载并安装 Codex 插件更新：v${release.version}`);
    this.reportProgress("downloading", 5, release);
    try {
      const archive = await this.downloadArchive(release, (pct) => this.reportProgress("downloading", pct, release));
      this.reportProgress("verifying", 70, release);
      const actualSha = createHash2("sha256").update(archive).digest("hex");
      if (actualSha.toLowerCase() !== release.sha256.toLowerCase()) {
        throw new Error(`安装包 SHA-256 校验失败（预期 ${release.sha256.slice(0, 12)}，实际 ${actualSha.slice(0, 12)}）`);
      }
      this.reportProgress("verifying", 80, release);
      this.reportProgress("installing", 85, release);
      await rm3(stageDir, { recursive: true, force: true });
      await extractZip(archive, stageDir);
      await this.validateExtractedPlugin(stageDir, release.version);
      await mkdir5(this.updatesDir, { recursive: true });
      if (await exists2(managedDir)) {
        await rm3(backupDir, { recursive: true, force: true });
        await cp(managedDir, backupDir, { recursive: true });
        await rm3(managedDir, { recursive: true, force: true });
        movedOld = true;
      }
      await rename2(stageDir, managedDir);
      this.reportProgress("installing", 92, release);
      let addMarket = await this.runPluginCli(["marketplace", "add", managedDir]);
      if (!addMarket.ok) {
        await this.runPluginCli(["marketplace", "remove", "codex-tasks"]);
        addMarket = await this.runPluginCli(["marketplace", "add", managedDir]);
        if (!addMarket.ok) {
          if (prevSource && await exists2(prevSource)) {
            await this.runPluginCli(["marketplace", "add", prevSource]);
          }
          throw new Error(`更新插件市场来源失败：${addMarket.output}`);
        }
      }
      const installRes = await this.runPluginCli(["add", "codex-tasks@codex-tasks"]);
      if (!installRes.ok) {
        if (prevSource && await exists2(prevSource)) {
          await this.runPluginCli(["marketplace", "remove", "codex-tasks"]);
          await this.runPluginCli(["marketplace", "add", prevSource]);
        }
        throw new Error(`安装新版插件到 Codex 缓存失败：${installRes.output}`);
      }
      await rm3(backupDir, { recursive: true, force: true }).catch(() => {
      });
      const running = this.deps.runningCount();
      this.deps.log(`Codex 插件已安装至 v${release.version}（当前运行任务数：${running}）`);
      this.setState({
        phase: "done",
        available: false,
        installedVersion: release.version,
        latest: release,
        deferred: running > 0,
        stage: void 0,
        progress: 100,
        errorTitle: void 0,
        errorMessage: void 0
      });
      return this.status();
    } catch (err) {
      await rm3(stageDir, { recursive: true, force: true }).catch(() => {
      });
      if (movedOld && await exists2(backupDir)) {
        await rm3(managedDir, { recursive: true, force: true }).catch(() => {
        });
        await rename2(backupDir, managedDir).catch(() => {
        });
      }
      const classified = classifyError(err, "更新安装失败");
      this.deps.log(`安装更新 v${release.version} 失败（已回滚并保留原版本）：${classified.message}`);
      this.setState({
        phase: "error",
        available: true,
        latest: release,
        stage: void 0,
        progress: void 0,
        errorTitle: classified.title,
        errorMessage: `${classified.message} 原版本已保留，可重试安装。`
      });
      return this.status();
    }
  }
  /** 推送安装子阶段与进度百分比 */
  reportProgress(stage, progress, latest) {
    this.setState({
      phase: "updating",
      available: true,
      latest,
      stage,
      progress: Math.max(0, Math.min(100, Math.round(progress))),
      errorTitle: void 0,
      errorMessage: void 0
    });
  }
  /** 校验解压后的发行包完整性与插件版本号一致性 */
  async validateExtractedPlugin(dir2, expectedVersion) {
    for (const rel of REQUIRED_FILES) {
      if (!await exists2(path7.join(dir2, rel))) {
        throw new Error(`安装包内容不完整，缺少 ${rel}`);
      }
    }
    const manifest = JSON.parse(await readFile4(path7.join(dir2, "plugins/codex-tasks/.codex-plugin/plugin.json"), "utf8"));
    if (manifest.name !== "codex-tasks") throw new Error("安装包插件名称不匹配");
    if (normalizeVersion(manifest.version ?? "") !== normalizeVersion(expectedVersion)) {
      throw new Error(`安装包内版本号（${manifest.version ?? "未知"}）与目标版本（${expectedVersion}）不一致`);
    }
  }
  /** 优先通过 GitHub Latest Download 获取 update.json，不存在时降级解析 Releases API */
  async fetchLatestRelease() {
    const manifestUrl = `https://github.com/${this.deps.repo}/releases/latest/download/update.json`;
    const headers = { Accept: "application/json", "User-Agent": `codex-tasks/${this.state.currentVersion}` };
    if (this.cache.etag) headers["If-None-Match"] = this.cache.etag;
    const res = await this.fetchWithTimeout(manifestUrl, { headers, redirect: "follow" }, REQUEST_TIMEOUT_MS);
    if (res.status === 304) {
      this.deps.log("更新清单未变化（HTTP 304），复用本地缓存");
      return { etag: res.headers.get("etag") ?? this.cache.etag };
    }
    if (res.ok) {
      const json = await res.json();
      const release = this.sanitizeRelease(json);
      if (!release) throw new Error("更新清单格式无效，缺少版本号或校验值");
      return { release, etag: res.headers.get("etag") ?? void 0 };
    }
    if (res.status !== 404) throw new Error(`获取更新清单失败（HTTP ${res.status}）`);
    return this.fetchFromReleasesApi();
  }
  /** 降级从 GitHub Releases API 解析最新版本与 SHA256SUMS 附件 */
  async fetchFromReleasesApi() {
    const apiUrl = `https://api.github.com/repos/${this.deps.repo}/releases/latest`;
    const res = await this.fetchWithTimeout(
      apiUrl,
      { headers: { Accept: "application/vnd.github+json", "User-Agent": `codex-tasks/${this.state.currentVersion}` }, redirect: "follow" },
      REQUEST_TIMEOUT_MS
    );
    if (res.status === 404) return { release: void 0 };
    if (!res.ok) throw new Error(`请求 GitHub Releases 失败（HTTP ${res.status}）`);
    const data = await res.json();
    const version = normalizeVersion(data.tag_name ?? "");
    if (!version) return { release: void 0 };
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const zipAsset = assets.find((a) => a.name.toLowerCase().endsWith(".zip"));
    if (!zipAsset) return { release: void 0 };
    const sumAsset = assets.find((a) => a.name === "SHA256SUMS");
    let sha256 = "";
    if (sumAsset && isTrustedReleaseUrl(sumAsset.browser_download_url, this.deps.repo)) {
      const sumRes = await this.fetchWithTimeout(sumAsset.browser_download_url, { redirect: "follow" }, REQUEST_TIMEOUT_MS);
      if (sumRes.ok) sha256 = parseSha256Sums(await sumRes.text(), zipAsset.name);
    }
    const release = this.sanitizeRelease({
      version,
      assetName: zipAsset.name,
      downloadUrl: zipAsset.browser_download_url,
      sha256,
      size: zipAsset.size,
      releaseUrl: data.html_url || `https://github.com/${this.deps.repo}/releases/tag/v${version}`,
      notes: data.body ?? "",
      publishedAt: data.published_at
    });
    return { release, etag: res.headers.get("etag") ?? void 0 };
  }
  /** 流式下载安装包并按进度回报百分比（5% 到 65%） */
  async downloadArchive(release, onProgress) {
    const res = await this.fetchWithTimeout(
      release.downloadUrl,
      { headers: { "User-Agent": `codex-tasks/${this.state.currentVersion}` }, redirect: "follow" },
      DOWNLOAD_TIMEOUT_MS
    );
    if (!res.ok) throw new Error(`下载安装包失败（HTTP ${res.status}）`);
    if (res.url && !isTrustedReleaseUrl(res.url, this.deps.repo)) {
      throw new Error("下载跳转到了不受信任的域名");
    }
    const total = Number(res.headers.get("content-length")) || release.size || 0;
    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer());
      onProgress(65);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    let lastPct = 5;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0) {
        const pct = Math.min(64, 5 + Math.floor(received / total * 60));
        if (pct >= lastPct + 3) {
          lastPct = pct;
          onProgress(pct);
        }
      }
    }
    onProgress(65);
    return Buffer.concat(chunks);
  }
  /** 带超时控制的 HTTP 请求封装 */
  async fetchWithTimeout(url, init, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  /** 校验并归一化远端版本清单字段 */
  sanitizeRelease(raw) {
    if (!raw || typeof raw !== "object") return void 0;
    const r = raw;
    const version = normalizeVersion(String(r.version ?? ""));
    const downloadUrl = String(r.downloadUrl ?? "").trim();
    if (!version || !downloadUrl || !isTrustedReleaseUrl(downloadUrl, this.deps.repo)) return void 0;
    const assetName = String(r.assetName ?? "").trim() || `codex-tasks-v${version}.zip`;
    const sha256 = String(r.sha256 ?? "").trim().toLowerCase();
    const size2 = Number(r.size) || 0;
    const releaseUrl = String(r.releaseUrl ?? "").trim() || `https://github.com/${this.deps.repo}/releases/tag/v${version}`;
    const notes = summarizeReleaseNotes(String(r.notes ?? ""));
    return {
      version,
      assetName,
      downloadUrl,
      sha256,
      size: size2,
      releaseUrl,
      notes,
      ...typeof r.publishedAt === "string" ? { publishedAt: r.publishedAt } : {},
      ...typeof r.minHostVersion === "string" ? { minHostVersion: r.minHostVersion } : {}
    };
  }
  /** 将更新状态缓存写入持久化存储 */
  async persistCache() {
    try {
      await this.deps.kv.set(STORAGE_KEY, this.cache);
    } catch (err) {
      this.deps.log(`保存更新缓存失败：${err.message}`);
    }
  }
  /** 合并状态字段并实时向前端广播最新状态 */
  setState(patch) {
    this.state = { ...this.state, ...patch };
    this.deps.post("update", this.status());
  }
};

// src/service/wire.ts
function lines(s2, fn) {
  let buf = "";
  s2.setEncoding("utf8");
  s2.on("data", (d) => {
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

// src/service/daemon.ts
var IDLE = 3e4;
var buildId = (() => {
  try {
    return createHash3("sha256").update(readFileSync(process.argv[1] ?? "")).digest("hex").slice(0, 8);
  } catch {
    return void 0;
  }
})();
var home = homeOf(process.argv[1] ?? "");
if (home) process.env.CODEX_HOME ||= home;
var args = process.argv.slice(2);
var stay = args.includes("--stay");
var dir = args.find((a) => !a.startsWith("--")) || dataDir();
var logFile = path8.join(dir, "daemon.log");
var log = (m) => void appendFile(logFile, `${(/* @__PURE__ */ new Date()).toISOString()} ${m.replace(/\s+/g, " ").slice(0, 500)}
`).catch(() => {
});
process.on("uncaughtException", (e) => log("异常：" + (e.stack ?? e.message)));
process.on("unhandledRejection", (e) => log("异常：" + (e?.stack ?? String(e))));
var launch = (url, background = false) => new Promise((ok, no) => {
  const [cmd, ...args2] = process.platform === "win32" ? ["rundll32.exe", "url.dll,FileProtocolHandler", url] : process.platform === "darwin" ? background ? ["open", "-g", url] : ["open", url] : ["xdg-open", url];
  execFile4(cmd, args2, { windowsHide: true }, (e) => e ? no(new Error("无法打开 Codex 会话")) : ok());
});
var desktopSeenAt = 0;
var desktopProbeCache;
var isDesktopRunning = async () => {
  if (process.env.CODEX_TASKS_CODEX && process.env.CODEX_TASKS_ALLOW_WAKE !== "1") return false;
  const now = Date.now();
  if (now - desktopSeenAt < 3e4) return true;
  if (desktopProbeCache && now - desktopProbeCache.at < 3e3) return desktopProbeCache.online;
  const online = await new Promise((resolve) => {
    if (process.platform === "win32") {
      execFile4("tasklist.exe", ["/FI", "IMAGENAME eq ChatGPT.exe", "/NH"], { windowsHide: true, timeout: 3e3 }, (err, out) => {
        resolve(!err && /chatgpt\.exe/i.test(String(out ?? "")));
      });
      return;
    }
    const [cmd, args2] = process.platform === "darwin" ? ["pgrep", ["-f", "Codex\\.app/Contents/MacOS"]] : ["pgrep", ["-fi", "codex"]];
    execFile4(cmd, args2, { timeout: 3e3 }, (err) => resolve(!err));
  });
  desktopProbeCache = { at: Date.now(), online };
  return online;
};
var wake = (threadId) => launch(`codex://threads/wake/${threadId}`, true);
await mkdir6(dir, { recursive: true });
if ((await stat5(logFile).catch(() => null))?.size > 1 << 20) await rm4(logFile, { force: true });
var token = Buffer.from(await secret(dir));
var kv = fileKV(path8.join(dir, "data"));
var feed = new Feed();
var store = new Store(kv, log);
var s = new Service({ store, connect, dir, log, launch: (url) => launch(url, false), desktopOnline: isDesktopRunning, wake, post: (event, payload) => feed.push(event, payload) });
var updater = new Updater({
  currentVersion: "1.6.5",
  repo: "dadadedahuamao/codex-tasks",
  dataDir: dir,
  kv,
  runningCount: () => s.running,
  post: (event, payload) => feed.push(event, payload),
  log
});
var saving;
var api = makeApi(s, feed, (ui) => {
  clearTimeout(saving);
  saving = setTimeout(() => void kv.set("ui", ui).catch((e) => log("保存界面状态失败：" + e.message)), 500);
}, updater);
var sockets = /* @__PURE__ */ new Set();
var burstTimers = /* @__PURE__ */ new Set();
var polled = 0;
var idleAt = Date.now();
var leaving = false;
var quit = async () => {
  if (leaving) return;
  leaving = true;
  for (const t of burstTimers) clearTimeout(t);
  burstTimers.clear();
  server.close();
  await s.dispose().catch(() => {
  });
  process.exit(0);
};
var scheduleReleaseBurst = () => {
  for (const t of burstTimers) clearTimeout(t);
  burstTimers.clear();
  for (const delay of [250, 1200, 3e3]) {
    const timer = setTimeout(() => {
      burstTimers.delete(timer);
      if (leaving || !s.hasPendingSync) return;
      void ready.then(async () => {
        s.retryThreadArchives(true);
        if (store.pendingDeleteThreads.length) await s.flushPendingThreadDeletes();
      }).catch((e) => log("释放锁抢占同步会话异常：" + e.message));
    }, delay);
    timer.unref?.();
    burstTimers.add(timer);
  }
};
var ready = Promise.resolve();
var server = createServer((socket) => {
  let known = false;
  const send = (o) => void (!socket.destroyed && socket.write(JSON.stringify(o) + "\n"));
  socket.on("error", () => {
  });
  socket.on("close", () => {
    sockets.delete(socket);
    if (!leaving && sockets.size === 0 && s.hasPendingSync) scheduleReleaseBurst();
  });
  lines(socket, async (m) => {
    if (!known) {
      const given = Buffer.from(String(m.hello?.token ?? ""));
      if (given.length !== token.length || !timingSafeEqual(given, token)) return void socket.destroy();
      known = true;
      sockets.add(socket);
      return send({ hello: { version: "1.6.5", build: buildId, busy: s.running > 0 } });
    }
    if (m.method === "quit") {
      if (s.running) return send({ id: m.id, error: { message: "正在执行任务", code: "conflict" } });
      send({ id: m.id, result: null });
      return void quit();
    }
    if (m.method === "events") polled = Date.now();
    if (m.params?.desktop === true) {
      desktopSeenAt = Date.now();
      s.noteDesktopOnline();
    }
    try {
      await ready;
      send({ id: m.id, result: await api(m.method, m.params) ?? null });
    } catch (e) {
      const { code: code2, message } = e;
      if (!code2) log(`${m.method} 失败：${message}`);
      send({ id: m.id, error: { message, code: code2 ?? "action_failed" } });
    }
  });
});
server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    if (stay) console.log("看板的后台已经在运行。请先关闭 Codex，约半分钟后再启动。");
    process.exit(0);
  }
  log("无法启动：" + e.message);
  process.exit(1);
});
var address = socketPath(dir);
if (process.platform !== "win32") {
  const { connect: dial } = await import("node:net");
  const live = await new Promise((ok) => dial(address).on("connect", () => ok(true)).on("error", () => ok(false)));
  if (live) process.exit(0);
  await rm4(address, { force: true });
}
server.listen(address, () => {
  log(`启动 ${"1.6.5"}，进程 ${process.pid}`);
  if (stay) console.log("看板的后台已启动。关闭 Codex 后任务会继续执行，按 Ctrl + C 停止。");
  ready = (async () => {
    s.ui = await kv.get("ui").catch(() => null);
    await s.init(args.includes("--resume"));
    s.retryThreadArchives(true);
    await updater.init();
  })();
  const initCheck = setTimeout(() => void ready.then(() => updater.maybeAutoCheck()).catch((e) => log("首次检测更新异常：" + e.message)), UPDATE_INITIAL_DELAY_MS);
  initCheck.unref?.();
});
for (const sig2 of ["SIGINT", "SIGTERM"]) process.on(sig2, () => void quit());
setInterval(() => {
  if (leaving) return;
  if (s.hasOutsideRunning) void ready.then(() => s.look()).catch((e) => log("同步客户端运行中会话异常：" + e.message));
  if (!s.hasPendingSync) return;
  void ready.then(async () => {
    s.retryThreadArchives();
    if (store.pendingDeleteThreads.length) await s.flushPendingThreadDeletes();
  }).catch((e) => log("快速同步会话归档或补删异常：" + e.message));
}, 1800);
var tick = 0;
setInterval(() => {
  tick++;
  if (Date.now() - polled < 15e3 || sockets.size && tick % 8 === 0) void s.look();
  if (tick % 75 === 0) {
    void ready.then(() => updater.maybeAutoCheck()).catch((e) => log("定时检测更新异常：" + e.message));
  }
  if (tick % 900 === 0) {
    s.sweep();
    void s.cleanImages();
  }
  if (store.lastError) {
    store.retry();
    if (tick % 15 === 0) feed.push("notice", `任务没有保存成功：${store.lastError}`);
  }
  if (stay || sockets.size || s.running || s.hasOutsideRunning || s.hasActiveSync()) idleAt = Date.now();
  else if (Date.now() - idleAt > IDLE) void quit();
}, 4e3);
