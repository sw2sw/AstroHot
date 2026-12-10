import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const web = fileURLToPath(new URL("../", import.meta.url));
const read = (name) => readFileSync(path.join(web, name), "utf8");
const helperPath = path.join(web, "app/lib/science-topics.ts");
const helper = async () => {
  assert.ok(existsSync(helperPath), "shared science topics resolver must exist");
  return import(helperPath);
};

function withEnv(value, fn) {
  const had = "SCIENCE_TOPICS_URL" in process.env;
  const old = process.env.SCIENCE_TOPICS_URL;
  if (value === undefined) delete process.env.SCIENCE_TOPICS_URL; else process.env.SCIENCE_TOPICS_URL = value;
  return Promise.resolve().then(fn).finally(() => {
    if (had) process.env.SCIENCE_TOPICS_URL = old; else delete process.env.SCIENCE_TOPICS_URL;
  });
}

for (const [input, expected] of [
  [undefined, null],
  ["", null],
  ["   ", null],
  ["not a url", null],
  ["ftp://example.com/", null],
  ["javascript:alert(1)", null],
  ["//topics.example.com/", null],
  ["/topics/", null],
  ["https://reader:example@topics.example.com/", null],
  ["http://example.com/", "http://example.com/"],
  ["https://topics.example.com/topics/", "https://topics.example.com/topics/"],
  ["http://192.0.2.10:8105/", "http://192.0.2.10:8105/"],
  ["  http://example.com/  ", "http://example.com/"],
]) {
  test(`resolver: ${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, async () => {
    const { scienceTopicsUrl } = await helper();
    await withEnv(input, () => assert.equal(scienceTopicsUrl(), expected));
  });
}

test("configured value is documented in .env.example", () => {
  const envExample = read("../../.env.example");
  assert.match(envExample, /SCIENCE_TOPICS_URL=/);
});

// Execute the actual root loader body without importing React/React Router/API dependencies.
async function runLoader(configured, fail = false) {
  const { scienceTopicsUrl } = await helper();
  const root = read("app/root.tsx");
  const match = root.match(/export async function loader\([\s\S]*?\n}\n/);
  assert.ok(match, "root loader must exist");
  const code = stripTypeScriptTypes(match[0].replace(/^export /, ""));
  const calls = [];
  const apiGet = async (...args) => {
    calls.push(args);
    if (fail) throw new Error("test API unavailable");
    return { changelogVersion: "2026-12-01", untouchedMeta: "preserve me" };
  };
  const loader = new Function("apiGet", "scienceTopicsUrl", `${code}; return loader;`)(apiGet, scienceTopicsUrl);
  return withEnv(configured, async () => {
    const request = new Request("http://localhost:3000/more", { headers: { "x-forwarded-host": "evil.example" } });
    const result = await loader({ request });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "/api/site/meta");
    assert.equal(calls[0][1].signal, request.signal);
    return result;
  });
}

for (const [configured, expected] of [
  ["http://topics.example.com/", "http://topics.example.com/"],
  [undefined, null],
]) {
  for (const fail of [false, true]) {
    test(`root loader configured=${JSON.stringify(configured)}: API ${fail ? "failure" : "success"} supplies SSR href`, async () => {
      const result = await runLoader(configured, fail);
      assert.equal(result.scienceTopicsUrl, expected);
      assert.equal(result.changelogVersion, fail ? null : "2026-12-01");
      if (!fail) assert.equal(result.untouchedMeta, "preserve me");
    });
  }
}

test("unconfigured entries keep the in-site /nobel route and document-navigation flags", () => {
  const nav = read("app/components/shell/nav.ts");
  const side = read("app/components/shell/Sidebar.tsx");
  const more = read("app/routes/more.tsx");
  for (const src of [nav, more]) {
    assert.match(src, /to: "\/nobel", label: "科学专题"[^\n]*scienceTopics: true[^\n]*reloadDocument: true/);
    assert.doesNotMatch(src, /诺贝尔奖 2026/);
  }
  assert.match(side, /useRouteLoaderData<typeof rootLoader>\("root"\)/);
  assert.match(side, /to=\{item.scienceTopics \? root\?\.scienceTopicsUrl \?\? item.to : item.to\}/);
  assert.match(side, /reloadDocument=\{item.reloadDocument\}/);
  assert.match(more, /row=\{r.scienceTopics \? \{ \.\.\.r, to: root\?\.scienceTopicsUrl \?\? r.to } : r\}/);
});

test("resolver ignores forwarded headers and request host by design", async () => {
  const source = read("app/lib/science-topics.ts");
  assert.doesNotMatch(source, /x-forwarded|requestUrl\.hostname|new URL\(requestUrl\)/i);
});
