// Lab-results Questionnaires used by the admin portal. The JSON blobs in
// `src/questionnaires/*.json` are copied verbatim from the mobile app assets
// (nphiis/src/main/assets/*.json); keep them in sync so admin and mobile
// render, validate, and serialize answers identically.

import measlesLabResults from "@/questionnaires/measles-lab-results.json";
import measlesLabRegResults from "@/questionnaires/measles-lab-reg-results.json";
import afpStoolLabResults from "@/questionnaires/afp-case-stool-lab-results.json";
import afpItdLab from "@/questionnaires/afp-itd-lab.json";
import afpFinalLabResults from "@/questionnaires/afp-final-lab-results.json";
import vlCaseLabInformation from "@/questionnaires/vl-case-lab-information.json";
// Generated from forms/vhf (see forms/vhf/README.md) — regenerate, don't hand-edit.
import vhfLabResults from "@/questionnaires/vhf-lab-results.json";

/* ── Minimal FHIR Questionnaire types (only fields we actually read) ─────── */

export interface AnswerCoding {
  code: string;
  display: string;
  system?: string;
}

export type EnableWhenOperator = "=" | "!=" | "exists" | "<" | "<=" | ">" | ">=";

export interface EnableWhen {
  question: string;
  operator: EnableWhenOperator;
  answerCoding?: AnswerCoding;
  answerString?: string;
  answerBoolean?: boolean;
  answerDate?: string;
  answerDecimal?: number;
  answerInteger?: number;
}

export interface QuestionnaireAnswerOption {
  valueCoding?: AnswerCoding;
  valueString?: string;
  valueInteger?: number;
}

export interface QuestionnaireExtension {
  url: string;
  valueBoolean?: boolean;
  valueString?: string;
  valueCode?: string;
  valueInteger?: number;
  valueDecimal?: number;
  valueId?: string;
  valueDate?:
    | string
    | {
        extension?: Array<{
          url: string;
          valueExpression?: { language?: string; expression: string };
        }>;
      };
  valueExpression?: { language?: string; expression: string };
  extension?: QuestionnaireExtension[];
}

export type QuestionnaireItemType =
  | "group"
  | "display"
  | "string"
  | "text"
  | "date"
  | "dateTime"
  | "time"
  | "choice"
  | "open-choice"
  | "integer"
  | "decimal"
  | "boolean"
  | "reference"
  | "quantity"
  | "url";

export interface QuestionnaireItem {
  linkId: string;
  text?: string;
  type: QuestionnaireItemType;
  required?: boolean;
  repeats?: boolean;
  readOnly?: boolean;
  answerOption?: QuestionnaireAnswerOption[];
  enableWhen?: EnableWhen[];
  enableBehavior?: "all" | "any";
  initial?: QuestionnaireAnswerOption[];
  extension?: QuestionnaireExtension[];
  item?: QuestionnaireItem[];
}

export interface FhirQuestionnaire {
  resourceType: "Questionnaire";
  title?: string;
  status?: string;
  item?: QuestionnaireItem[];
}

/* ── Registry ────────────────────────────────────────────────────────────── */

export interface LabFormDefinition {
  id: string;
  title: string;
  questionnaireUrl: string;
  allowedRoles: string[];
  questionnaire: FhirQuestionnaire;
  /**
   * Short human-readable label used as Encounter.reasonCode when this form
   * is submitted, e.g. "Measles Lab Information" / "AFP Lab Information".
   * Reports group lab encounters by this string.
   */
  encounterReason: string;
  /**
   * Encounter.reasonCode values the mobile app writes for the same result,
   * when they differ from `encounterReason`. A case with any of these already
   * has a result for this form.
   */
  mobileEncounterReasons?: string[];
  /** Patient.identifier system that marks a case of this form's disease. */
  caseIdentifierSystem: string;
  /**
   * Results are recorded against the case's specimens through hie-auth's lab
   * workflow (POST /lab/updates, the same as the lab system's POST /lab/results)
   * instead of as answers to `questionnaire`.
   */
  specimenBased?: boolean;
}

/** Every Encounter.reasonCode that records a result for `form`. */
export function labResultReasons(form: LabFormDefinition): string[] {
  return [form.encounterReason, ...(form.mobileEncounterReasons ?? [])];
}

/**
 * Forms exposed in the lab UI right now. Other LabFormDefinitions
 * (measles-reg, afp-itd, afp-final, vl-case) stay defined in `ALL_LAB_FORMS`
 * below so we don't lose the work, but only the entries listed here are
 * surfaced to the UI and the bulk-upload route. To re-enable one, add its
 * id to this set.
 */
const ENABLED_FORM_IDS = new Set<string>([
  "measles-lab-results",
  "afp-stool-lab-results",
  "vhf-lab-results",
]);

const ALL_LAB_FORMS: LabFormDefinition[] = [
  {
    id: "measles-lab-results",
    title: "Measles - Lab Information",
    encounterReason: "Measles Lab Information",
    caseIdentifierSystem: "measles-case-information",
    questionnaireUrl:
      "http://nphiis.health.go.ke/Questionnaire/measles-lab-results",
    allowedRoles: [
      "LAB_TECHNICIAN",
      "NATIONAL_LAB",
      "ADMINISTRATOR",
      "SUPERUSER",
    ],
    questionnaire: measlesLabResults as unknown as FhirQuestionnaire,
  },
  {
    id: "measles-lab-reg-results",
    title: "Measles - Regional Lab Information",
    encounterReason: "Measles Regional Lab Information",
    caseIdentifierSystem: "measles-case-information",
    questionnaireUrl:
      "http://nphiis.health.go.ke/Questionnaire/measles-lab-reg-results",
    allowedRoles: ["NATIONAL_LAB", "ADMINISTRATOR", "SUPERUSER"],
    questionnaire: measlesLabRegResults as unknown as FhirQuestionnaire,
  },
  {
    id: "afp-stool-lab-results",
    title: "AFP - Stool Specimen Lab Results",
    encounterReason: "AFP Lab Information",
    mobileEncounterReasons: ["AFP Stool Lab Information"],
    caseIdentifierSystem: "afp-case-information",
    questionnaireUrl:
      "http://nphiis.health.go.ke/Questionnaire/afp-case-stool-lab-results",
    allowedRoles: [
      "LAB_TECHNICIAN",
      "NATIONAL_LAB",
      "ADMINISTRATOR",
      "SUPERUSER",
    ],
    questionnaire: afpStoolLabResults as unknown as FhirQuestionnaire,
  },
  {
    id: "afp-itd-lab",
    title: "AFP - ITD Lab Information",
    encounterReason: "AFP ITD Lab Information",
    caseIdentifierSystem: "afp-case-information",
    questionnaireUrl: "http://nphiis.health.go.ke/Questionnaire/afp-itd-lab",
    allowedRoles: ["NATIONAL_LAB", "ADMINISTRATOR", "SUPERUSER"],
    questionnaire: afpItdLab as unknown as FhirQuestionnaire,
  },
  {
    id: "afp-final-lab-results",
    title: "AFP - Final Laboratory Result",
    encounterReason: "AFP Final Lab Information",
    caseIdentifierSystem: "afp-case-information",
    questionnaireUrl:
      "http://nphiis.health.go.ke/Questionnaire/afp-final-lab-results",
    allowedRoles: ["NATIONAL_LAB", "ADMINISTRATOR", "SUPERUSER"],
    questionnaire: afpFinalLabResults as unknown as FhirQuestionnaire,
  },
  {
    id: "vl-case-lab-information",
    title: "VL - Case Lab Information",
    encounterReason: "VL Lab Information",
    caseIdentifierSystem: "vl-case-information",
    questionnaireUrl:
      "http://nphiis.health.go.ke/Questionnaire/vl-case-lab-information",
    allowedRoles: [
      "LAB_TECHNICIAN",
      "NATIONAL_LAB",
      "ADMINISTRATOR",
      "SUPERUSER",
    ],
    questionnaire: vlCaseLabInformation as unknown as FhirQuestionnaire,
  },
  {
    id: "vhf-lab-results",
    title: "VHF - Lab Information",
    // Must end in "Lab Information": hie-auth keys LAB_RESULT notifications on it.
    encounterReason: "VHF Lab Information",
    mobileEncounterReasons: ["VHF Laboratory Results"],
    caseIdentifierSystem: "vhf-case-information",
    questionnaireUrl: "http://nphiis.health.go.ke/Questionnaire/vhf-lab-results",
    allowedRoles: [
      "LAB_TECHNICIAN",
      "NATIONAL_LAB",
      "ADMINISTRATOR",
      "SUPERUSER",
    ],
    questionnaire: vhfLabResults as unknown as FhirQuestionnaire,
    specimenBased: true,
  },
];

/** A specimen-based form's case-level answers, saved like a questionnaire form. */
function caseLevelForm(
  form: LabFormDefinition,
  id: string,
  encounterReason: string,
  linkIds: string[],
): LabFormDefinition {
  const items = flattenItems(form.questionnaire)
    .filter((it) => linkIds.includes(it.linkId))
    // Shown on their own, so not conditional on the result questions they followed.
    .map(({ enableWhen: _e, enableBehavior: _b, ...it }) => it as QuestionnaireItem);
  return {
    ...form,
    id,
    title: `${form.title} - case`,
    // Must not end in "Lab Information": hie-auth would email it as a lab result.
    encounterReason,
    mobileEncounterReasons: undefined,
    specimenBased: false,
    questionnaire: { ...form.questionnaire, item: items },
  };
}

const CASE_LEVEL = [
  { of: "vhf-lab-results", id: "vhf-case-classification", reason: "VHF Lab Classification", linkIds: ["final_classification"] },
];
let caseLevelForms: LabFormDefinition[] | undefined;

/** Case-level answers of specimen-based forms (built on first use: the helpers below are not initialised yet). */
function allCaseLevelForms(): LabFormDefinition[] {
  caseLevelForms ??= CASE_LEVEL.map((c) =>
    caseLevelForm(ALL_LAB_FORMS.find((f) => f.id === c.of)!, c.id, c.reason, c.linkIds),
  );
  return caseLevelForms;
}

/** The case-level answers that go with a specimen-based form, if it has any. */
export function caseLevelFormFor(formId: string): LabFormDefinition | undefined {
  const i = CASE_LEVEL.findIndex((c) => c.of === formId);
  return i < 0 ? undefined : allCaseLevelForms()[i];
}

export const LAB_FORMS: LabFormDefinition[] = ALL_LAB_FORMS.filter((f) =>
  ENABLED_FORM_IDS.has(f.id),
);

export function getLabForm(id: string): LabFormDefinition | undefined {
  return LAB_FORMS.find((f) => f.id === id);
}

/**
 * A form whose answers are saved as a lab Encounter with Observations: a
 * questionnaire-based lab form, or a specimen-based form's case-level answers.
 */
export function getAnswerForm(id: string): LabFormDefinition | undefined {
  const form = getLabForm(id);
  if (form) return form.specimenBased ? undefined : form;
  return allCaseLevelForms().find((f) => f.id === id);
}

/* ── Helpers for reading Questionnaire extensions ────────────────────────── */

const HIDDEN_EXT = "http://hl7.org/fhir/StructureDefinition/questionnaire-hidden";
const MAX_VALUE_EXT = "http://hl7.org/fhir/StructureDefinition/maxValue";
const CQF_CALC_EXT =
  "http://hl7.org/fhir/StructureDefinition/cqf-calculatedValue";
const CONSTRAINT_EXT =
  "http://hl7.org/fhir/StructureDefinition/questionnaire-constraint";
const MIN_LEN_EXT = "http://hl7.org/fhir/StructureDefinition/minLength";
const MAX_LEN_EXT = "http://hl7.org/fhir/StructureDefinition/maxLength";
const ITEM_CONTROL_EXT =
  "http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl";

export function isHidden(item: QuestionnaireItem): boolean {
  return (
    item.extension?.some(
      (e) => e.url === HIDDEN_EXT && e.valueBoolean === true,
    ) ?? false
  );
}

export function itemControl(item: QuestionnaireItem): string | undefined {
  const ext = item.extension?.find((e) => e.url === ITEM_CONTROL_EXT);
  // valueCodeableConcept isn't typed above; look it up lazily.
  const raw = ext as unknown as {
    valueCodeableConcept?: { coding?: Array<{ code?: string }> };
  } | undefined;
  return raw?.valueCodeableConcept?.coding?.[0]?.code;
}

/**
 * Returns true when the item has a `maxValue` extension whose calculated value
 * is `today()`, meaning the answer date must not be in the future.
 */
export function dateMaxIsToday(item: QuestionnaireItem): boolean {
  const max = item.extension?.find((e) => e.url === MAX_VALUE_EXT);
  if (!max) return false;
  const raw = max.valueDate;
  if (!raw || typeof raw === "string") return false;
  return (
    raw.extension?.some(
      (e) =>
        e.url === CQF_CALC_EXT &&
        e.valueExpression?.expression?.trim() === "today()",
    ) ?? false
  );
}

/**
 * Parses the questionnaire-constraint extension to find a cross-field "date
 * must be on/after another field" rule. The mobile questionnaires always use
 * the shape: `%context.answer.value >= %resource.descendants().where(linkId='X').answer.value`.
 */
export function dateMinFromLinkId(item: QuestionnaireItem): string | undefined {
  const c = item.extension?.find((e) => e.url === CONSTRAINT_EXT);
  if (!c?.extension) return undefined;
  const expr = c.extension.find((e) => e.url === "expression")?.valueString;
  if (!expr) return undefined;
  const m = expr.match(/linkId='([^']+)'/);
  if (!m) return undefined;
  // Only treat ">=" / ">" as a min-date constraint.
  if (!/>=|>/.test(expr)) return undefined;
  return m[1];
}

export function constraintHuman(item: QuestionnaireItem): string | undefined {
  const c = item.extension?.find((e) => e.url === CONSTRAINT_EXT);
  return c?.extension?.find((e) => e.url === "human")?.valueString;
}

const MIN_VALUE_EXT = "http://hl7.org/fhir/StructureDefinition/minValue";
const REGEX_EXT = "http://hl7.org/fhir/StructureDefinition/regex";
const VALIDATION_TEXT_EXT = "http://ehelse.no/fhir/StructureDefinition/validationtext";

/** Numeric bounds of an integer/decimal item (minValue / maxValue extensions). */
export function numericBounds(item: QuestionnaireItem): { min?: number; max?: number } {
  const num = (url: string) => {
    const e = item.extension?.find((x) => x.url === url);
    return e?.valueInteger ?? e?.valueDecimal;
  };
  return { min: num(MIN_VALUE_EXT), max: num(MAX_VALUE_EXT) };
}

/** The item's regex extension (a pattern the whole answer must match). */
export function answerPattern(item: QuestionnaireItem): string | undefined {
  return item.extension?.find((e) => e.url === REGEX_EXT)?.valueString;
}

/** The form's own message for an invalid answer (validationtext extension). */
export function validationText(item: QuestionnaireItem): string | undefined {
  return item.extension?.find((e) => e.url.endsWith("/validationtext") || e.url === VALIDATION_TEXT_EXT)?.valueString;
}

export function minLength(item: QuestionnaireItem): number | undefined {
  return item.extension?.find((e) => e.url === MIN_LEN_EXT)?.valueInteger;
}
export function maxLength(item: QuestionnaireItem): number | undefined {
  return item.extension?.find((e) => e.url === MAX_LEN_EXT)?.valueInteger;
}

/* ── Tree walking ────────────────────────────────────────────────────────── */

/** Returns every input-capable item in the questionnaire in depth-first order.
 * Skips group/display containers (but descends into them) and skips hidden
 * items by default (callers may opt in via `includeHidden`). */
export function flattenItems(
  q: FhirQuestionnaire,
  opts: { includeHidden?: boolean } = {},
): QuestionnaireItem[] {
  const out: QuestionnaireItem[] = [];
  const walk = (items?: QuestionnaireItem[]) => {
    if (!items) return;
    for (const it of items) {
      if (it.type === "group" || it.type === "display") {
        walk(it.item);
        continue;
      }
      if (!opts.includeHidden && isHidden(it)) continue;
      out.push(it);
    }
  };
  walk(q.item);
  return out;
}

/** All items (including hidden + display) indexed by linkId. Used for
 * resolving enableWhen parents and for picking up hidden items with initial
 * answers at submission time. */
export function indexItems(q: FhirQuestionnaire): Map<string, QuestionnaireItem> {
  const map = new Map<string, QuestionnaireItem>();
  const walk = (items?: QuestionnaireItem[]) => {
    if (!items) return;
    for (const it of items) {
      map.set(it.linkId, it);
      if (it.item) walk(it.item);
    }
  };
  walk(q.item);
  return map;
}

/* ── enableWhen evaluation ───────────────────────────────────────────────── */

/**
 * User-entered answers keyed by linkId. Strings come from the form:
 *  - choice: stored as the answerOption `code`
 *  - boolean: "true" / "false"
 *  - repeating choice: option codes joined by MULTI_VALUE_SEPARATOR
 *  - date: ISO yyyy-mm-dd
 *  - everything else: the raw string.
 */
export type AnswerMap = Record<string, string>;

/** Joins the selected option codes of a repeating choice inside an AnswerMap. */
export const MULTI_VALUE_SEPARATOR = ";";

export function splitMultiValue(v: string | undefined): string[] {
  if (!v) return [];
  return v
    .split(MULTI_VALUE_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchesEnableWhen(ew: EnableWhen, answer: string | undefined): boolean {
  const hasValue = answer !== undefined && answer !== "";
  if (ew.operator === "exists") {
    // exists=true: answered; exists=false: not answered (FHIR enableWhen).
    return ew.answerBoolean === false ? !hasValue : hasValue;
  }
  const numeric = ew.answerDecimal ?? ew.answerInteger;
  if (numeric !== undefined) {
    // Numbers compare as numbers ("9.5" < "38" would be false as text).
    const n = Number.parseFloat(answer ?? "");
    if (!hasValue || Number.isNaN(n)) return false;
    switch (ew.operator) {
      case "=":
        return n === numeric;
      case "!=":
        return n !== numeric;
      case "<":
        return n < numeric;
      case "<=":
        return n <= numeric;
      case ">":
        return n > numeric;
      case ">=":
        return n >= numeric;
      default:
        return false;
    }
  }
  // expected value as a plain string, regardless of type
  const expected =
    ew.answerCoding?.code ??
    (ew.answerBoolean !== undefined ? String(ew.answerBoolean) : undefined) ??
    ew.answerString ??
    ew.answerDate;
  if (expected === undefined) return false;
  const lhs = answer ?? "";
  const rhs = expected;
  // A repeating choice matches `=` when any selected option matches (FHIR
  // enableWhen semantics); single answers split to a one-element list.
  const selected = ew.answerCoding ? splitMultiValue(lhs) : [lhs];
  switch (ew.operator) {
    case "=":
      return selected.includes(rhs);
    case "!=":
      // If nothing has been answered yet, a `!= X` condition is not yet met —
      // this mirrors the mobile behaviour where dependent fields stay hidden
      // until the parent has an explicit non-matching answer.
      return hasValue && !selected.includes(rhs);
    case "<":
      return hasValue && lhs < rhs;
    case "<=":
      return hasValue && lhs <= rhs;
    case ">":
      return hasValue && lhs > rhs;
    case ">=":
      return hasValue && lhs >= rhs;
    default:
      return false;
  }
}

export function isItemEnabled(
  item: QuestionnaireItem,
  answers: AnswerMap,
): boolean {
  if (!item.enableWhen?.length) return true;
  const results = item.enableWhen.map((ew) =>
    matchesEnableWhen(ew, answers[ew.question]),
  );
  return item.enableBehavior === "any"
    ? results.some(Boolean)
    : results.every(Boolean);
}

/* ── CSV header helpers ──────────────────────────────────────────────────── */

/** snake_case-ifies an item's label for use as a stable CSV column header. */
export function csvHeaderFor(item: QuestionnaireItem): string {
  const base = (item.text ?? item.linkId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return base || item.linkId;
}


/** Friendly label for the UI: the questionnaire item text, falling back to a
 * humanised linkId. */
export function labelFor(item: QuestionnaireItem): string {
  if (item.text && item.text.trim()) return item.text;
  return item.linkId;
}
