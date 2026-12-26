import { build, context } from "esbuild";
import { spawn } from "node:child_process";
import { readdir, unlink } from "node:fs/promises";

const watch = process.argv.includes("--watch");
const client = {
  entryPoints: { app: "app/main.tsx" },
  outdir: "public",
  format: "esm",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  metafile: true,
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
  alias: { "#password": "./lib/password-node.ts" },
};
const password = {
  ...server,
  entryPoints: ["lib/password-thread.ts"],
  loader: { ".wasm": "binary" },
  outfile: "backend/password.mjs",
  minify: true,
};
if (watch) {
  const contexts = await Promise.all(
    [client, server, password].map((options) => context(options)),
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
  const [result] = await Promise.all([client, server, password].map((options) => build(options)));
  for (const name of await readdir("public/chunks")) {
    const file = "public/chunks/" + name;
    if (/^[\w-]+-[A-Z0-9]{8}\.js$/.test(name) && !result.metafile.outputs[file])
      await unlink(file);
  }
}
