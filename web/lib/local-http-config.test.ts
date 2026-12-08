import assert from "node:assert/strict";
import test from "node:test";

test("local HTTP serves assets without weakening the default HTTPS policy", async () => {
  const previous = process.env.BROWSERARENA_LOCAL_HTTP;
  try {
    for (const local of [false, true]) {
      process.env.BROWSERARENA_LOCAL_HTTP = local ? "1" : "0";
      const { default: config } = await import(new URL(`../next.config.ts?localHttp=${local}`, import.meta.url).href);
      const headers = (await config.headers())[0].headers as { key: string; value: string }[];
      assert.equal(headers.find(header => header.key === "Content-Security-Policy")!.value.includes("upgrade-insecure-requests"), !local);
      assert.equal(headers.some(header => header.key === "Strict-Transport-Security"), !local);
      assert.equal(headers.find(header => header.key === "X-Content-Type-Options")!.value, "nosniff");
    }
  } finally {
    if (previous === undefined) delete process.env.BROWSERARENA_LOCAL_HTTP;
    else process.env.BROWSERARENA_LOCAL_HTTP = previous;
  }
});
