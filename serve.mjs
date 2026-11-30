import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/manifest+json",
  ".png": "image/png",
};

createServer(async (request, response) => {
  const path = request.url.split("?")[0];
  const file = path === "/" ? "index.html" : path.slice(1);
  const type = types[extname(file)];

  if (!/^[\w.-]+$/.test(file) || !type) {
    response.writeHead(404).end("Not found");
    return;
  }

  try {
    const content = await readFile(new URL(`./${file}`, import.meta.url));
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(content);
  } catch (error) {
    const status = error.code === "ENOENT" ? 404 : 500;
    response.writeHead(status).end(status === 404 ? "Not found" : "Could not read page");
  }
}).listen(8000, "127.0.0.1", () => {
  console.log("Healthdesk is running at http://127.0.0.1:8000");
});

