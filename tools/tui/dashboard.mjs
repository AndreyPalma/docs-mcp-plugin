// Dashboard web de administración: levanta el servidor HTTP en :6280, abre la pestaña
// y espera la confirmación para cerrar el proceso.
import { spawn, spawnSync } from "node:child_process";
import { ADMIN_URL, ROOT, adminEnv, serverJs } from "../lib.mjs";
import { adminOpen, compiledVersion } from "./state.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function killTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
  } else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
}

/** Abre una URL: primero gentle-open (Gentle Shell); si no está, el navegador del sistema. */
function openBrowser(url) {
  const gentle = spawnSync("gentle-open", [url], { stdio: "ignore" });
  if (gentle.status === 0) return;
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
  } catch {}
}

async function waitForAdmin(ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await adminOpen()) return true;
    await sleep(400);
  }
  return false;
}

export async function dashboard(ask) {
  if (await adminOpen()) {
    openBrowser(ADMIN_URL);
    console.log(`  Ya hay una administración abierta en ${ADMIN_URL}: la abrí en el navegador.`);
    await ask("  Enter para volver al menú… ");
    return;
  }
  const version = compiledVersion();
  if (!version) {
    console.log("  No hay una versión compilada en server/.");
    await ask("  Enter para volver al menú… ");
    return;
  }
  const child = spawn(
    process.execPath,
    [serverJs(version), "server", "--protocol", "http", "--host", "127.0.0.1", "--port", "6280", "--resume"],
    { env: adminEnv(), stdio: ["ignore", "ignore", "pipe"], cwd: ROOT },
  );
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += String(d);
  });

  const ready = await waitForAdmin(30_000);
  if (!ready) {
    killTree(child.pid);
    console.log("  No pude levantar la administración.");
    if (stderr.trim()) console.log("    " + stderr.trim().split("\n").slice(-5).join("\n    "));
    await ask("  Enter para volver al menú… ");
    return;
  }

  openBrowser(ADMIN_URL);
  console.log(`\n  Dashboard abierto en ${ADMIN_URL}`);
  console.log("  Cuando termines de administrar, presioná Enter acá para cerrar el proceso y volver al menú.\n");
  await ask("  ▸ ");
  killTree(child.pid);
  console.log("  Dashboard cerrado.");
}
