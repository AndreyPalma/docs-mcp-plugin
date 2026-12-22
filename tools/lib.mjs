// Utilidades de quien mantiene el plugin. Los compañeros no ejecutan nada de tools/.
import fs from "node:fs";
import path from "node:path";

export const PKG = "@arabold/docs-mcp-server";
export const ROOT = path.join(import.meta.dirname, "..");
export const SERVER_DIR = path.join(ROOT, "server");
export const DATA_DIR = path.join(ROOT, "data");
export const STORE = path.join(DATA_DIR, "store"); // base editable, no se sube a Git
export const ADMIN_URL = "http://127.0.0.1:6280";

/** Versión compilada en server/<versión>. */
export function currentVersion() {
  const found = fs.existsSync(SERVER_DIR)
    ? fs.readdirSync(SERVER_DIR).filter((n) => fs.existsSync(path.join(SERVER_DIR, n, "dist", "server.js")))
    : [];
  if (found.length !== 1) {
    throw new Error(`Se esperaba una sola versión en server/ y hay ${found.length}: ${found.join(", ")}`);
  }
  return found[0];
}

export const serverJs = (version) => path.join(SERVER_DIR, version, "dist", "server.js");

export const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

/** Variables comunes a la administración y al MCP de los compañeros. */
export const COMMON_ENV = {
  DOCS_MCP_TELEMETRY: "false",
  OPENAI_API_KEY: "", // solo full-text: sin clave no sale texto a OpenAI
  NODE_USE_SYSTEM_CA: "1", // certificados corporativos de Windows
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1", // usa Edge en vez de bajar Chromium
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: EDGE,
};

export function adminEnv() {
  const env = {
    ...process.env,
    ...COMMON_ENV,
    DOCS_MCP_STORE_PATH: STORE,
    DOCS_MCP_CONFIG: path.join(DATA_DIR, "config.yaml"),
    DOCS_MCP_READ_ONLY: "false",
  };
  if (!fs.existsSync(EDGE)) delete env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  return env;
}

/** Ruta de npm-cli.js: npm.cmd no se puede lanzar sin shell en Windows. */
export function npmCli() {
  const nodeDir = path.dirname(process.execPath);
  const cli = [
    path.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
    path.join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ].find((p) => fs.existsSync(p));
  if (!cli) throw new Error(`No encontré npm junto a ${process.execPath}`);
  return cli;
}

export const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);
