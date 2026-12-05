// Findings of the tier-2 consult (Sonnet, 2026-12-05) on the v0.4.0 data-model widening, each
// reproduced here before the fix. Class: a reader of a hypothesis field that no longer carries the
// whole meaning (first qualifier only, h: refs ignored, new direction classes) returns a wrong
// status or text without failing.
import { describe, expect, it } from "vitest";
import { importLegacyXlsx } from "../src/export-xlsx.js";
import { projectXlsx } from "../src/export/xlsx.js";
import { designTable, labelHypotheses, resultsTemplate } from "../src/hypothesis/generate.js";
import { hypothesisPackage } from "../src/hypothesis/package.js";
import { emptyProject, newHypothesis, newVariable, type Hypothesis, type Project } from "../src/hypothesis/schema.js";
import { checkHypothesis } from "../src/quality/criteria.js";
import { nextDecisions } from "../src/quality/next-decisions.js";
import { extractionToProject, parseExtraction } from "../src/ai/tasks.js";

function status(p: Project, h: Hypothesis, criterion: string): string {
  const all = labelHypotheses(p.hypotheses);
  const l = all.find((x) => x.hypothesis.id === h.id)!;
  return checkHypothesis(p, l, all).find((r) => r.criterion === criterion)!.status;
}

function base() {
  const p = emptyProject();
  const a = newVariable({ name: "New drug", role: "manipulated", type: "categorical_level", operationalization: "10 mg" });
  const b = newVariable({ name: "Standard drug", role: "manipulated", type: "categorical_level", operationalization: "20 mg" });
  const y = newVariable({ name: "Blood pressure", role: "outcome", type: "continuous", operationalization: "mmHg" });
  const age = newVariable({ name: "Age", role: "control", type: "continuous", operationalization: "years" });
  p.variables = [a, b, y, age];
  return { p, a, b, y, age };
}

describe("consult 2026-12-05: several qualifiers", () => {
  it("A1 the package's comparison is found in any qualifier slot", () => {
    const { p, a, b, y, age } = base();
    const h = newHypothesis({
      first: `v:${a.id}`,
      association: "decreased",
      second: `v:${y.id}`,
      qualification: "controlling_for",
      qualifier: `v:${age.id}`,
      extraQualifiers: [{ qualification: "compared_to", qualifier: `v:${b.id}` }],
    });
    p.hypotheses = [h];
    expect(hypothesisPackage(p, labelHypotheses(p.hypotheses)[0]).comparison).toBe("Standard drug");
  });
});

describe("consult 2026-12-05: xlsx keeps directional moderation", () => {
  it("A2 strengthens and weakens survive an export and re-import", async () => {
    const { p, a, y } = base();
    p.hypotheses = [
      newHypothesis({ first: `v:${a.id}`, association: "strengthens", second: `v:${y.id}` }),
      newHypothesis({ first: `v:${a.id}`, association: "weakens", second: `v:${y.id}` }),
    ];
    const back = await importLegacyXlsx(await projectXlsx(p));
    expect(back.project.hypotheses.map((h) => h.association)).toEqual(["strengthens", "weakens"]);
  });
});

describe("consult 2026-12-05: point and margin predictions in the outputs", () => {
  it("A3 the package and design table show a point prediction's value and tolerance", () => {
    const { p, y } = base();
    const h = newHypothesis({ first: `v:${y.id}`, association: "equals_value" });
    h.effectSize.referenceValue = "120";
    h.effectSize.tolerance = "2";
    p.hypotheses = [h];
    expect(hypothesisPackage(p, labelHypotheses(p.hypotheses)[0]).smallestEffect).toContain("120 ± 2");
    expect(designTable(p)[0].sensitivityRationale).toContain("120 ± 2");
  });
  it("A3 the results template does not call a non-inferiority result 'equivalent to zero'", () => {
    const { p, a, b, y } = base();
    const h = newHypothesis({ first: `v:${a.id}`, association: "non_inferior", second: `v:${y.id}`, qualification: "compared_to", qualifier: `v:${b.id}` });
    h.effectSize.sesoi = "3 mmHg";
    p.hypotheses = [h];
    const t = resultsTemplate(p, labelHypotheses(p.hypotheses)[0]);
    expect(t).not.toContain("equivalent to zero");
    expect(t).toContain("margin");
  });
});

describe("consult 2026-12-05: next decisions ask the right question", () => {
  it("A4 a missing chance value asks for chance level, not for a comparison group", () => {
    const { p } = base();
    const acc = newVariable({ name: "Accuracy", role: "outcome", type: "categorical_level", operationalization: "% correct" });
    p.variables.push(acc);
    const h = newHypothesis({ first: `v:${acc.id}`, association: "above_chance" });
    p.hypotheses = [h];
    const d = [...nextDecisions(p, h.id, 20).next, ...nextDecisions(p, h.id, 20).later].find((x) => x.id === "comparison")!;
    expect(d.title).toMatch(/chance level/i);
  });
  it("A5 a point prediction missing its value asks for the predicted value, not a smallest effect", () => {
    const { p, y } = base();
    const h = newHypothesis({ first: `v:${y.id}`, association: "equals_value" });
    p.hypotheses = [h];
    const d = [...nextDecisions(p, h.id, 20).next, ...nextDecisions(p, h.id, 20).later].find((x) => x.id === "bounds")!;
    expect(d.title).toMatch(/what value do you predict/i);
  });
  it("A5 a non-inferiority prediction without a margin asks for the margin", () => {
    const { p, a, b, y } = base();
    const h = newHypothesis({ first: `v:${a.id}`, association: "non_inferior", second: `v:${y.id}`, qualification: "compared_to", qualifier: `v:${b.id}` });
    p.hypotheses = [h];
    const d = [...nextDecisions(p, h.id, 20).next, ...nextDecisions(p, h.id, 20).later].find((x) => x.id === "bounds")!;
    expect(d.title).toMatch(/margin/i);
  });
  it("A5 a circular hypothesis is told it is circular, not asked to complete the prediction", () => {
    const { p, a } = base();
    const h1 = newHypothesis({ first: `v:${a.id}`, association: "strengthens", effectName: "E1" });
    h1.second = `h:${h1.id}`;
    p.hypotheses = [h1];
    const d = nextDecisions(p, h1.id, 20).next.find((x) => x.id === "complete")!;
    expect(d.title).toMatch(/circular/i);
  });
  it("A7 the measures question names variables reached through a named effect", () => {
    const { p, a, y } = base();
    const unmeasured = newVariable({ name: "Time pressure", role: "manipulated", type: "categorical_level" });
    p.variables.push(unmeasured);
    const h1 = newHypothesis({ first: `v:${a.id}`, association: "decreased", second: `v:${y.id}`, effectName: "Drug effect" });
    const h2 = newHypothesis({ first: `v:${unmeasured.id}`, association: "weakens", second: `h:${h1.id}` });
    const h3 = newHypothesis({ first: `h:${h2.id}`, association: "increased", second: `v:${y.id}` });
    p.hypotheses = [h1, h2, h3];
    const d = [...nextDecisions(p, h3.id, 20).next, ...nextDecisions(p, h3.id, 20).later].find((x) => x.id === "measures")!;
    expect(d.title).toContain("Time pressure");
  });
});

describe("consult 2026-12-05: criteria", () => {
  it("B1 a margin prediction needs the margin itself, not only optimistic/pessimistic bounds", () => {
    const { p, a, b, y } = base();
    const h = newHypothesis({ first: `v:${a.id}`, association: "non_inferior", second: `v:${y.id}`, qualification: "compared_to", qualifier: `v:${b.id}` });
    h.effectSize.optimistic = "d = 0.2";
    h.effectSize.pessimistic = "d = -0.1";
    p.hypotheses = [h];
    expect(status(p, h, "direction")).toBe("fail");
  });
  it("B2 severity does not pass while the direction check fails (point value missing)", () => {
    const { p, y } = base();
    const h = newHypothesis({ first: `v:${y.id}`, association: "equals_value" });
    h.effectSize.tolerance = "2";
    h.falsification.falsifies = "The estimate lies outside the tolerance.";
    p.hypotheses = [h];
    expect(status(p, h, "direction")).toBe("fail");
    expect(status(p, h, "severity")).not.toBe("pass");
  });
  it("B2 severity does not pass for a chance prediction with no chance value", () => {
    const { p } = base();
    const acc = newVariable({ name: "Accuracy", role: "outcome", type: "continuous", operationalization: "% correct" });
    p.variables.push(acc);
    const h = newHypothesis({ first: `v:${acc.id}`, association: "above_chance" });
    h.effectSize.sesoi = "5 percentage points";
    h.falsification.falsifies = "Accuracy within 5 points of chance.";
    p.hypotheses = [h];
    expect(status(p, h, "severity")).not.toBe("pass");
  });
  it("B3 a tolerance of zero is not a usable tolerance", () => {
    const { p, y } = base();
    const h = newHypothesis({ first: `v:${y.id}`, association: "equals_value" });
    h.effectSize.referenceValue = "120";
    h.effectSize.tolerance = "0";
    p.hypotheses = [h];
    expect(status(p, h, "direction")).toBe("fail");
  });
  it("B5 a hypothesis that only USES a circular effect is not itself circular", () => {
    const { p, a, y } = base();
    const h2 = newHypothesis({ first: `v:${a.id}`, association: "strengthens", effectName: "E2" });
    const h3 = newHypothesis({ first: `v:${a.id}`, association: "weakens", second: `h:${h2.id}`, effectName: "E3" });
    h2.second = `h:${h3.id}`;
    const h1 = newHypothesis({ first: `h:${h2.id}`, association: "increased", second: `v:${y.id}` });
    p.hypotheses = [h1, h2, h3];
    expect(status(p, h2, "single_claim")).toBe("fail");
    expect(status(p, h1, "single_claim")).toBe("pass");
  });
  it("#10 a non-inferiority prediction does not ask for a functional form", () => {
    const { p, y } = base();
    const dose = newVariable({ name: "Dose", role: "predictor", type: "continuous", operationalization: "mg" });
    p.variables.push(dose);
    const h = newHypothesis({ first: `v:${dose.id}`, association: "non_inferior", second: `v:${y.id}` });
    h.effectSize.sesoi = "3 mmHg";
    p.hypotheses = [h];
    expect(status(p, h, "form")).toBe("na");
  });
});

describe("consult 2026-12-05: document labels from a model are checked", () => {
  it("A6 a label the source document does not contain is not kept", () => {
    const raw = JSON.stringify({ hypotheses: [{ label: "H4", quote: "exercise reduces falls", first_variable: "Exercise", association: "decreased", second_variable: "Falls" }] });
    const ex = parseExtraction(raw)!;
    expect(extractionToProject("We expect that exercise reduces falls.", ex).project.hypotheses[0].sourceLabel).toBe("");
    expect(extractionToProject("H4: We expect that exercise reduces falls.", ex).project.hypotheses[0].sourceLabel).toBe("H4");
  });
});

describe("hc-review 2026-12-05: display agrees with the checks", () => {
  it("the package does not present a zero tolerance as a usable one", () => {
    const { p, y } = base();
    const h = newHypothesis({ first: `v:${y.id}`, association: "equals_value" });
    h.effectSize.referenceValue = "120";
    h.effectSize.tolerance = "0";
    p.hypotheses = [h];
    expect(hypothesisPackage(p, labelHypotheses(p.hypotheses)[0]).smallestEffect).toBeNull();
  });
  it("the results template of a margin prediction without its margin asks for the margin, not zones", () => {
    const { p, a, b, y } = base();
    const h = newHypothesis({ first: `v:${a.id}`, association: "non_inferior", second: `v:${y.id}`, qualification: "compared_to", qualifier: `v:${b.id}` });
    h.effectSize.optimistic = "d = 0.2";
    h.effectSize.pessimistic = "d = -0.1";
    p.hypotheses = [h];
    const t = resultsTemplate(p, labelHypotheses(p.hypotheses)[0]);
    expect(t).toContain("[margin]");
    expect(t).not.toContain("zone");
  });
});
