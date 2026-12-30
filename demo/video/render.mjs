/**
 * Makes webhid-wheel.mp4 from film.js. macOS only: Chrome draws the frames, Apple's encoder (encode.swift) writes the file.
 *   node demo/video/render.mjs             the whole video
 *   node demo/video/render.mjs 2,8.5,20    only these moments, as pictures
 */
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const stills = process.argv[2] ?? "";
const work = mkdtempSync(join(tmpdir(), "webhid-wheel-video-"));

const pages = stills ? [`?render=${stills}`] : [0, 1, 2, 3].map((part) => `?render&part=${part}`);

let finish;
let waiting = pages.length;
const finished = new Promise((resolve, reject) => (finish = { resolve, reject }));
const receive = {
  name: "receive-frames",
  configureServer(server) {
    server.middlewares.use("/video", async (req, res, next) => {
      if (req.method !== "POST") return next();
      const name = basename(req.url);
      if (name === "failed") {
        let why = "";
        for await (const chunk of req) why += chunk;
        finish.reject(new Error(why));
      } else if (name === "done") --waiting || finish.resolve();
      else {
        await pipeline(req, createWriteStream(join(work, name)));
        if (/^\d+00\.jpg$/.test(name)) console.log(`frame ${parseInt(name)}`);
      }
      res.end();
    });
  },
};
const server = await createServer({ configFile: join(here, "../vite.config.js"), plugins: [receive], server: { port: 5199, host: "127.0.0.1", hmr: false }, logLevel: "warn" });
await server.listen();
const browsers = pages.map((query, i) => {
  const browser = spawn(chrome, ["--headless=new", "--use-angle=metal", "--enable-gpu", "--mute-audio", "--no-first-run", "--window-size=1920,1080", `--user-data-dir=${join(work, `profile-${i}`)}`, `${server.resolvedUrls.local[0]}video/${query}`], { stdio: "ignore" });
  browser.on("error", finish.reject);
  browser.on("exit", (code, signal) => finish.reject(new Error(`Chrome ${i} closed early (${code ?? signal})`)));
  return browser;
});
try {
  await finished;
  if (stills) console.log(`Pictures are in ${work}`);
  else {
    // Apple's encoder leaves temporary copies beside its output, so not straight into the repository
    const made = join(work, "webhid-wheel.mp4");
    execFileSync("swift", ["-suppress-warnings", join(here, "encode.swift"), work, made], { stdio: "inherit" });
    copyFileSync(made, join(here, "webhid-wheel.mp4"));
  }
} finally {
  await Promise.all(
    browsers.map((browser) => {
      browser.removeAllListeners("exit");
      const closed = new Promise((done) => (browser.exitCode === null && browser.signalCode === null && browser.pid ? browser.once("exit", done) : done()));
      browser.kill();
      return closed;
    }),
  );
  await server.close();
  rmSync(stills ? join(work, "profile-0") : work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
