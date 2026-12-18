import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export function serve(
  folder: string,
  command: (action: string, input: any) => Promise<unknown>,
  port = 8787,
  approve?: () => Promise<boolean>,
) {
  const key = randomBytes(32).toString("hex");
  const types: Record<string, string> = {
    ".png": "image/png",
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "text/javascript",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
  };
  const files = new Map(
    readdirSync(folder)
      .filter((n) =>
        /^(kavir[.]png|index\.html|ui\.(css|js)|[\w.-]+\.woff2?)$/.test(n),
      )
      .map((n) => [n === "index.html" ? "/" : "/" + n, n]),
  );
  let host = "",
    pending = false;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const reject = () => {
      res.writeHead(403);
      res.end();
    };
    if (req.headers.host !== host) return reject();
    try {
      if (
        req.method === "POST" &&
        req.url === "/pair" &&
        req.headers.origin === "http://" + host &&
        req.headers["x-kavir-pair"] === "1" &&
        approve &&
        !pending
      ) {
        pending = true;
        try {
          if (!(await approve())) return reject();
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ key }));
          return;
        } finally {
          pending = false;
        }
      }
      const file = files.get(req.url || "");
      if (req.method === "GET" && file) {
        res.setHeader("Content-Type", types[path.extname(file)]);
        res.end(readFileSync(path.join(folder, file)));
        return;
      }
      if (
        req.method !== "POST" ||
        req.url !== "/command" ||
        req.headers.origin !== "http://" + host ||
        req.headers.authorization !== "Bearer " + key
      )
        return reject();
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        if (body.length > 4096) return reject();
      }
      const { action, input = {} } = JSON.parse(body);
      const result = await command(action, input);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result ?? {}));
    } catch {
      reject();
    }
  });
  return new Promise<{ server: typeof server; url: string }>(
    (resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string")
          return reject(Error("listen"));
        host = "127.0.0.1:" + address.port;
        resolve({ server, url: "http://" + host + "/#" + key });
      });
    },
  );
}
