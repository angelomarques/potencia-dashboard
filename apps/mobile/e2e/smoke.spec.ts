import { test } from "@playwright/test";

test.skip(true, "no web surface yet — Android app uses Expo Go / native runtime");

test("placeholder", async () => {
  // Playwright is installed for CI parity. Drive native flows with Expo.
});
