import { spawn } from "node:child_process";
import { once } from "node:events";
import { serve } from "../tests/serve-build.mjs";

const [dist = "dist", reference] = process.argv.slice(2);
async function run(name, args = [], env = {}) {
  const test = spawn(process.execPath, ["tests/" + name + ".mjs", ...args], {
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  const [status] = await once(test, "exit");
  if (status !== 0) throw new Error("Browser check failed: " + name);
}
const { server, origin } = await serve(dist);
try {
  await run("tab-progress-browser");
  await run("dialog-return-browser", [origin]);
  await run("image-recovery-browser", [dist]);
  await run("first-frame-browser", [dist]);
  await run("delivery-browser", [dist]);
  await run("offline-reader-browser", [dist]);
  await run("water-light-browser", [dist]);
  await run("clock-tap-browser", [dist]);
  await run("completion-browser", [dist]);
  await run("browser-compat", [dist]);
  await run("mailbox-browser", [dist]);
  await run("receipt-layout-browser", [dist]);
  await run("episode-summary-browser", [dist]);
  await run("history-import-browser", [dist]);
  await run("instructions-browser", [dist]);
  await run("reader-browser", [], { READER_URL: origin });
  await run("accessibility-journey", [], { A11Y_URL: origin });
} finally {
  server.close();
}
for (const name of ["period", "sound", "secondary"]) await run(name + "-browser");
await run("view-browser", reference ? [dist, reference] : [dist]);
