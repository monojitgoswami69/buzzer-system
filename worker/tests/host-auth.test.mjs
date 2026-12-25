import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createSign, generateKeyPairSync } from "node:crypto";
import { verifyHost } from "../src/index.ts";

const issuer = "https://team.example.cloudflareaccess.com";
const audience = "test-audience-tag";
const now = Math.floor(Date.now() / 1000);
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001,
});
const publicJwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "fixture-key",
  alg: "RS256",
  use: "sig",
};
const originalFetch = globalThis.fetch;

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signedToken(claims) {
  const header = base64url(
    JSON.stringify({ alg: "RS256", kid: "fixture-key", typ: "JWT" }),
  );
  const payload = base64url(JSON.stringify(claims));
  const body = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(body);
  signer.end();
  return `${body}.${signer.sign(privateKey).toString("base64url")}`;
}

function claims(overrides = {}) {
  return {
    iss: issuer,
    aud: audience,
    exp: now + 300,
    nbf: now - 1,
    email: "host@example.com",
    ...overrides,
  };
}

function request(token) {
  return new Request("https://buzzer.example/api/host/rooms/demo/roster", {
    headers: { "Cf-Access-Jwt-Assertion": token },
  });
}

const env = {
  ACCESS_ISSUER: `${issuer}/`,
  ACCESS_AUDIENCE: audience,
  HOST_EMAIL_ALLOWLIST: "host@example.com, cohost@example.com",
  ALLOW_LOCALHOST_HOST: "false",
  WINDOW_MS: "2000",
};

before(() => {
  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${issuer}/cdn-cgi/access/certs`);
    return new Response(JSON.stringify({ keys: [publicJwk] }), {
      headers: { "content-type": "application/json" },
    });
  };
});

after(() => {
  globalThis.fetch = originalFetch;
});

test("accepts a correctly signed, allowlisted, unexpired Access JWT", async () => {
  const result = await verifyHost(request(signedToken(claims())), env);
  assert.deepEqual(result, { email: "host@example.com", expires: now + 300 });
});

test("rejects expired JWTs", async () => {
  const result = await verifyHost(
    request(signedToken(claims({ exp: now - 1 }))),
    env,
  );
  assert.equal(result, null);
});

test("rejects an incorrect audience", async () => {
  const result = await verifyHost(
    request(signedToken(claims({ aud: "wrong-audience" }))),
    env,
  );
  assert.equal(result, null);
});

test("rejects a valid token for an email outside the allowlist", async () => {
  const result = await verifyHost(
    request(signedToken(claims({ email: "intruder@example.com" }))),
    env,
  );
  assert.equal(result, null);
});

test("fails closed when host auth is unconfigured", async () => {
  const result = await verifyHost(request(signedToken(claims())), {
    ...env,
    ACCESS_ISSUER: "",
    ACCESS_AUDIENCE: "",
    HOST_EMAIL_ALLOWLIST: "",
  });
  assert.equal(result, null);
});
