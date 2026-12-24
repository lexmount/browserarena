import assert from "node:assert/strict";
import test from "node:test";
import { getRequiredEnvVarsForProvider, resolveProvider } from "./index.js";
import { SessionCreationError } from "../types.js";

test("Solari creates ordinary and country-targeted sessions and releases the original ids privately", async t => {
  const old = process.env.SOLARI_API_KEY;
  process.env.SOLARI_API_KEY = "test-key";
  t.after(() => { if (old === undefined) delete process.env.SOLARI_API_KEY; else process.env.SOLARI_API_KEY = old; });
  const provider = resolveProvider("solari");
  assert.deepEqual(getRequiredEnvVarsForProvider("solari"), ["SOLARI_API_KEY"]);
  const calls: RequestInit[] = [];
  const released: string[] = [];
  let response = { sessionId: "private/id", cdpEndpoint: "wss://api.getsolari.com/socket" };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal((init.headers as Record<string, string>).Authorization, "Bearer test-key");
    if (init.method === "DELETE") {
      released.push(url);
      return new Response(null, { status: 204 });
    }
    calls.push(init);
    return Response.json(response, { status: calls.length === 4 ? 402 : 201 });
  });
  const ordinary = await provider.create();
  assert.notEqual(ordinary.id, response.sessionId);
  assert.equal(ordinary.cdpUrl, response.cdpEndpoint);
  assert.deepEqual(JSON.parse(String(calls[0].body)), {});
  await provider.release(ordinary.id);
  const proxy = await provider.create({ proxyCountry: "JP" });
  assert.deepEqual(JSON.parse(String(calls[1].body)), { stealth: true, proxy: { tier: "residential", country: "jp" } });
  await provider.release(proxy.id);
  response = { ...response, cdpEndpoint: "" };
  await assert.rejects(provider.create(), SessionCreationError);
  assert.deepEqual(released, Array(3).fill("https://api.getsolari.com/sessions/private%2Fid"));
  await assert.rejects(provider.create(), { message: "Solari POST HTTP 402" });
  assert.equal(calls.length, 4);
});
