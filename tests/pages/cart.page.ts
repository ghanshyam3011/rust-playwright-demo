import type { Page } from "@playwright/test";

export class CartPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/cart.html");
  }

  get items() {
    return this.page.locator("#items li");
  }

  get total() {
    return this.page.locator("#total");
  }

  async remove(productName: string) {
    await this.items
      .filter({ hasText: productName })
      .getByRole("button", { name: "Remove" })
      .click();
  }
}
