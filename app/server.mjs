// Tiny zero-dependency demo app: login -> products -> cart.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const PORT = Number(process.env.PORT || 4173);
const CATEGORIES = ["books", "games", "garden", "kitchen", "laptops", "phones", "shoes", "toys"];
const PRODUCTS = Array.from({ length: 120 }, (_, i) => ({
  id: i + 1,
  name: `Product ${String(i + 1).padStart(3, "0")}`,
  category: CATEGORIES[i % CATEGORIES.length],
  price: 5 + ((i * 7) % 95),
}));
const carts = new Map(); // token -> Set(productId)
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

const json = (res, code, body, headers = {}) => {
  res.writeHead(code, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const readBody = async (req) => {
  let data = "";
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
};
const tokenOf = (req) => /session=([\w-]+)/.exec(req.headers.cookie || "")?.[1];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/api/login" && req.method === "POST") {
      const { username, password } = await readBody(req);
      if (username !== "demo" || password !== "demo123") {
        return json(res, 401, { error: "Invalid credentials" });
      }
      const token = `t-${Math.random().toString(36).slice(2)}`;
      carts.set(token, new Set());
      return json(res, 200, { ok: true }, { "set-cookie": `session=${token}; Path=/; HttpOnly` });
    }

    if (url.pathname.startsWith("/api/")) {
      const token = tokenOf(req);
      if (!token || !carts.has(token)) return json(res, 401, { error: "Not authenticated" });
      const cart = carts.get(token);
      await delay(25); // simulate backend latency

      if (url.pathname === "/api/products") {
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const category = url.searchParams.get("category") || "";
        const items = PRODUCTS.filter(
          (p) => (!category || p.category === category) && p.name.toLowerCase().includes(q),
        );
        return json(res, 200, { items });
      }
      if (url.pathname === "/api/cart" && req.method === "GET") {
        return json(res, 200, { items: PRODUCTS.filter((p) => cart.has(p.id)) });
      }
      if (url.pathname === "/api/cart" && req.method === "POST") {
        const { id } = await readBody(req);
        if (!PRODUCTS.some((p) => p.id === id)) return json(res, 404, { error: "No such product" });
        cart.add(id);
        return json(res, 201, { count: cart.size });
      }
      if (url.pathname === "/api/cart" && req.method === "DELETE") {
        cart.delete(Number(url.searchParams.get("id")));
        return json(res, 200, { count: cart.size });
      }
      return json(res, 404, { error: "Not found" });
    }

    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    const path = normalize(join(PUBLIC, file));
    if (!path.startsWith(PUBLIC)) return json(res, 403, { error: "Forbidden" });
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "text/plain" });
    res.end(body);
  } catch (err) {
    if (err.code === "ENOENT") return json(res, 404, { error: "Not found" });
    json(res, 500, { error: String(err) });
  }
}).listen(PORT, () => console.log(`demo app on http://localhost:${PORT}`));
