/**
 * The project data model. One Project = study context + variables + hypotheses.
 *
 * The hypothesis shape is a superset of the v0.5 spreadsheet row (theory,
 * mechanism, effect name, listing, A–association–B, qualification, kind) plus the
 * fields the quality criteria ask for (SESOI/bounds, inference criterion,
 * falsification, auxiliary assumptions, derivation, boundary conditions). The
 * structured prediction part follows the scienceverse idea (Lakens & DeBruine,
 * 2021): a hypothesis is only testable once the result that corroborates it and
 * the result that falsifies it are both written down.
 */
import { z } from "zod";

/** A reference to something a hypothesis can talk about: a variable or a named effect. */
export const RefSchema = z.string(); // "v:<variableId>" | "h:<hypothesisId>" | ""
export type Ref = z.infer<typeof RefSchema>;

export const VariableSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string().default(""),
  type: z.string().default(""),
  description: z.string().default(""),
  operationalization: z.string().default(""),
});
export type Variable = z.infer<typeof VariableSchema>;

export const EffectSizeSchema = z.object({
  metric: z.string().default(""),
  /** Smallest effect size of interest (absolute value). */
  sesoi: z.string().default(""),
  /** Four-zone bounds: the effect expected if the theory is right / the effect that would worry us. */
  optimistic: z.string().default(""),
  pessimistic: z.string().default(""),
  justification: z.string().default(""),
  /**
   * A fixed value the prediction is compared with: the chance level of an above/below-chance
   * prediction (e.g. "25%" with four options) or the value of a point prediction.
   */
  referenceValue: z.string().default(""),
  /** For a point prediction: how far the result may lie from the predicted value (measurement precision). */
  tolerance: z.string().default(""),
});
export type EffectSize = z.infer<typeof EffectSizeSchema>;

/** One further qualification of a prediction ("compared to …", "controlling for …"). */
export const QualifierSchema = z.object({
  qualification: z.string().default(""),
  qualifier: RefSchema.default(""),
});
export type Qualifier = z.infer<typeof QualifierSchema>;

/** An empty effect-size block (every field blank). */
export function emptyEffectSize(): EffectSize {
  return EffectSizeSchema.parse({});
}

export const InferenceSchema = z.object({
  test: z.string().default(""),
  alpha: z.string().default(""),
  sided: z.enum(["", "one", "two"]).default(""),
  correction: z.string().default(""),
  bayes: z.string().default(""),
});

export const FalsificationSchema = z.object({
  supports: z.string().default(""),
  falsifies: z.string().default(""),
  inconclusive: z.string().default(""),
});

export const HypothesisSchema = z.object({
  id: z.string(),
  theory: z.string().default(""),
  mechanism: z.string().default(""),
  effectName: z.string().default(""),
  listing: z.enum(["main", "subset", "unlisted"]).default("main"),
  first: RefSchema.default(""),
  association: z.string().default(""),
  second: RefSchema.default(""),
  qualification: z.string().default(""),
  qualifier: RefSchema.default(""),
  /** Qualifications beyond the first (e.g. "compared to" a control AND "controlling for" age). */
  extraQualifiers: z.array(QualifierSchema).default([]),
  kind: z.string().default(""),
  // ── fields beyond the v0.5 sheet ──
  derivation: z.string().default(""),
  theoryAtStake: z.string().default(""),
  population: z.string().default(""),
  /** PCI-RR "Sampling plan": power analysis / Bayes factor design analysis / sample-size justification. */
  samplingPlan: z.string().default(""),
  functionalForm: z.string().default(""),
  effectSize: EffectSizeSchema.default({
    metric: "",
    sesoi: "",
    optimistic: "",
    pessimistic: "",
    justification: "",
    referenceValue: "",
    tolerance: "",
  }),
  inference: InferenceSchema.default({ test: "", alpha: "", sided: "", correction: "", bayes: "" }),
  falsification: FalsificationSchema.default({ supports: "", falsifies: "", inconclusive: "" }),
  auxiliaryAssumptions: z.array(z.string()).default([]),
  notes: z.string().default(""),
  /**
   * The label the source document gave this hypothesis ("H2", "Prediction 1b"), kept on import.
   * Used as the hypothesis label when every hypothesis has a distinct one (see `labelHypotheses`).
   */
  sourceLabel: z.string().default(""),
});
export type Hypothesis = z.infer<typeof HypothesisSchema>;

/** Every qualification of a hypothesis that names something: the first slot, then the extra ones. */
export function qualifiersOf(h: Hypothesis): Qualifier[] {
  const first = h.qualification || h.qualifier ? [{ qualification: h.qualification, qualifier: h.qualifier }] : [];
  return [...first, ...(h.extraQualifiers ?? [])].filter((q) => q.qualification || q.qualifier);
}

/** Every reference a hypothesis uses (first, second, all qualifiers), blanks removed, in order. */
export function hypothesisRefs(h: Hypothesis): string[] {
  return [h.first, h.second, ...qualifiersOf(h).map((q) => q.qualifier)].filter(Boolean);
}

/**
 * The variables a hypothesis rests on, following named effects ("h:<id>") to the hypotheses that
 * define them, at any depth. `cycle` is true only when a named effect leads back to this hypothesis
 * itself (H1 uses H2's effect and H2 uses H1's); a hypothesis that merely uses an effect from some
 * other circular pair is not itself circular (that pair is flagged on its own rows). Each hypothesis
 * is visited once, so shared ("diamond") effects cost linear time.
 */
export function resolvedVariables(project: Project, h: Hypothesis): { vars: Variable[]; cycle: boolean } {
  const vars = new Map<string, Variable>();
  const seen = new Set<string>([h.id]);
  let cycle = false;
  const walk = (x: Hypothesis) => {
    for (const ref of hypothesisRefs(x)) {
      if (ref.startsWith("v:")) {
        const v = project.variables.find((y) => y.id === ref.slice(2));
        if (v) vars.set(v.id, v);
      } else if (ref.startsWith("h:")) {
        const id = ref.slice(2);
        if (id === h.id) cycle = true;
        if (seen.has(id)) continue;
        seen.add(id);
        const next = project.hypotheses.find((y) => y.id === id);
        if (next) walk(next);
      }
    }
  };
  walk(h);
  return { vars: [...vars.values()], cycle };
}

export const StudyContextSchema = z.object({
  title: z.string().default(""),
  researchQuestion: z.string().default(""),
  phenomenon: z.string().default(""),
  population: z.string().default(""),
  discipline: z.string().default(""),
  design: z.string().default(""),
  /** Study-wide sampling plan, used when a hypothesis has none of its own. */
  samplingPlan: z.string().default(""),
  /** Optional causal graph in DAGitty syntax. */
  dag: z.string().default(""),
});
export type StudyContext = z.infer<typeof StudyContextSchema>;

export const ProjectSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  context: StudyContextSchema.default({
    title: "",
    researchQuestion: "",
    phenomenon: "",
    population: "",
    discipline: "",
    design: "",
    samplingPlan: "",
    dag: "",
  }),
  variables: z.array(VariableSchema).default([]),
  hypotheses: z.array(HypothesisSchema).default([]),
});
export type Project = z.infer<typeof ProjectSchema>;

/**
 * Makes a new id for a variable ("v") or hypothesis ("h"). Inject one (e.g. `sequentialIds()`)
 * wherever objects are created to get deterministic ids; the default is `newId`.
 */
export type IdGenerator = (prefix: string) => string;

/** Options accepted by every function that creates variables or hypotheses. */
export interface IdOptions {
  idGen?: IdGenerator;
}

let counter = 0;
/** The default id generator (time + counter + random; the format Hypothesizer projects already use). */
export function newId(prefix: string): string {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}${Date.now().toString(36)}${counter}${rand}`;
}

/** A deterministic id generator: "v1", "v2", … and "h1", "h2", … (one counter per prefix). */
export function sequentialIds(start = 1): IdGenerator {
  const next = new Map<string, number>();
  return (prefix: string) => {
    const n = next.get(prefix) ?? start;
    next.set(prefix, n + 1);
    return `${prefix}${n}`;
  };
}

export function emptyProject(): Project {
  return ProjectSchema.parse({});
}

export function newVariable(partial: Partial<Variable> = {}, options: IdOptions = {}): Variable {
  return VariableSchema.parse({ id: (options.idGen ?? newId)("v"), name: "", ...partial });
}

export function newHypothesis(partial: Partial<Hypothesis> = {}, options: IdOptions = {}): Hypothesis {
  return HypothesisSchema.parse({ id: (options.idGen ?? newId)("h"), ...partial });
}
