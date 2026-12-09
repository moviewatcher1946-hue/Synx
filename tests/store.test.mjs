// Run: node tests/store.test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import assert from "node:assert";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "synx-")); const file = path.join(dir, "accounts.json");
Object.assign(process.env, {SESSION_SECRET:"s", APP_PASSWORD:"p", DATA_FILE:file, TOKEN_ENCRYPTION_KEY:"k1"});
const store = await import("../server/services/store.js");

// round trip + tamper detection
const t = "1//refresh-token-abc";
const e = store.encrypt(t);
assert.notEqual(e, t); assert.ok(e.startsWith("v1.")); assert.equal(store.decrypt(e), t);
assert.notEqual(store.encrypt(t), e, "fresh IV each time");
assert.throws(() => store.decrypt(e.slice(0, -2) + "AA"), "tampered ciphertext is rejected");
console.log("ok: tokens encrypt, decrypt and reject tampering");

// the file on disk never contains the plaintext token
await store.upsert("me@example.com", t);
const disk = fs.readFileSync(file, "utf8");
assert.ok(!disk.includes(t), "plaintext token found on disk"); assert.ok(disk.includes('"rt":"v1.'));
assert.equal((await store.get((await store.list())[0].k)).refreshToken, t);
console.log("ok: accounts.json holds only the encrypted token");

// an old plaintext file is upgraded on first read
fs.writeFileSync(file, JSON.stringify([{k:"a1", n:"old", c:"#fff", email:"old@example.com", refreshToken:"plain-old"}]));
const fresh = await import("../server/services/store.js?upgrade");
assert.equal((await fresh.list())[0].refreshToken, "plain-old");
assert.ok(!fs.readFileSync(file, "utf8").includes("plain-old"), "legacy token still plaintext on disk");
console.log("ok: legacy plaintext file is upgraded to encrypted");
console.log("all store tests passed");
