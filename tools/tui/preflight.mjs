// Ensayo de una actualización: aplica las migraciones de la versión nueva sobre una COPIA
// de la base y devuelve las mediciones de antes y después. La base original no se toca.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COMMON_ENV, DATA_DIR, serverJs } from "../lib.mjs";
import { copyStore, measure } from "./state.mjs";

/** Corre el servidor de una versión contra un store: aplica las migraciones pendientes. */
export function runServer(version, storeDir) {
  const env = {
    ...process.env,
    ...COMMON_ENV,
    DOCS_MCP_STORE_PATH: storeDir,
    DOCS_MCP_CONFIG: path.join(DATA_DIR, "config.yaml"),
    DOCS_MCP_READ_ONLY: "false",
  };
  const out = execFileSync(process.execPath, [serverJs(version), "list"], {
    env,
    encoding: "utf8",
    timeout: 15 * 60_000,
  });
  return JSON.parse(out);
}

export function rehearsal(version) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gdocs-ensayo-"));
  try {
    copyStore(tmp);
    const before = measure(path.join(tmp, "documents.db"));
    let failure = null;
    try {
      runServer(version, tmp);
    } catch (e) {
      const stderr = e.stderr ? String(e.stderr) : "";
      failure = (stderr || e.message || String(e)).trim().split("\n").slice(-6).join("\n");
    }
    const after = failure ? before : measure(path.join(tmp, "documents.db"));
    return { before, after, failure };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
