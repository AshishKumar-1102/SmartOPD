import { build, context } from "esbuild";
import { spawn } from "node:child_process";

const watch = process.argv.includes("--watch");
const client = {
  entryPoints: ["app/main.tsx"],
  outfile: "public/app.js",
  bundle: true,
  jsx: "automatic",
  loader: { ".woff2": "file" },
  external: ["/inter.woff2", "/lora.woff", "/favicon.svg"],
  minify: !watch,
  define: { "process.env.NODE_ENV": watch ? '"development"' : '"production"' },
  target: ["es2021"],
  logLevel: "info",
};
const server = {
  entryPoints: ["lib/clinic.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "backend/clinic.mjs",
};
if (watch) {
  const contexts = await Promise.all(
    [client, server].map((options) => context(options)),
  );
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.watch()));
  const child = spawn(process.execPath, ["--watch", "server.mjs"], {
    stdio: "inherit",
  });
  process.on("SIGINT", () => {
    child.kill();
    process.exit();
  });
} else {
  await Promise.all([client, server].map((options) => build(options)));
}
