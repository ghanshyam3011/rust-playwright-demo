import { expect, test } from "./fixtures";

test.describe("api", () => {
  test("products endpoint returns the catalogue", async ({ api }) => {
    const res = await api.get("/api/products");
    expect(res.ok()).toBeTruthy();
    expect((await res.json()).items).toHaveLength(120);
  });

  for (const category of ["books", "games", "toys"]) {
    test(`products endpoint filters by ${category}`, async ({ api }) => {
      const res = await api.get(`/api/products?category=${category}`);
      const { items } = await res.json();
      expect(items).toHaveLength(15);
      expect(items.every((p: { category: string }) => p.category === category)).toBe(true);
    });
  }

  test("adding a product increments the cart", async ({ api }) => {
    const res = await api.post("/api/cart", { data: { id: 3 } });
    expect(res.status()).toBe(201);
    expect(await res.json()).toEqual({ count: 1 });
  });

  test("adding an unknown product returns 404", async ({ api }) => {
    const res = await api.post("/api/cart", { data: { id: 9999 } });
    expect(res.status()).toBe(404);
  });

  test("anonymous requests are rejected", async ({ playwright, baseURL }) => {
    const anon = await playwright.request.newContext({ baseURL });
    expect((await anon.get("/api/products")).status()).toBe(401);
    await anon.dispose();
  });
});
