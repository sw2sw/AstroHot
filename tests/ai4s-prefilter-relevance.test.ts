import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { normalizeAi4sPass, validateAi4sPass } from "../packages/backend/src/editorial/ai4s-relevance.ts";
import { relevanceCases } from "./fixtures/ai4s/relevance.ts";

for (const c of relevanceCases) test(c.title, () => {
  assert.equal(validateAi4sPass(c.evidence, c.body), c.expected);
});
const good = relevanceCases[0];
test("missing, malformed and fabricated evidence cannot authorize AI4S", () => {
  for (const e of [undefined, null, {}, { ...good.evidence, quote: "Invented neural solver result" },
    { ...good.evidence, aiMethod: "nonexistent method" }, { ...good.evidence, researchTask: "nonexistent task" }]) {
    assert.equal(validateAi4sPass(e, good.body), "UNKNOWN");
  }
});
test("composite is held even if the model claims the title aligns", () => {
  assert.equal(validateAi4sPass({ ...good.evidence, scope: "composite" }, good.body), "UNKNOWN");
  assert.equal(validateAi4sPass({ ...good.evidence, scope: "composite", titleAligned: false }, good.body), "UNKNOWN");
});
test("whitespace normalization is not a keyword classifier", () => {
  assert.equal(validateAi4sPass(good.evidence, good.body.replaceAll(" ", "\n ")), "PASS");
});
test("both prefilters use identical AI4S editorial criteria", () => {
  const prompt = (name: string) => readFileSync(new URL(`../industry/prompts/${name}.md`, import.meta.url), "utf8");
  const criteria = (s: string, start: number) => s.slice(s.indexOf("PASS：", start), s.indexOf("\n\n", s.indexOf("PASS：", start)));
  const shared = prompt("shared-prefilter");
  assert.equal(criteria(shared, shared.indexOf("【ai4s】")), criteria(prompt("ai4s-prefilter"), 0));
});

test("unique source span tolerates only the quote's initial ASCII case", () => {
  const quote = "The team used NeuralNet to measure BRCA1 expression.";
  const source = "the team used NeuralNet to measure BRCA1 expression.";
  const e = { ...good.evidence, quote, aiMethod: "NeuralNet", researchTask: "BRCA1 expression" };
  assert.equal(validateAi4sPass(e, `Results: ${source}`), "PASS");
});

// All examples below are synthetic. Method/model/gene spelling is intentionally case-sensitive.
const caseQuote = "The team used NeuralNet to measure BRCA1 expression.";
const sourceQuote = "the team used NeuralNet to measure BRCA1 expression.";
const caseEvidence = { ...good.evidence, quote: caseQuote, aiMethod: "NeuralNet", researchTask: "BRCA1 expression" };
for (const [title, quote, source] of [
  ["upper-to-lower initial", caseQuote, sourceQuote],
  ["lower-to-upper initial", sourceQuote, caseQuote],
  ["initial fallback with existing whitespace normalization", caseQuote.replaceAll(" ", "\n\t"), sourceQuote.replaceAll(" ", "  \n")],
] as const) test(title, () => {
  const evidence = Object.freeze({ ...caseEvidence, quote });
  const out = normalizeAi4sPass(evidence, `Results: ${source}`);
  assert.equal(out.result, "PASS");
  assert.equal(out.evidence, evidence, "preserve the original evidence object");
  assert.equal((out.evidence as typeof evidence).quote, quote);
  assert.deepEqual(out.normalization, { reason: "initial-ascii-case-restored", quote: source.replace(/\s+/g, " ") });
});

for (const [title, quote, source] of [
  ["exact quote", caseQuote, caseQuote],
  ["repeated exact spans retain legacy PASS", caseQuote, `${caseQuote} ${caseQuote}`],
  ["exact takes priority over repeated opposite-case spans", caseQuote, `${sourceQuote} ${caseQuote} ${sourceQuote}`],
  ["exact with whitespace normalization", caseQuote.replaceAll(" ", "\n"), caseQuote],
] as const) test(title, () => {
  const evidence = { ...caseEvidence, quote };
  assert.deepEqual(normalizeAi4sPass(evidence, source), { result: "PASS", evidence, normalization: null });
});

for (const [title, quote, source] of [
  ["non-initial word case", caseQuote.replace("team", "Team"), sourceQuote],
  ["internal model case", caseQuote.replace("NeuralNet", "Neuralnet"), sourceQuote],
  ["internal gene case", caseQuote.replace("BRCA1", "Brca1"), sourceQuote],
  ["punctuation changes", caseQuote.replace(".", "!"), sourceQuote],
  ["non-ASCII initial", "Équipe used NeuralNet to measure BRCA1 expression.", "équipe used NeuralNet to measure BRCA1 expression."],
  ["punctuation-led quote", `\"${caseQuote}\"`, `\"${sourceQuote}\"`],
  ["repeated fallback is ambiguous", caseQuote, `${sourceQuote} ${sourceQuote}`],
  ["normalized repeated fallback is ambiguous", caseQuote, `${sourceQuote}\n${sourceQuote.replaceAll(" ", "\t")}`],
  ["overlapping repeated fallback is ambiguous", "Aa", "aaa"],
] as const) test(`reject ${title}`, () => {
  const evidence = { ...caseEvidence, quote };
  assert.deepEqual(normalizeAi4sPass(evidence, source), { result: "UNKNOWN", evidence, normalization: null });
});

for (const [title, patch] of [
  ["missing method", { aiMethod: "" }],
  ["missing task", { researchTask: "" }],
  ["fabricated method", { aiMethod: "OtherNet" }],
  ["fabricated task", { researchTask: "protein folding" }],
  ["method internal case", { aiMethod: "Neuralnet" }],
  ["task internal case", { researchTask: "Brca1 expression" }],
  ["method only matches model quote initial", { aiMethod: "The team" }],
  ["task only matches model quote initial", { researchTask: "The team" }],
] as const) test(`fallback does not bypass ${title}`, () => {
  assert.equal(validateAi4sPass({ ...caseEvidence, ...patch }, sourceQuote), "UNKNOWN");
});

test("source spelling, not the model's initial, grounds method and task", () => {
  assert.equal(validateAi4sPass({ ...caseEvidence, aiMethod: "the team", researchTask: "the team" }, sourceQuote), "PASS");
  // An exact occurrence does not trigger a fallback to rescue a failing method/task.
  assert.equal(validateAi4sPass({ ...caseEvidence, aiMethod: "the team" }, `${caseQuote} ${sourceQuote}`), "UNKNOWN");
});

for (const [patch, expected] of [
  [{ kind: "none" }, "BLOCK"], [{ role: "incidental" }, "BLOCK"],
  [{ role: "prospective" }, "BLOCK"], [{ role: "none" }, "BLOCK"],
  [{ titleAligned: false }, "BLOCK"], [{ scope: "composite" }, "UNKNOWN"],
  [{ scope: "unknown" }, "UNKNOWN"], [{ role: "PRIMARY" }, "UNKNOWN"],
  [{ kind: "invented" }, "UNKNOWN"], [{ scope: "SINGLE" }, "UNKNOWN"],
  [{ scope: "composite", titleAligned: false }, "UNKNOWN"],
] as const) test(`initial fallback retains structural gate ${JSON.stringify(patch)}`, () => {
  const evidence = { ...caseEvidence, ...patch };
  assert.deepEqual(normalizeAi4sPass(evidence, sourceQuote), { result: expected, evidence, normalization: null });
});
