import { type APIRequestContext, test as base, expect } from "@playwright/test";
import { CartPage } from "./pages/cart.page";
import { LoginPage } from "./pages/login.page";
import { ProductsPage } from "./pages/products.page";

type Fixtures = {
  /** Logs in through the API so every test gets its own session (and its own cart). */
  session: true;
  /** An API client with its own logged-in session. */
  api: APIRequestContext;
  loginPage: LoginPage;
  productsPage: ProductsPage;
  cartPage: CartPage;
};

const CREDENTIALS = { username: "demo", password: "demo123" };

export const test = base.extend<Fixtures>({
  session: async ({ context }, use) => {
    const res = await context.request.post("/api/login", { data: CREDENTIALS });
    expect(res.ok()).toBeTruthy();
    await use(true);
  },
  api: async ({ playwright, baseURL }, use) => {
    const api = await playwright.request.newContext({ baseURL });
    expect((await api.post("/api/login", { data: CREDENTIALS })).ok()).toBeTruthy();
    await use(api);
    await api.dispose();
  },
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  productsPage: async ({ page, session }, use) => {
    void session;
    await use(new ProductsPage(page));
  },
  cartPage: async ({ page, session }, use) => {
    void session;
    await use(new CartPage(page));
  },
});

export { expect };
