// v0.4.0: margins and point predictions (d-d2b74e), several qualifiers (d-841a89), chance value and
// more effect metrics (d-6c5778), the document's own labels (d-79d3e8), criterion 15's sources (d-d66a37).
import { describe, expect, it } from "vitest";
import { importLegacyXlsx } from "../src/export-xlsx.js";
import { projectXlsx } from "../src/export/xlsx.js";
import { hypothesisStatements, labelHypotheses, predictionSentence } from "../src/hypothesis/generate.js";
import { emptyProject, hypothesisRefs, newHypothesis, newVariable, ProjectSchema, qualifiersOf, type Project } from "../src/hypothesis/schema.js";
import { EFFECT_METRICS, associationFromLegacy } from "../src/hypothesis/vocab.js";
import { CRITERION_BY_ID } from "../src/quality/criteria.js";
import { extractionToProject, parseExtraction } from "../src/ai/tasks.js";

function twoGroup(): Project {
  const p = emptyProject();
  const ex = newVariable({ name: "Exercise", role: "manipulated", type: "categorical_level" });
  const wl = newVariable({ name: "Waiting list", role: "manipulated", type: "categorical_level" });
  const falls = newVariable({ name: "Falls", role: "outcome", type: "count" });
  const age = newVariable({ name: "Age", role: "control", type: "continuous" });
  p.variables = [ex, wl, falls, age];
  p.hypotheses = [
    newHypothesis({
      first: `v:${ex.id}`,
      association: "decreased",
      second: `v:${falls.id}`,
      qualification: "compared_to",
      qualifier: `v:${wl.id}`,
      extraQualifiers: [{ qualification: "controlling_for", qualifier: `v:${age.id}` }],
    }),
  ];
  return p;
}

describe("several qualifiers", () => {
  it("the sentence states every qualification, in order", () => {
    const p = twoGroup();
    expect(predictionSentence(p, p.hypotheses[0])).toBe('"Exercise" will be associated with lower "Falls" compared to "Waiting list" when controlling for "Age"');
  });
  it("qualifiersOf and hypothesisRefs include the extra slots", () => {
    const h = twoGroup().hypotheses[0];
    expect(qualifiersOf(h).map((q) => q.qualification)).toEqual(["compared_to", "controlling_for"]);
    expect(hypothesisRefs(h)).toHaveLength(4);
  });
  it("a project saved before v0.4.0 (no extraQualifiers, no new effect-size fields) still loads", () => {
    const old = { hypotheses: [{ id: "h1", effectSize: { metric: "r", sesoi: ".1", optimistic: "", pessimistic: "", justification: "" } }] };
    const p = ProjectSchema.parse(old);
    expect(p.hypotheses[0].extraQualifiers).toEqual([]);
    expect(p.hypotheses[0].effectSize.referenceValue).toBe("");
    expect(p.hypotheses[0].sourceLabel).toBe("");
  });
});

describe("point and chance predictions", () => {
  it("a point prediction states the value and tolerance", () => {
    const p = emptyProject();
    const g = newVariable({ name: "g", role: "outcome", type: "continuous" });
    p.variables = [g];
    const h = newHypothesis({ first: `v:${g.id}`, association: "equals_value" });
    h.effectSize.referenceValue = "9.81 m/s²";
    h.effectSize.tolerance = "0.02";
    expect(predictionSentence(p, h)).toBe('"g" will equal the predicted value (9.81 m/s² ± 0.02)');
    h.effectSize.referenceValue = "";
    expect(predictionSentence(p, h)).toContain("([value] ± 0.02)");
  });
  it("a chance-level prediction states the chance value only when given (old sentences unchanged)", () => {
    const p = emptyProject();
    const acc = newVariable({ name: "Accuracy", role: "outcome", type: "continuous" });
    p.variables = [acc];
    const h = newHypothesis({ first: `v:${acc.id}`, association: "above_chance" });
    expect(predictionSentence(p, h)).toBe('"Accuracy" will be above chance level');
    h.effectSize.referenceValue = "25%";
    expect(predictionSentence(p, h)).toBe('"Accuracy" will be above chance level (25%)');
  });
  it("the sheet's wording maps onto the new associations", () => {
    expect(associationFromLegacy("non-inferior to")).toBe("non_inferior");
    expect(associationFromLegacy("superior by a margin")).toBe("superior_by_margin");
    expect(associationFromLegacy("equal the predicted value")).toBe("equals_value");
  });
  it("offers HR, IRR, log response ratio and AUC as metrics", () => {
    for (const m of ["Hazard ratio (HR)", "Incidence rate ratio (IRR)", "Log response ratio (lnRR)", "Area under the curve (AUC)"])
      expect(EFFECT_METRICS as readonly string[]).toContain(m);
  });
});

describe("the document's own labels", () => {
  it("are used when every hypothesis has a distinct one", () => {
    const p = twoGroup();
    p.hypotheses.push(newHypothesis({ first: p.hypotheses[0].first, association: "increased", second: p.hypotheses[0].second }));
    p.hypotheses[0].sourceLabel = "H2";
    p.hypotheses[1].sourceLabel = "H3b";
    expect(labelHypotheses(p.hypotheses).map((l) => l.label)).toEqual(["H2", "H3b"]);
  });
  it("fall back to generated labels when any row lacks one or two collide", () => {
    const p = twoGroup();
    p.hypotheses.push(newHypothesis({ first: p.hypotheses[0].first, association: "increased", second: p.hypotheses[0].second }));
    p.hypotheses[0].sourceLabel = "H2";
    expect(labelHypotheses(p.hypotheses).map((l) => l.label)).toEqual(["H1", "H2"]);
    p.hypotheses[1].sourceLabel = "h2";
    expect(labelHypotheses(p.hypotheses).map((l) => l.label)).toEqual(["H1", "H2"]);
  });
  it("extraction keeps the label the document gave", () => {
    const ex = parseExtraction(JSON.stringify({ hypotheses: [{ label: "H4", quote: "q", first_variable: "A", association: "increased", second_variable: "B" }] }));
    expect(ex).not.toBeNull();
    const { project } = extractionToProject("H4: q", ex!);
    expect(project.hypotheses[0].sourceLabel).toBe("H4");
  });
});

describe("xlsx round trip of the v0.4.0 fields", () => {
  it("keeps extra qualifiers, reference value, tolerance and the document label", async () => {
    const p = twoGroup();
    const h = p.hypotheses[0];
    h.effectSize.referenceValue = "25%";
    h.effectSize.tolerance = "0.5";
    h.sourceLabel = "H7";
    const back = await importLegacyXlsx(await projectXlsx(p));
    expect(back.warnings).toEqual([]);
    const b = back.project.hypotheses[0];
    expect(b.effectSize.referenceValue).toBe("25%");
    expect(b.effectSize.tolerance).toBe("0.5");
    expect(b.sourceLabel).toBe("H7");
    expect(qualifiersOf(b).map((q) => q.qualification)).toEqual(["compared_to", "controlling_for"]);
    expect(hypothesisStatements(back.project)).toEqual(hypothesisStatements(p));
  });
});

describe("criterion 15 sources (d-d66a37)", () => {
  it("says which source supports which part", () => {
    const c = CRITERION_BY_ID.theory_at_stake;
    expect(c.sources.map((s) => s.id)).toEqual(["pcirr", "scheel2021"]);
    expect(c.sourceNote).toMatch(/Scheel.*tied to a theory.*PCI RR/);
  });
});
