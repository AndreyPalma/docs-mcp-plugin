// Abre la web de administración sobre data/store.
//   node tools/admin.mjs     (Ctrl+C para cerrar)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { ADMIN_URL, STORE, adminEnv, currentVersion, serverJs } from "./lib.mjs";

fs.mkdirSync(STORE, { recursive: true });
const { hostname, port } = new URL(ADMIN_URL);
console.log(`Administración: http://localhost:${port}\nBase: ${STORE}\nAl terminar: Ctrl+C y luego node tools/publish.mjs\n`);
const server = spawn(
  process.execPath,
  [serverJs(currentVersion()), "server", "--protocol", "http", "--host", hostname, "--port", port, "--resume"],
  { stdio: "inherit", env: adminEnv() },
);
process.on("SIGINT", () => {}); // el servidor recibe el mismo Ctrl+C y cierra ordenado
server.once("exit", (code) => process.exit(code ?? 0));
