import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { extname, join, sep } from "node:path";
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".srt": "text/plain",
  ".txt": "text/plain",
  ".mp3": "audio/mpeg",
};
export async function serve(directory) {
  const root = await realpath(directory);
  await readFile(join(root, "index.html"));
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET") throw Error();
      const pathname = new URL(req.url, "http://127.0.0.1").pathname;
      const file = await realpath(
        join(root, decodeURIComponent(pathname === "/" ? "/index.html" : pathname)),
      );
      if (!file.startsWith(root + sep) || !types[extname(file)]) throw Error();
      const data = await readFile(file);
      const headers = { "Content-Type": types[extname(file)], "Accept-Ranges": "bytes" };
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      if (!range) return res.writeHead(200, headers).end(data);
      const start = Number(range[1]);
      const end = Math.min(Number(range[2] || data.length - 1), data.length - 1);
      if (start > end) return res.writeHead(416).end();
      res
        .writeHead(206, {
          ...headers,
          "Content-Length": end - start + 1,
          "Content-Range": "bytes " + start + "-" + end + "/" + data.length,
        })
        .end(data.subarray(start, end + 1));
    } catch {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { origin: `http://127.0.0.1:${server.address().port}`, server };
}
