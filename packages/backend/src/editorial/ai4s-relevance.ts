import { z } from "zod";
import { collapseWhitespace } from "../lib/text.ts";

/** Same-request evidence, not a second classifier or a vocabulary of AI keywords. */
export const Ai4sRelevanceSchema = z.object({
  kind: z.enum(["research", "research-tool", "research-support", "none"]),
  role: z.enum(["primary", "incidental", "prospective", "none"]),
  scope: z.enum(["single", "composite", "unknown"]),
  titleAligned: z.boolean(),
  quote: z.string().trim().min(1).max(600),
  aiMethod: z.string().trim().min(1).max(100),
  researchTask: z.string().trim().min(1).max(160),
});

export interface Ai4sQuoteNormalization {
  reason: "initial-ascii-case-restored";
  /** Source span after the existing whitespace normalization; original evidence stays untouched. */
  quote: string;
}

/** Missing/invalid grounding is unknown, never a fabricated negative. Explicit non-primary is BLOCK.
 * Composite copy has no per-column title/summary contract yet: conservatively hold it.
 * Semantic role/method identification remains the prefilter model's responsibility.
 */
export function normalizeAi4sPass(evidence: unknown, material: string): {
  result: "PASS" | "BLOCK" | "UNKNOWN";
  evidence: unknown;
  normalization: Ai4sQuoteNormalization | null;
} {
  const finish = (result: "PASS" | "BLOCK" | "UNKNOWN", normalization: Ai4sQuoteNormalization | null = null) =>
    ({ result, evidence, normalization });
  const parsed = Ai4sRelevanceSchema.safeParse(evidence);
  if (!parsed.success) return finish("UNKNOWN");
  const e = parsed.data;
  if (e.scope !== "single") return finish("UNKNOWN");
  if (e.kind === "none" || e.role !== "primary" || !e.titleAligned) return finish("BLOCK");
  let quote = collapseWhitespace(e.quote);
  const source = collapseWhitespace(material);
  let normalization: Ai4sQuoteNormalization | null = null;
  // Exact grounding always wins, including repeated exact spans (the previous contract).
  if (!source.includes(quote)) {
    if (!/^[A-Za-z]/.test(quote)) return finish("UNKNOWN");
    const first = quote[0]!;
    const restored = (first === first.toUpperCase() ? first.toLowerCase() : first.toUpperCase()) + quote.slice(1);
    const start = source.indexOf(restored);
    if (start < 0 || source.indexOf(restored, start + 1) >= 0) return finish("UNKNOWN");
    quote = source.slice(start, start + restored.length);
    normalization = { reason: "initial-ascii-case-restored", quote };
  }
  // Method/task remain case-sensitive and must occur in the source, not only the model's quote.
  return finish(quote.includes(collapseWhitespace(e.aiMethod))
    && quote.includes(collapseWhitespace(e.researchTask)) ? "PASS" : "UNKNOWN", normalization);
}

/** Preserve the existing label-only interface for callers that do not persist a judgement. */
export function validateAi4sPass(evidence: unknown, material: string): "PASS" | "BLOCK" | "UNKNOWN" {
  return normalizeAi4sPass(evidence, material).result;
}
