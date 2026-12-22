// Se compila dentro de server.js: el MCP termina cuando VS Code cierra la
// conexión, para no dejar procesos huérfanos.
if (process.argv[2] === "mcp") {
  process.stdin.once("end", () => setTimeout(() => process.exit(0), 1000));
}
