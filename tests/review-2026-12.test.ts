/**
 * Regression tests from the December 2026 review. The cases that name a defect were watched failing
 * on the code before the fix. The "control" cases guard readings that were already right, several of
 * them against a first, too wide version of the fix.
 */
import { describe, expect, it } from "vitest";
import {
  emptyProject, newHypothesis, newVariable, nextDecisions, parseHypothesisSentence,
  predictionSentence, usableTolerance,
} from "../src/index.js";
import {
  evaluatePublished, findAbsenceBasis, findNonsignificance, hasInteractionTest, labelInventory,
  makeAnchor, toPluginIssues,
} from "../src/experimental/index.js";
import { sha256 } from "../src/index.js";
import ExcelJS from "exceljs";
import { importLegacyXlsx, projectXlsx } from "../src/export-xlsx.js";

describe("sentence parser: negated predictions are refused, not read as their opposite", () => {
  it.each([
    "Caffeine will fail to increase alertness",
    "Caffeine fails to increase alertness",
    "Caffeine is unlikely to increase alertness",
    "Caffeine will hardly increase alertness",
    "Caffeine will scarcely increase alertness",
    "Caffeine will no longer increase alertness",
    "Caffeine will neither increase nor decrease alertness",
    "Caffeine will be unable to increase alertness",
    "Caffeine won’t increase alertness",
    "Men and women will fail to differ in anxiety",
    "Men and women won't differ in anxiety",
    "Neither caffeine nor sugar will increase alertness",
    "Caffeine will increase neither alertness nor mood",
  ])("%s", (s) => {
    const r = parseHypothesisSentence(s);
    expect(r.status).toBe("unsupported");
    expect(r.reason).toBe("negated");
  });
  it("control: the plain sentence still parses, and 'not' is still refused", () => {
    const ok = parseHypothesisSentence("Caffeine will increase alertness");
    expect(ok.status).toBe("parsed");
    expect(ok.parts.relationship?.direction).toBe("positive");
    expect(parseHypothesisSentence("Caffeine will not increase alertness").reason).toBe("negated");
    expect(parseHypothesisSentence("Caffeine won't increase alertness").reason).toBe("negated");
    const eq = parseHypothesisSentence("Men and women will not differ in anxiety");
    expect(eq.status).toBe("parsed");
    expect(eq.parts.relationship?.direction).toBe("equivalence");
  });
  it.each([
    "Unlikely events increase arousal",
    "Students who barely sleep will report lower mood",
    "Fear of failing to graduate increases stress",
    "Students who fail to improve will report lower mood",
    "Students who often fail to improve their grades will report more stress",
    "People who no longer increase savings will report lower mood",
    "Participants who are neither hungry nor tired will report higher mood",
  ])("control: %s is read as before (the word is not on the relationship verb)", (s) => {
    expect(parseHypothesisSentence(s).reason).not.toBe("negated");
  });
});

describe("tolerance written with a decimal comma", () => {
  it.each(["0,5", "± 0,25 s", "0,2"])("%s is a usable tolerance", (t) => expect(usableTolerance(t)).toBe(true));
  it.each(["0,0", "0,00"])("%s is a zero tolerance", (t) => expect(usableTolerance(t)).toBe(false));
  it("control: decimal points behave as before", () => {
    expect(usableTolerance("0.5")).toBe(true);
    expect(usableTolerance("0")).toBe(false);
    expect(usableTolerance("")).toBe(false);
  });
});

describe("non-significance wording: p values are compared as numbers (alpha .05)", () => {
  const ids = (s: string) => findNonsignificance(s).map((m) => m.pattern);
  it.each(["p = .051", "p = .055", "p = .059", "p = 0.0501"])("%s is non-significant", (s) => expect(ids(s)).toEqual(["p_equals_large"]));
  it.each(["p > .01", "p > .001", "p ≥ .01", "p = 0.8 × 10^-4", "p > 0.5 × 10^-3", "p = .050", "p = .05"])("%s alone is not a non-significant result", (s) => expect(ids(s)).toEqual([]));
  it("finds a later non-significant value after a significant one", () => {
    expect(ids("H1 held, p = .03, but H2 did not, p = .40.")).toEqual(["p_equals_large"]);
  });
  it("control: unchanged readings", () => {
    expect(ids("p = .06")).toEqual(["p_equals_large"]);
    expect(ids("p = .40")).toEqual(["p_equals_large"]);
    expect(ids("p > .05")).toEqual(["p_greater"]);
    expect(ids("p > .10")).toEqual(["p_greater"]);
    expect(ids("p = .04")).toEqual([]);
    expect(ids("p < .001")).toEqual([]);
  });
});

describe("a basis for an absence claim that the text says was not used", () => {
  it.each([
    "No equivalence test was conducted and we did not specify a SESOI.",
    "We did not compute a Bayes factor.",
    "A TOST procedure was not conducted.",
    "We didn't conduct an equivalence test.",
    "We didn’t compute a Bayes factor.",
    "We conducted no equivalence test.",
    "Neither a TOST nor a Bayes factor was computed.",
    "An equivalence test wasn't run.",
    "We ran no equivalence test.",
  ])("%s", (s) => expect(findAbsenceBasis(s)).toEqual([]));
  it.each([
    "The TOST procedure was not preregistered; it showed equivalence.",
    "There was no effect, and the equivalence test confirmed this.",
    "The effect was not significant, and the Bayes factor favoured the null.",
    "Neither the equivalence test nor the Bayes factor supported an effect.",
    "We did not specify a SESOI before data collection, so we used d = 0.20.",
    "The equivalence bounds were not set a priori.",
    "We computed a Bayes factor but gender was not examined.",
    "We do not report the Bayes factors here (see Table S2).",
    "A TOST when outliers were not included gave the same result.",
    "We computed a Bayes factor though age was not examined.",
    "We report a Bayes factor as power was not computed.",
    "We report a Bayes factor so power was not computed.",
    "We report a Bayes factor yet power was not computed.",
    "We report a Bayes factor whilst power was not computed.",
    "We report a Bayes factor unless it was not computed.",
    "We report a Bayes factor until age was not examined.",
  ])("control: %s still counts as a basis", (s) => expect(findAbsenceBasis(s).length).toBeGreaterThan(0));
  it("control: a stated basis is still located", () => {
    expect(findAbsenceBasis("An equivalence test with bounds of d = ±0.2 was significant.").map((m) => m.pattern)).toEqual(["equivalence"]);
    expect(findAbsenceBasis("The Bayes factor favoured the null, BF01 = 8.2.").length).toBeGreaterThan(0);
    expect(findAbsenceBasis("We set the SESOI at d = 0.2. No effect was found.").map((m) => m.pattern)).toEqual(["sesoi"]);
  });
});

describe("label lists", () => {
  const labels = (s: string) => labelInventory(s).map((o) => o.label);
  it("reads a list with a comma before 'and'", () => {
    expect(labels("Hypotheses 1, 2, and 3 were tested.")).toEqual(["H1", "H2", "H3"]);
    expect(labels("Hypotheses 1a, 1b, or 2 were tested.")).toEqual(["H1a", "H1b", "H2"]);
  });
  it("control: a number after ', and' that is not part of the list is not a label", () => {
    expect(labels("We preregistered Hypotheses 1 and 2, and 120 participants completed the study.")).toEqual(["H1", "H2"]);
    expect(labels("Hypotheses 1, 2, and 120 participants were involved.")).toEqual(["H1", "H2"]);
    expect(labels("Results for Hypotheses 1, 2, and 95% CIs are in Table 2.")).toEqual(["H1", "H2"]);
  });
  it("keeps both ends of a reversed letter range", () => {
    expect(labels("H1b–H1a were tested.")).toEqual(["H1b", "H1a"]);
  });
  it("control: lists and ranges that already worked", () => {
    expect(labels("Hypotheses 1, 2 and 3 were tested.")).toEqual(["H1", "H2", "H3"]);
    expect(labels("H1a–H1b were tested.")).toEqual(["H1a", "H1b"]);
    expect(labels("H3–H1 were tested.")).toEqual(["H3", "H1"]);
  });
});

describe("a test of the difference between groups that the text says was not run", () => {
  it.each([
    "No interaction test was conducted.",
    "We did not test the interaction.",
    "The interaction was not tested.",
    "We didn't test the interaction.",
    "We ran no interaction test.",
    "Neither the main effect nor the interaction was tested.",
  ])("%s does not count as a test of the difference", (s) => expect(hasInteractionTest(s)).toBe(false));
  it("control: a reported test counts", () => {
    expect(hasInteractionTest("The interaction was significant, F(1, 98) = 4.2, p = .04.")).toBe(true);
    expect(hasInteractionTest("The difference between the slopes was not significant.")).toBe(true);
    expect(hasInteractionTest("Women scored higher than men.")).toBe(false);
    expect(hasInteractionTest("No significant interaction emerged, F < 1.")).toBe(true);
    expect(hasInteractionTest("The interaction was not preregistered but was significant, p = .002.")).toBe(true);
    expect(hasInteractionTest("Fit was worse without the interaction term, p = .004.")).toBe(true);
  });
  it.each([
    "Neither the main effect of gender nor the interaction was significant, F(1, 98) = 0.4.",
    "The main effect of sleep was significant, but not the interaction, F(1, 98) = 0.4.",
    "The main effect, not the interaction, was significant.",
    "The analysis reported no interaction, F < 1.",
    "We did not find an interaction, F < 1.",
    "We found no interaction when age was included.",
    "There was no interaction and analyses were run separately by gender.",
    "The data supported the model that does not include the interaction, BF = 5.7.",
    "Neither the main effect nor the interaction was significant when age was included.",
    "Although we did not include the interaction in our preregistration, an exploratory model showed it, p = .005.",
  ])("control: %s reports a test whose result was null", (s) => expect(hasInteractionTest(s)).toBe(true));

  const build = (extra: string) => {
    const stmt = "The effect of sleep on scores is stronger for women than for men.";
    const parts: [string, string][] = [["Hypotheses", stmt], ["Results", `The effect was significant for women but not for men.${extra}`]];
    let text = ""; const sections: { id: string; label: string; start: number; end: number }[] = [];
    parts.forEach(([label, body], i) => { const start = text.length; text += `${label}\n\n${body}\n\n`; sections.push({ id: `s${i + 1}`, label, start, end: text.length }); });
    const start = text.indexOf(stmt);
    const anchor = makeAnchor(text, "paper", start, start + stmt.length, { sections });
    const nl = { state: "not_located", searchedDocumentIds: ["paper"] };
    const fields = Object.fromEntries(["direction", "sidedness", "tailDirection", "status", "predictor", "outcome", "comparison", "population", "sesoi", "expectedEffect", "test", "falsification"].map((k) => [k, nl]));
    // reason: a hand-built graph, given only the fields the rule reads
    const graph: any = {
      format: "hypocheck.graph", version: "0.1.0", createdBy: { name: "test", version: "0" },
      documents: [{ id: "paper", role: "paper", textSha256: sha256(text), extractor: { name: "test", version: "1" }, offsetUnit: "utf16", sections,
        coverage: { status: "complete", readSectionIds: sections.map((s) => s.id), unreadSectionIds: [], skippedSectionIds: [], unavailable: [] } }],
      studies: [{ id: "study-1", documentIds: ["paper"], anchorIds: [] }],
      hypotheses: [{ id: "h1", labels: [], studyId: "study-1", documentId: "paper", statement: stmt, statementAnchorId: anchor.id,
        components: [{ id: "c0", path: "c0", text: stmt, anchorId: anchor.id }], logic: "single", fields, provenance: { kind: "human" } }],
      anchors: [anchor], decisionRules: [], analysisRefs: [], links: [], assessments: [],
    };
    return evaluatePublished(graph, { texts: { paper: text }, rules: ["R6"] }).assessments.map((a) => a.verdict);
  };
  it("R6 still notes the contrast when the paragraph says no interaction test was run", () => {
    expect(build(" No interaction test was conducted.")).toEqual(["NOTE"]);
  });
  it("control: R6 notes the bare contrast and accepts a reported interaction test", () => {
    expect(build("")).toEqual(["NOTE"]);
    expect(build(" The interaction was significant, F(1, 98) = 4.2, p = .04.")).toEqual(["OK"]);
  });
});

describe("prediction sentence: variable names are inserted literally", () => {
  const sentence = (first: string, tense: "will" | "would" = "will") => {
    const p = emptyProject();
    p.variables.push(newVariable({ id: "x", name: first, role: "predictor" }), newVariable({ id: "y", name: "scores", role: "outcome" }));
    p.hypotheses.push(newHypothesis({ id: "h1", first: "v:x", second: "v:y", association: "increased" }));
    return predictionSentence(p, p.hypotheses[0], tense);
  };
  const plain = sentence("sleep");
  it.each(["$&", "$'", "{B}", "$1"])("a name of %s does not disturb the sentence", (name) => {
    expect(sentence(name)).toBe(plain.replace("sleep", () => name));
  });
  it("the conditional tense changes the verb, not a name containing ' will '", () => {
    expect(sentence("x will y", "would")).toBe(sentence("sleep", "would").replace("sleep", () => "x will y"));
  });
  it("control: an ordinary name in both tenses", () => {
    expect(plain).toContain("will");
    expect(sentence("sleep", "would")).toBe(plain.replace(" will ", " would "));
  });
});

describe("spreadsheet import: the details stay with their hypothesis", () => {
  const COLS = 12;
  const roundTrip = async (edit: (sheet: ExcelJS.Worksheet) => void, names = ["effect A", "effect M", "effect B"]) => {
    const p = emptyProject();
    p.variables.push(newVariable({ id: "x", name: "sleep", role: "predictor" }), newVariable({ id: "y", name: "scores", role: "outcome" }));
    ["A", "M", "B"].forEach((k, i) =>
      p.hypotheses.push(newHypothesis({ id: `h${k}`, first: "v:x", second: "v:y", association: "increased", effectName: names[i], population: `population ${k}` })));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await projectXlsx(p)) as unknown as ArrayBuffer);
    edit(wb.getWorksheet("Specify hypotheses")!);
    const back = await importLegacyXlsx((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer);
    return { pairs: back.project.hypotheses.map((h) => [h.effectName, h.population]), warnings: back.warnings };
  };
  const clear = (s: ExcelJS.Worksheet, r: number) => { for (let c = 1; c <= COLS; c++) s.getRow(r).getCell(c).value = null; };
  const move = (s: ExcelJS.Worksheet, from: number, to: number) => {
    for (let c = 1; c <= COLS; c++) s.getRow(to).getCell(c).value = s.getRow(from).getCell(c).value;
    clear(s, from);
  };
  it("a cleared hypothesis row does not shift the details of the rows below it", async () => {
    const r = await roundTrip((s) => clear(s, 3));
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect B", "population B"]]);
    expect(r.warnings).toEqual(['The details tab, row 3, "effect M", belongs to no imported hypothesis and was not read.']);
  });
  it("the same without effect names", async () => {
    const r = await roundTrip((s) => clear(s, 3), ["", "", ""]);
    expect(r.pairs).toEqual([["", "population A"], ["", "population B"]]);
  });
  it("a deleted hypothesis row (the rows below move up) keeps every hypothesis with its own details", async () => {
    const r = await roundTrip((s) => { clear(s, 3); move(s, 4, 3); });
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect B", "population B"]]);
    expect(r.warnings.join(" ")).toMatch(/row 3, "effect M", belongs to no imported hypothesis/);
  });
  it("a blank row inserted above a hypothesis keeps every hypothesis with its own details", async () => {
    const r = await roundTrip((s) => { move(s, 4, 5); move(s, 3, 4); });
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect M", "population M"], ["effect B", "population B"]]);
    expect(r.warnings).toEqual([]);
  });
  it("a blank row inserted when the hypotheses have no names is reported", async () => {
    const r = await roundTrip((s) => { move(s, 4, 5); move(s, 3, 4); }, ["", "", ""]);
    expect(r.warnings.join(" ")).toMatch(/details tab, row 3, belongs to no imported hypothesis/);
  });
  it("a new hypothesis inserted between two others does not take a neighbour's details", async () => {
    const r = await roundTrip((s) => {
      move(s, 4, 5); move(s, 3, 4);
      for (let c = 1; c <= COLS; c++) s.getRow(3).getCell(c).value = s.getRow(2).getCell(c).value;
      s.getRow(3).getCell(3).value = "effect N";
    });
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect N", ""], ["effect M", "population M"], ["effect B", "population B"]]);
  });
  it("a renamed effect keeps the details of its row, with a note to check them", async () => {
    const r = await roundTrip((s) => { s.getRow(3).getCell(3).value = "effect Z"; });
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect Z", "population M"], ["effect B", "population B"]]);
    expect(r.warnings.join(" ")).toMatch(/details tab names the effect "effect M"/);
  });
  it("control: two hypotheses with one effect name are told apart by their row", async () => {
    const r = await roundTrip(() => {}, ["same", "same", "effect B"]);
    expect(r.pairs).toEqual([["same", "population A"], ["same", "population M"], ["effect B", "population B"]]);
    expect(r.warnings).toEqual([]);
  });
  it("control: an untouched export without effect names comes back without a warning", async () => {
    const r = await roundTrip(() => {}, ["", "", ""]);
    expect(r.pairs).toEqual([["", "population A"], ["", "population M"], ["", "population B"]]);
    expect(r.warnings).toEqual([]);
  });
  it("control: an untouched export comes back without a warning", async () => {
    const r = await roundTrip(() => {});
    expect(r.pairs).toEqual([["effect A", "population A"], ["effect M", "population M"], ["effect B", "population B"]]);
    expect(r.warnings).toEqual([]);
  });
});

describe("next decisions and plugin issues: out-of-range inputs", () => {
  it("a negative limit returns no next decision instead of nearly all of them", () => {
    const p = emptyProject();
    p.variables.push(newVariable({ id: "x", name: "sleep", role: "predictor" }), newVariable({ id: "y", name: "scores", role: "outcome" }));
    p.hypotheses.push(newHypothesis({ id: "h1", first: "v:x", second: "v:y", association: "increased" }));
    const all = nextDecisions(p, "h1", 100);
    const neg = nextDecisions(p, "h1", -1);
    expect(neg.next).toEqual([]);
    expect(neg.later.length).toBe(all.next.length + all.later.length);
    expect(nextDecisions(p, "h1", 3).next.length).toBe(3);
    expect(nextDecisions(p, "h1", Infinity).later).toEqual([]);
  });
  it("an assessment from a rule this version does not know is listed, not a crash", () => {
    const anchor = { id: "a1", documentId: "paper1", start: 0, end: 5, exact: "claim", prefix: "", suffix: "", matchMethod: "exact", normalization: [] };
    const assessment = (ruleId: string) => ({ id: `id-${ruleId}`, ruleId, ruleName: ruleId, ruleSetVersion: "published-0.1.0", target: { documentId: "paper1" },
      applicability: "applicable", verdict: "NOTE", rawVerdict: "NOTE", capsApplied: [], premises: [{ role: "claim", anchor, source: "literal_text" }], explanation: "concern", llmDependent: false });
    // reason: a report from a newer rule set, which the current types cannot express
    const report: any = { format: "hypocheck.report", formatVersion: "0.1.0", libraryVersion: "0.4.0", ruleSetVersion: "published-0.1.0", graphFormatVersion: "0.1.0",
      inputHashes: { graphSha256: "x", documents: [] }, rulesRun: ["R99"], assessments: [assessment("R99")], summary: { byVerdict: {}, byRule: {} } };
    const issues = toPluginIssues(report, {});
    expect(issues.some((i) => /R99/.test(i.title))).toBe(true);
    // reason: same hand-built report, with a rule this version knows
    const known: any = { ...report, rulesRun: ["R2"], assessments: [assessment("R2")] };
    expect(toPluginIssues(known, {})[0].title).not.toMatch(/R2\b/);
  });
});
