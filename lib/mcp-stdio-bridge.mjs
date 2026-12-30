/* dsh-workbench. Original code: MIT, Copyright (c) 2026 dsh-workbench contributors. See LICENSE.
 * Bundled portions of @deepseek-ai/dsh-tools, @deepseek-ai/dsh-util-values, and HarnessError
 * from @deepseek-ai/dsh-llm: Copyright (c) 2026 DeepSeek, MIT. See vendor/dsh-tools/LICENSE and NOTICE.
 */
import { createRequire as __mmCreateRequire } from 'node:module'; const require = __mmCreateRequire(import.meta.url);

// src/components/mcp-stdio-bridge.mjs
import { spawn, execFile } from "node:child_process";
import { createInterface } from "node:readline";
var [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Missing MCP server command");
var child;
var closing = false;
var timer;
var forceTimer;
function stop() {
  if (closing) return;
  closing = true;
  if (!child) {
    process.exitCode = 0;
    process.stdin.destroy();
    return;
  }
  child.stdin.end();
  timer = setTimeout(() => {
    if (!child.pid) return;
    if (process.platform === "win32") execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 2e3 }, () => {
    });
    else {
      child.kill("SIGTERM");
      forceTimer = setTimeout(() => child.kill("SIGKILL"), 1e3);
      forceTimer.unref();
    }
  }, 1e3);
  timer.unref();
}
function start() {
  if (child) return child;
  const env = { ...process.env };
  const electron = env.DSH_WORK_COMPONENTS_MCP_CHILD_ELECTRON;
  delete env.DSH_WORK_COMPONENTS_MCP_CHILD_ELECTRON;
  if (electron) env.ELECTRON_RUN_AS_NODE = electron;
  else delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(command, args, { env, windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  child.stdout.pipe(process.stdout);
  child.stdin.on("error", () => {
  });
  child.once("error", (error) => {
    console.error("MCP server failed to start:", error.message);
    process.exitCode = 1;
    process.stdin.destroy();
  });
  child.once("exit", (code) => {
    clearTimeout(timer);
    clearTimeout(forceTimer);
    process.exitCode = code ?? 1;
    process.stdin.destroy();
  });
  return child;
}
createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", (line) => {
  if (closing) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    start().stdin.write(line + "\n");
    return;
  }
  if (message?.method === "server/discover" && message.id !== void 0) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "This gateway supports initialize-based MCP; server/discover is not supported" } }) + "\n");
    return;
  }
  start().stdin.write(line + "\n");
}).once("close", stop);
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
