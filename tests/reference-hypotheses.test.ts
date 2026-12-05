/**
 * Reference set of hypotheses across fields (d-b89bdc). Every case is SYNTHETIC: written for this
 * test to exercise one prediction shape, not taken from any article.
 *
 * Known-good cases are complete, well-specified hypotheses. Each must score zero "fail" and zero
 * "warn" on every criterion and raise no project-level issue: a warning on any of them is a
 * spurious warning, the failure mode a single-fixture test suite cannot see.
 *
 * Known-bad cases each carry one specific defect and must NOT pass the criterion that defect
 * concerns.
 */
import { describe, expect, it } from "vitest";
import { checkHypothesis, checkProject } from "../src/quality/criteria.js";
import { emptyProject, newHypothesis, newVariable, type Hypothesis, type Project, type Variable } from "../src/hypothesis/schema.js";
import { labelHypotheses } from "../src/hypothesis/generate.js";

type VarSpec = Partial<Variable> & { name: string; role: string; type: string };

/** Fields every well-specified confirmatory hypothesis states; each case overrides what it needs. */
function wellSpecified(over: Partial<Hypothesis>): Partial<Hypothesis> {
  return {
    listing: "main",
    kind: "focal",
    theory: "A stated background theory",
    mechanism: "A stated mechanism",
    derivation: "The theory says X; in this design X means Y; therefore we predict Z.",
    theoryAtStake: "The component of the theory that predicts Z",
    inference: { test: "A named test", alpha: ".05", sided: "one", correction: "", bayes: "" },
    falsification: {
      supports: "The estimate exceeds the smallest effect of interest and the test is significant at .05",
      falsifies: "The 90% CI lies entirely inside the equivalence bounds (TOST), or the effect is significantly in the opposite direction",
      inconclusive: "Neither of the above",
    },
    auxiliaryAssumptions: ["The measures are valid for this population"],
    ...over,
  };
}

/** Build a project: variables by name, then hypotheses whose refs use `v:<name>` / `h:<index>`. */
function build(population: string, vars: VarSpec[], hyps: Partial<Hypothesis>[]): Project {
  const p = emptyProject();
  p.context.researchQuestion = "A stated research question";
  p.context.population = population;
  const byName = new Map<string, string>();
  for (const spec of vars) {
    const v = newVariable({ operationalization: `How ${spec.name} is measured or set`, ...spec });
    p.variables.push(v);
    byName.set(spec.name, v.id);
  }
  p.hypotheses = hyps.map((h) => newHypothesis(h));
  const fix = (ref: string | undefined) => {
    if (!ref) return "";
    if (ref.startsWith("v:")) return `v:${byName.get(ref.slice(2)) ?? "missing"}`;
    if (ref.startsWith("h:")) return `h:${p.hypotheses[Number(ref.slice(2))].id}`;
    return ref;
  };
  for (const h of p.hypotheses) {
    h.first = fix(h.first);
    h.second = fix(h.second);
    h.qualifier = fix(h.qualifier);
    h.extraQualifiers = (h.extraQualifiers ?? []).map((q) => ({ ...q, qualifier: fix(q.qualifier) }));
  }
  return p;
}

function problems(p: Project): string[] {
  const all = labelHypotheses(p.hypotheses);
  const out: string[] = [];
  for (const l of all)
    for (const r of checkHypothesis(p, l, all)) if (r.status === "fail" || r.status === "warn") out.push(`${l.label} ${r.criterion} ${r.status}: ${r.message}`);
  for (const i of checkProject(p)) if (i.status === "fail" || i.status === "warn") out.push(`project ${i.criterion} ${i.status}: ${i.message}`);
  return out;
}

function statusOf(p: Project, criterion: string, index = 0) {
  const all = labelHypotheses(p.hypotheses);
  return checkHypothesis(p, all[index], all).find((x) => x.criterion === criterion)!.status;
}

const es = (metric: string, sesoi: string, extra: Partial<Hypothesis["effectSize"]> = {}) => ({
  metric,
  sesoi,
  optimistic: "",
  pessimistic: "",
  justification: "Smallest effect that would matter in practice",
  referenceValue: "",
  tolerance: "",
  ...extra,
});

const KNOWN_GOOD: Record<string, () => Project> = {
  "psychology: two-group experiment with a manipulation check": () =>
    build(
      "Adult online participants",
      [
        { name: "Social rule", role: "manipulated", type: "categorical_level" },
        { name: "Descriptive rule", role: "manipulated", type: "categorical_level" },
        { name: "Confirmatory selections", role: "outcome", type: "continuous" },
        { name: "Perceived sociality", role: "outcome", type: "continuous" },
      ],
      [
        wellSpecified({ first: "v:Social rule", association: "decreased", second: "v:Confirmatory selections", qualification: "compared_to", qualifier: "v:Descriptive rule", effectSize: es("Cohen's d", "0.2") }),
        { listing: "unlisted", kind: "manipulation_check", first: "v:Social rule", association: "increased", second: "v:Perceived sociality", qualification: "compared_to", qualifier: "v:Descriptive rule", inference: { test: "Welch t-test", alpha: ".05", sided: "one", correction: "", bayes: "" } },
      ],
    ),
  "equivalence: no meaningful difference, tested with TOST": () =>
    build(
      "Undergraduate students",
      [
        { name: "Morning session", role: "manipulated", type: "categorical_level" },
        { name: "Evening session", role: "manipulated", type: "categorical_level" },
        { name: "Recall accuracy", role: "outcome", type: "continuous" },
      ],
      [
        wellSpecified({
          first: "v:Morning session",
          association: "same_as",
          second: "v:Recall accuracy",
          qualification: "compared_to",
          qualifier: "v:Evening session",
          effectSize: es("Cohen's d", "0.3"),
          auxiliaryAssumptions: ["Morning session and Evening session timing verified from timestamps"],
          falsification: {
            supports: "The 90% CI lies entirely inside ±0.3 (TOST significant at .05)",
            falsifies: "The effect is significantly larger than ±0.3 (minimum-effect test)",
            inconclusive: "Neither test is significant",
          },
        }),
      ],
    ),
  "directional moderation of a named effect": () =>
    build(
      "Adult online participants",
      [
        { name: "Decoy present", role: "manipulated", type: "binary" },
        { name: "Choice of target", role: "outcome", type: "binary" },
        { name: "Time pressure", role: "manipulated", type: "binary" },
        { name: "Felt rushed", role: "outcome", type: "continuous" },
        { name: "Noticed the decoy", role: "outcome", type: "binary" },
      ],
      [
        wellSpecified({ effectName: "Decoy effect", first: "v:Decoy present", association: "increased", second: "v:Choice of target", effectSize: es("Odds ratio", "1.5") }),
        wellSpecified({ kind: "", first: "v:Time pressure", association: "strengthens", second: "h:0", functionalForm: "interaction", effectSize: es("Odds ratio", "1.3") }),
        { listing: "unlisted", kind: "manipulation_check", first: "v:Decoy present", association: "increased", second: "v:Noticed the decoy", inference: { test: "Welch t-test", alpha: ".05", sided: "one", correction: "", bayes: "" } },
        { listing: "unlisted", kind: "manipulation_check", first: "v:Time pressure", association: "increased", second: "v:Felt rushed", inference: { test: "Welch t-test", alpha: ".05", sided: "one", correction: "", bayes: "" } },
      ],
    ),
  "chance level with the chance value stated": () =>
    build(
      "Trained radiologists",
      [{ name: "Four-option identification accuracy", role: "outcome", type: "continuous" }],
      [wellSpecified({ first: "v:Four-option identification accuracy", association: "above_chance", effectSize: es("Proportion / percentage points", "5 percentage points", { referenceValue: "25%" }) })],
    ),
  "clinical non-inferiority with a one-sided margin": () =>
    build(
      "Adults with mild hypertension in primary care",
      [
        { name: "New drug", role: "manipulated", type: "categorical_level" },
        { name: "Standard drug", role: "manipulated", type: "categorical_level" },
        { name: "Systolic blood pressure reduction", role: "outcome", type: "continuous" },
      ],
      [
        wellSpecified({
          first: "v:New drug",
          association: "non_inferior",
          second: "v:Systolic blood pressure reduction",
          qualification: "compared_to",
          qualifier: "v:Standard drug",
          effectSize: es("Raw difference (units of the measure)", "3 mmHg"),
          inference: { test: "One-sided test against the margin", alpha: ".025", sided: "one", correction: "", bayes: "" },
          auxiliaryAssumptions: ["New drug and Standard drug adherence verified by pill counts"],
          falsification: {
            supports: "The lower bound of the 95% CI of the difference lies above -3 mmHg",
            falsifies: "The lower bound of the 95% CI lies below -3 mmHg",
            inconclusive: "Not applicable: the margin decides",
          },
        }),
      ],
    ),
  "correlational prediction with a minimum effect": () =>
    build(
      "Secondary-school pupils",
      [
        { name: "Weekly reading time", role: "predictor", type: "continuous" },
        { name: "Vocabulary score", role: "outcome", type: "continuous" },
      ],
      [wellSpecified({ first: "v:Weekly reading time", association: "increased", second: "v:Vocabulary score", functionalForm: "linear", effectSize: es("r", "0.10") })],
    ),
  "physics: point prediction within a tolerance": () =>
    build(
      "Pendulum measurements at sea level",
      [{ name: "Measured gravitational acceleration", role: "outcome", type: "continuous" }],
      [
        wellSpecified({
          first: "v:Measured gravitational acceleration",
          association: "equals_value",
          effectSize: es("Raw difference (units of the measure)", "", { referenceValue: "9.81 m/s²", tolerance: "0.02 m/s²" }),
          falsification: {
            supports: "The 95% CI of the estimate lies within 9.81 ± 0.02 m/s²",
            falsifies: "The 95% CI lies entirely outside 9.81 ± 0.02 m/s²",
            inconclusive: "The CI overlaps the tolerance boundary",
          },
        }),
      ],
    ),
  "ecology: field gradient": () =>
    build(
      "Alpine meadows between 1,500 and 2,800 m",
      [
        { name: "Elevation", role: "background", type: "continuous" },
        { name: "Plant species richness", role: "outcome", type: "count" },
      ],
      [wellSpecified({ first: "v:Elevation", association: "decreased", second: "v:Plant species richness", functionalForm: "linear", effectSize: es("Incidence rate ratio (IRR)", "0.95 per 100 m") })],
    ),
  "comparison plus a covariate (two qualifiers)": () =>
    build(
      "Older adults in assisted living",
      [
        { name: "Exercise programme", role: "manipulated", type: "categorical_level" },
        { name: "Waiting list", role: "manipulated", type: "categorical_level" },
        { name: "Falls per year", role: "outcome", type: "count" },
        { name: "Age", role: "control", type: "continuous" },
      ],
      [
        wellSpecified({
          first: "v:Exercise programme",
          association: "decreased",
          second: "v:Falls per year",
          qualification: "compared_to",
          qualifier: "v:Waiting list",
          extraQualifiers: [{ qualification: "controlling_for", qualifier: "v:Age" }],
          effectSize: es("Incidence rate ratio (IRR)", "0.85"),
          auxiliaryAssumptions: ["Exercise programme attendance and Waiting list allocation verified from session logs"],
        }),
      ],
    ),
};

describe("reference set: known-good hypotheses raise no warning or failure", () => {
  for (const [name, make] of Object.entries(KNOWN_GOOD)) {
    it(name, () => {
      expect(problems(make())).toEqual([]);
    });
  }
});

describe("reference set: known-bad hypotheses do not pass the criterion they break", () => {
  const good = (name: string) => KNOWN_GOOD[name]();
  it("'p > .05 and the CI includes zero' as the falsifier (non-significance read as no effect)", () => {
    const p = good("correlational prediction with a minimum effect");
    p.hypotheses[0].falsification.falsifies = "p > .05 and the 95% confidence interval includes zero";
    expect(statusOf(p, "falsification")).not.toBe("pass");
  });
  it("a point prediction without a tolerance", () => {
    const p = good("physics: point prediction within a tolerance");
    p.hypotheses[0].effectSize.tolerance = "";
    expect(statusOf(p, "direction")).toBe("fail");
    expect(statusOf(p, "sesoi")).not.toBe("pass");
  });
  it("a point prediction without the predicted value", () => {
    const p = good("physics: point prediction within a tolerance");
    p.hypotheses[0].effectSize.referenceValue = "";
    expect(statusOf(p, "direction")).toBe("fail");
  });
  it("a non-inferiority prediction without a margin", () => {
    const p = good("clinical non-inferiority with a one-sided margin");
    p.hypotheses[0].effectSize.sesoi = "";
    expect(statusOf(p, "direction")).toBe("fail");
  });
  it("an above-chance prediction that never says what chance is", () => {
    const p = good("chance level with the chance value stated");
    p.hypotheses[0].effectSize.referenceValue = "";
    expect(statusOf(p, "comparison")).toBe("warn");
  });
  it("a group level with a covariate but no reference group", () => {
    const p = good("comparison plus a covariate (two qualifiers)");
    p.hypotheses[0].qualification = "controlling_for";
    p.hypotheses[0].qualifier = p.hypotheses[0].extraQualifiers[0].qualifier;
    p.hypotheses[0].extraQualifiers = [];
    expect(statusOf(p, "comparison")).toBe("warn");
  });
  it("two hypotheses defined through each other's named effects (circular)", () => {
    const p = good("directional moderation of a named effect");
    p.hypotheses[0].second = `h:${p.hypotheses[1].id}`;
    p.hypotheses[1].effectName = "Pressure effect";
    expect(statusOf(p, "single_claim", 0)).toBe("fail");
    expect(statusOf(p, "single_claim", 1)).toBe("fail");
  });
  it("a named effect built on a variable that is not operationalized", () => {
    const p = good("directional moderation of a named effect");
    p.variables.find((v) => v.name === "Choice of target")!.operationalization = "";
    expect(statusOf(p, "operationalized", 1)).not.toBe("pass");
  });
  it("a manipulation reached through a named effect with no check", () => {
    const p = good("directional moderation of a named effect");
    p.hypotheses = p.hypotheses.filter((h) => h.kind !== "manipulation_check" || h.first !== p.hypotheses[0].first);
    expect(statusOf(p, "manipulation_check", 1)).toBe("warn");
  });
  it("an auxiliary row about an unrelated hypothesis does not count", () => {
    const p = good("correlational prediction with a minimum effect");
    p.hypotheses[0].auxiliaryAssumptions = [];
    const other = newVariable({ name: "Unrelated", role: "outcome", type: "continuous", operationalization: "x" });
    p.variables.push(other);
    p.hypotheses.push(newHypothesis({ listing: "unlisted", kind: "auxiliary", first: `v:${other.id}`, association: "increased", second: `v:${other.id}` }));
    expect(statusOf(p, "auxiliary")).toBe("warn");
  });
  it("hedged wording in the decision rules", () => {
    const p = good("ecology: field gradient");
    p.hypotheses[0].falsification.falsifies = "Richness might not decline with elevation";
    expect(statusOf(p, "scope")).toBe("warn");
  });
});
