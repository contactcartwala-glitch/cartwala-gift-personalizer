// Configure the same Morgan instance used by the pinned React Router server.
const { createRequire } = require("node:module");
const serverRequire = createRequire(require.resolve("@react-router/serve/package.json"));
const morgan = serverRequire("morgan");

const knownPaths = new Set([
  "/", "/app", "/app/print-files", "/app/print-download", "/app/print-asset",
  "/app/spiral-signing-tools", "/app/spiral-signing-check", "/auth/login",
]);
const methods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

morgan.format("tiny", (_tokens, req, res) => {
  const pathname = (req.originalUrl || req.url || "").split("?", 1)[0];
  const path = knownPaths.has(pathname) ? pathname : "[other]";
  const method = methods.has(req.method) ? req.method : "[other]";
  return [method, path, res.statusCode].join(" ");
});
