import { expect, test } from "./fixtures";

test.describe("login", () => {
  test("valid credentials land on the products page", async ({ page, loginPage }) => {
    await loginPage.goto();
    await loginPage.login("demo", "demo123");
    await expect(page).toHaveURL(/products\.html/);
    await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  });

  const badLogins = [
    { name: "wrong password", user: "demo", pass: "nope" },
    { name: "unknown user", user: "ghost", pass: "demo123" },
    { name: "empty username", user: "", pass: "demo123" },
    { name: "empty password", user: "demo", pass: "" },
    { name: "both empty", user: "", pass: "" },
  ];

  for (const { name, user, pass } of badLogins) {
    test(`rejects ${name}`, async ({ page, loginPage }) => {
      await loginPage.goto();
      await loginPage.login(user, pass);
      await expect(loginPage.error).toHaveText("Invalid credentials");
      await expect(page).not.toHaveURL(/products\.html/);
    });
  }
});
