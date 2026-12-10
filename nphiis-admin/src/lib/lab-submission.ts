// Builds the FHIR resources that get POSTed when a lab result is submitted.
// Mirrors the mobile app's `ScreenerViewModel.completeLabAssessment` logic
// (nphiis/src/main/java/com/icl/surveillance/viewmodels/ScreenerViewModel.kt):
// for each submission we emit a transaction Bundle containing
//   - one Encounter
//   - one QuestionnaireResponse
//   - one Observation per answered item
// All three are stamped with a managingLocation meta tag + source extension so
// downstream analytics can filter by facility, and authored/performed by the
// submitting Practitioner when we know who that is.

import {
  type AnswerMap,
  type LabFormDefinition,
  type QuestionnaireItem,
  type QuestionnaireAnswerOption,
  flattenItems,
  indexItems,
  isHidden,
  isItemEnabled,
  dateMaxIsToday,
  dateMinFromLinkId,
  constraintHuman,
  minLength,
  maxLength,
  csvHeaderFor,
  labelFor,
  MULTI_VALUE_SEPARATOR,
  numericBounds,
  answerPattern,
  validationText,
} from "./questionnaires";

/* ── EPID → form inference ───────────────────────────────────────────────── */

/**
 * Pull the disease token out of an EPID. Format from the mobile app is
 * `KEN-<county>-<subcounty>-<year>-<disease>-<seq>` (sometimes the disease
 * has a trailing space, e.g. "VL "). Returns the uppercased disease or
 * null when the string isn't shaped like an EPID.
 */
export function inferDiseaseFromEpid(epid: string): string | null {
  const parts = epid.trim().split("-");
  if (parts.length < 5) return null;
  const disease = parts[4].trim();
  return disease ? disease.toUpperCase() : null;
}

/**
 * Lab-form IDs that match a given disease, in preferred order. The first
 * accessible form (after intersecting with the user's role) is what the UI
 * auto-selects on EPID verification.
 */
export function formsForDisease(disease: string | null): string[] {
  if (!disease) return [];
  switch (disease) {
    case "MEA":
      return ["measles-lab-results", "measles-lab-reg-results"];
    case "AFP":
      return [
        "afp-stool-lab-results",
        "afp-itd-lab",
        "afp-final-lab-results",
      ];
    case "VL":
      return ["vl-case-lab-information"];
    case "VHF":
      return ["vhf-lab-results"];
    default:
      // MPOVAC / MPO / Mpox / MOH505 / SOC / RCC / RTT have no dedicated
      // lab-results form yet.
      return [];
  }
}

/* ── Errors ──────────────────────────────────────────────────────────────── */

export class RowMappingError extends Error {
  constructor(message: string, public column?: string) {
    super(message);
    this.name = "RowMappingError";
  }
}

/* ── Answer coercion (CSV / form value → FHIR answer value) ─────────────── */

interface CoercedAnswer {
  /** The FHIR answer.value{X} field as a JSON blob. */
  fhir: Record<string, unknown>;
  /** Repeating choice only: one answer.value{X} per selected option (QR answers). */
  fhirValues?: Record<string, unknown>[];
  /** The raw value used by enableWhen evaluation (coding code, "true"/"false", iso date, etc.). */
  normalised: string;
  /** Display string for Observation.valueString fallback and logs. */
  display: string;
}

function parseDate(raw: string, headerForErrors: string): string {
  // Accept ISO yyyy-mm-dd or dd/mm/yyyy (mobile's entryFormat is d/M/y).
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, d, mo, y] = m;
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  throw new RowMappingError(`Invalid date "${raw}"`, headerForErrors);
}

function findChoice(
  item: QuestionnaireItem,
  raw: string,
): QuestionnaireAnswerOption | undefined {
  const needle = raw.trim().toLowerCase();
  return item.answerOption?.find(
    (o) =>
      o.valueCoding?.code?.toLowerCase() === needle ||
      o.valueCoding?.display?.toLowerCase() === needle ||
      o.valueString?.toLowerCase() === needle,
  );
}

function coerce(
  item: QuestionnaireItem,
  raw: string,
  headerForErrors: string,
): CoercedAnswer {
  const trimmed = raw.trim();
  switch (item.type) {
    case "date":
    case "dateTime": {
      const iso = parseDate(trimmed, headerForErrors);
      if (dateMaxIsToday(item)) {
        // Today in Kenya (UTC+3), not UTC: a date entered after midnight is not "future".
        const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
        if (iso > today) {
          throw new RowMappingError(
            `Date cannot be in the future`,
            headerForErrors,
          );
        }
      }
      return {
        fhir: { valueDate: iso },
        normalised: iso,
        display: iso,
      };
    }
    case "integer": {
      if (!/^[+-]?\d+(\.0+)?$/.test(trimmed)) // "3.0" from spreadsheets is 3
        throw new RowMappingError(`Invalid integer "${trimmed}"`, headerForErrors);
      const n = Number.parseInt(trimmed, 10);
      checkBounds(item, n, headerForErrors);
      return { fhir: { valueInteger: n }, normalised: String(n), display: String(n) };
    }
    case "decimal":
    case "quantity": {
      const n = Number(trimmed);
      if (trimmed === "" || Number.isNaN(n))
        throw new RowMappingError(`Invalid number "${trimmed}"`, headerForErrors);
      checkBounds(item, n, headerForErrors);
      return { fhir: { valueDecimal: n }, normalised: String(n), display: String(n) };
    }
    case "boolean": {
      const t = trimmed.toLowerCase();
      if (["true", "yes", "y", "1"].includes(t))
        return { fhir: { valueBoolean: true }, normalised: "true", display: "Yes" };
      if (["false", "no", "n", "0"].includes(t))
        return { fhir: { valueBoolean: false }, normalised: "false", display: "No" };
      throw new RowMappingError(`Invalid boolean "${trimmed}"`, headerForErrors);
    }
    case "choice":
    case "open-choice": {
      if (item.repeats) return coerceMultiChoice(item, trimmed, headerForErrors);
      const match = findChoice(item, trimmed);
      if (match?.valueCoding) {
        const c = match.valueCoding;
        return {
          fhir: {
            valueCoding: {
              code: c.code,
              display: c.display,
              ...(c.system ? { system: c.system } : {}),
            },
          },
          normalised: c.code,
          display: c.display,
        };
      }
      if (item.type === "open-choice") {
        return {
          fhir: { valueString: trimmed },
          normalised: trimmed,
          display: trimmed,
        };
      }
      throw new RowMappingError(
        `Value "${trimmed}" is not a valid option`,
        headerForErrors,
      );
    }
    case "string":
    case "text":
    default: {
      const minL = minLength(item);
      const maxL = maxLength(item);
      if (minL !== undefined && trimmed.length < minL)
        throw new RowMappingError(
          `Must be at least ${minL} characters`,
          headerForErrors,
        );
      if (maxL !== undefined && trimmed.length > maxL)
        throw new RowMappingError(
          `Must be at most ${maxL} characters`,
          headerForErrors,
        );
      const pattern = answerPattern(item);
      if (pattern && !new RegExp(pattern).test(trimmed))
        throw new RowMappingError(
          validationText(item) ?? `"${trimmed}" is not in the expected format`,
          headerForErrors,
        );
      return {
        fhir: { valueString: trimmed },
        normalised: trimmed,
        display: trimmed,
      };
    }
  }
}

/** The item's minValue / maxValue, with the form's own message when it has one. */
function checkBounds(item: QuestionnaireItem, n: number, headerForErrors: string) {
  const { min, max } = numericBounds(item);
  if ((min !== undefined && n < min) || (max !== undefined && n > max)) {
    const range =
      min !== undefined && max !== undefined
        ? `between ${min} and ${max}`
        : min !== undefined
          ? `at least ${min}`
          : `at most ${max}`;
    throw new RowMappingError(validationText(item) ?? `Must be ${range}`, headerForErrors);
  }
}

/**
 * Repeating choice ("tick all that apply"). Accepts option codes or displays
 * separated by `;` (the AnswerMap form) or `,` (convenient in CSV). The
 * Observation value joins displays with ", " — what the mobile app writes
 * (ScreenerViewModel.extractStructuredAnswersFromItems) — while the
 * QuestionnaireResponse keeps one coded answer per selection.
 */
function coerceMultiChoice(
  item: QuestionnaireItem,
  raw: string,
  headerForErrors: string,
): CoercedAnswer {
  const parts = raw
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const codings: Array<{ code: string; display: string; system?: string }> = [];
  for (const part of parts) {
    const c = findChoice(item, part)?.valueCoding;
    if (!c) {
      throw new RowMappingError(`Value "${part}" is not a valid option`, headerForErrors);
    }
    if (!codings.some((x) => x.code === c.code)) codings.push(c);
  }
  if (codings.length === 0) {
    throw new RowMappingError(`No option selected in "${raw}"`, headerForErrors);
  }
  const fhirValues = codings.map((c) => ({
    valueCoding: {
      code: c.code,
      display: c.display,
      ...(c.system ? { system: c.system } : {}),
    },
  }));
  return {
    fhir: fhirValues[0],
    fhirValues,
    normalised: codings.map((c) => c.code).join(MULTI_VALUE_SEPARATOR),
    display: codings.map((c) => c.display).join(", "),
  };
}

/* ── Reading values from a row (CSV or form) ─────────────────────────────── */

/** Returns the raw value for an item, trying linkId first, then CSV header. */
export function rawValueFor(
  item: QuestionnaireItem,
  row: Record<string, string>,
): string {
  const byLink = row[item.linkId];
  if (byLink !== undefined && byLink !== null && String(byLink).trim() !== "")
    return String(byLink);
  const byHeader = row[csvHeaderFor(item)];
  if (byHeader !== undefined && byHeader !== null && String(byHeader).trim() !== "")
    return String(byHeader);
  return "";
}

function initialAnswerFor(
  item: QuestionnaireItem,
): CoercedAnswer | undefined {
  const init = item.initial?.[0];
  if (!init) return undefined;
  if (init.valueCoding) {
    return {
      fhir: { valueCoding: init.valueCoding },
      normalised: init.valueCoding.code,
      display: init.valueCoding.display ?? init.valueCoding.code,
    };
  }
  if (init.valueString !== undefined) {
    return {
      fhir: { valueString: init.valueString },
      normalised: init.valueString,
      display: init.valueString,
    };
  }
  if (init.valueInteger !== undefined) {
    return {
      fhir: { valueInteger: init.valueInteger },
      normalised: String(init.valueInteger),
      display: String(init.valueInteger),
    };
  }
  return undefined;
}

/**
 * True when the row answers at least one of the form's fields. Rows of the
 * pre-filled template that the lab left blank answer none and are skipped.
 */
export function hasFormValues(
  form: Pick<LabFormDefinition, "questionnaire">,
  row: Record<string, string>,
): boolean {
  return flattenItems(form.questionnaire).some((item) => rawValueFor(item, row) !== "");
}

/**
 * Walks the form's items (in order) and returns the coerced answers for each
 * visible+answered item, skipping fields whose `enableWhen` is not satisfied.
 * Throws `RowMappingError` on missing requireds, bad types, or constraint
 * violations.
 */
export interface ExtractedAnswer {
  item: QuestionnaireItem;
  answer: CoercedAnswer;
}

export function extractAnswers(
  form: Pick<LabFormDefinition, "questionnaire">,
  row: Record<string, string>,
): ExtractedAnswer[] {
  const items = flattenItems(form.questionnaire, { includeHidden: true });
  const all = indexItems(form.questionnaire);
  const answers: AnswerMap = {};
  const out: ExtractedAnswer[] = [];

  for (const item of items) {
    if (!isItemEnabled(item, answers)) continue;

    // Hidden item with an initial value: emit that (mirrors mobile behaviour).
    if (isHidden(item)) {
      const init = initialAnswerFor(item);
      if (init) {
        answers[item.linkId] = init.normalised;
        out.push({ item, answer: init });
      }
      continue;
    }
    if (item.readOnly) continue;

    const raw = rawValueFor(item, row);
    const header = csvHeaderFor(item);

    if (!raw) {
      if (item.required) {
        throw new RowMappingError(
          `Missing required value for "${labelFor(item)}"`,
          header,
        );
      }
      continue;
    }

    const coerced = coerce(item, raw, header);

    // Cross-field: must be on/after another date field.
    const minLink = dateMinFromLinkId(item);
    if (minLink && (item.type === "date" || item.type === "dateTime")) {
      const parent = answers[minLink];
      const parentItem = all.get(minLink);
      if (parent && parent !== "" && coerced.normalised < parent) {
        throw new RowMappingError(
          constraintHuman(item) ??
            `Date must be on or after "${parentItem ? labelFor(parentItem) : minLink}"`,
          header,
        );
      }
    }

    answers[item.linkId] = coerced.normalised;
    out.push({ item, answer: coerced });
  }

  return out;
}

/* ── FHIR resource building ──────────────────────────────────────────────── */

export interface SubmissionContext {
  form: LabFormDefinition;
  row: Record<string, string>;
  patientId: string;
  practitionerId?: string;
  /** FHIR Location.id of the submitter's facility. */
  facilityId?: string;
  facilityName?: string;
  /**
   * The original case-information encounter id read from the patient's
   * `<disease>-case-information` identifier. When present, the new lab
   * Encounter is linked via `partOf` per the QR relation rules.
   */
  originalEncounterId?: string;
  /**
   * Server-side computed answers that override (or, with `force: true`,
   * unconditionally inject) values for specific linkIds. Used for rules
   * like Measles Final Classification that depend on data outside the
   * lab form itself.
   */
  derivedAnswers?: Record<
    string,
    { code: string; display: string; force?: boolean }
  >;
  /**
   * Optional fully-formed Patient resource to PUT alongside the lab data
   * so the patient's `meta.lastUpdated` bumps. Caller (bulk-upload route)
   * is responsible for fetching the current Patient, mutating it via
   * `applyPatientUpdates`, and passing the result here.
   */
  patientUpdate?: Record<string, unknown>;
}

interface Reference {
  reference: string;
  display?: string;
}

/** Mirrors mobile `ScreenerViewModel.sourceMetaTag`. */
function managingLocationTag(
  resource: string,
  facilityId: string,
  facilityName?: string,
) {
  return {
    system: `http://example.org/fhir/StructureDefinition/${resource}-managingLocation`,
    code: `Location/${facilityId}`,
    ...(facilityName ? { display: facilityName } : {}),
  };
}

function managingLocationExtension(
  resource: string,
  facilityId: string,
  facilityName?: string,
) {
  return {
    url: `http://example.org/fhir/StructureDefinition/${resource}-managingLocation`,
    valueReference: {
      reference: `Location/${facilityId}`,
      ...(facilityName ? { display: facilityName } : {}),
    },
  };
}

function uuid(): string {
  // crypto.randomUUID is available in Node 18+ and all modern browsers.
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  // Fallback — shouldn't happen in our runtimes.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface BundleEntry {
  fullUrl: string;
  resource: Record<string, unknown>;
  request: { method: "POST" | "PUT"; url: string };
}

export interface TransactionBundle {
  resourceType: "Bundle";
  type: "transaction";
  entry: BundleEntry[];
}

/**
 * Builds a FHIR transaction Bundle with Encounter + QuestionnaireResponse +
 * one Observation per answered item.
 */
export function buildLabSubmissionBundle(
  ctx: SubmissionContext,
): TransactionBundle {
  const {
    form,
    row,
    patientId,
    practitionerId,
    facilityId,
    facilityName,
    originalEncounterId,
    derivedAnswers,
  } = ctx;

  const answered = extractAnswers(form, row);

  // Merge in server-computed answers (e.g. Measles final classification).
  // Forced entries inject even when enableWhen would otherwise hide the item.
  if (derivedAnswers) {
    const all = indexItems(form.questionnaire);
    const indexByLinkId = new Map(answered.map((a, i) => [a.item.linkId, i]));
    for (const [linkId, val] of Object.entries(derivedAnswers)) {
      const item = all.get(linkId);
      if (!item) continue;
      const coerced: CoercedAnswer = {
        fhir: { valueString: val.display },
        normalised: val.code,
        display: val.display,
      };
      const idx = indexByLinkId.get(linkId);
      if (idx !== undefined) {
        answered[idx] = { item, answer: coerced };
      } else if (val.force) {
        answered.push({ item, answer: coerced });
      }
    }
  }

  const now = new Date().toISOString();
  const patientRef: Reference = { reference: `Patient/${patientId}` };
  const practitionerRef: Reference | undefined = practitionerId
    ? { reference: `Practitioner/${practitionerId}` }
    : undefined;

  const encounterId = uuid();
  const qrId = uuid();
  const encounterRef: Reference = { reference: `Encounter/${encounterId}` };

  /* Encounter — references the original case-information encounter as
   * partOf so reports can chain the lab encounter back to its case. */
  const encounter: Record<string, unknown> = {
    resourceType: "Encounter",
    id: encounterId,
    status: "finished",
    subject: patientRef,
    reasonCode: [{ coding: [{ code: form.encounterReason }] }],
    identifier: [
      {
        system: "system-creation",
        value: now,
        type: {
          coding: [
            {
              system: "system-creation",
              code: "system_creation",
              display: "System Creation",
            },
          ],
          text: now,
        },
      },
    ],
    period: { start: now, end: now },
  };
  if (originalEncounterId) {
    encounter.partOf = { reference: `Encounter/${originalEncounterId}` };
  }
  if (practitionerRef) {
    encounter.participant = [{ individual: practitionerRef }];
  }
  if (facilityId) {
    encounter.meta = {
      tag: [managingLocationTag("encounter", facilityId, facilityName)],
    };
    encounter.extension = [
      managingLocationExtension("encounter", facilityId, facilityName),
    ];
  }

  /* QuestionnaireResponse */
  const qrItems = answered.map(({ item, answer }) => ({
    linkId: item.linkId,
    ...(item.text ? { text: item.text } : {}),
    answer: answer.fhirValues ?? [answer.fhir],
  }));

  const qr: Record<string, unknown> = {
    resourceType: "QuestionnaireResponse",
    id: qrId,
    status: "completed",
    questionnaire: form.questionnaireUrl,
    authored: now,
    subject: patientRef,
    encounter: encounterRef,
    item: qrItems,
  };
  if (practitionerRef) qr.author = practitionerRef;
  if (facilityId) {
    qr.meta = {
      tag: [managingLocationTag("questionnaire", facilityId, facilityName)],
    };
    qr.extension = [
      managingLocationExtension("questionnaire", facilityId, facilityName),
    ];
  }

  /* Observations — one per answered item, keyed on the questionnaire's
   * own linkId so downstream consumers can join on the same identifier
   * the questionnaire defines (mirrors the mobile FHIR engine output). */
  const observations: BundleEntry[] = answered.map(({ item, answer }) => {
    const id = uuid();
    const obsDisplay = labelFor(item);
    const obs: Record<string, unknown> = {
      resourceType: "Observation",
      id,
      status: "final",
      code: {
        coding: [
          {
            system: "http://snomed.info/sct",
            code: item.linkId,
            display: obsDisplay,
          },
        ],
        text: obsDisplay,
      },
      subject: patientRef,
      encounter: encounterRef,
      issued: now,
      // Merge the coerced answer value as the Observation.value[X].
      ...mapAnswerToObservationValue(item, answer),
    };
    if (practitionerRef) obs.performer = [practitionerRef];
    if (facilityId) {
      obs.meta = {
        tag: [managingLocationTag("observation", facilityId, facilityName)],
      };
      obs.extension = [
        managingLocationExtension("observation", facilityId, facilityName),
      ];
    }
    return {
      fullUrl: `Observation/${id}`,
      resource: obs,
      request: { method: "PUT", url: `Observation/${id}` },
    };
  });

  // PUT with client-assigned IDs (rather than POST + server-assigned IDs)
  // so the IDs we generate are the IDs HAPI stores under. Without this,
  // HAPI ignores the `id` we set on each resource on POST and assigns its
  // own — meaning the `Encounter/<id>` references this builder writes
  // into QR/Observations point at non-existent resources, and any later
  // GET against those references 404s. Mirrors what the mobile FHIR
  // engine sync does and is what the meeting-notes "QR relation" rules
  // expected.
  const entries: BundleEntry[] = [
    {
      fullUrl: `Encounter/${encounterId}`,
      resource: encounter,
      request: { method: "PUT", url: `Encounter/${encounterId}` },
    },
    {
      fullUrl: `QuestionnaireResponse/${qrId}`,
      resource: qr,
      request: { method: "PUT", url: `QuestionnaireResponse/${qrId}` },
    },
    ...observations,
  ];

  // Optional Patient touch — bumps Patient.meta.lastUpdated so reporting
  // pipelines see the patient as recently active. Caller controls whether
  // to include this and what fields to mutate (see lib/patient-update.ts).
  if (ctx.patientUpdate && typeof ctx.patientUpdate.id === "string") {
    entries.push({
      fullUrl: `Patient/${ctx.patientUpdate.id}`,
      resource: ctx.patientUpdate,
      request: { method: "PUT", url: `Patient/${ctx.patientUpdate.id}` },
    });
  }

  return {
    resourceType: "Bundle",
    type: "transaction",
    entry: entries,
  };
}

/**
 * Map a coerced questionnaire answer to the equivalent Observation.value[X].
 * Mobile's QuestionnaireHelper.codingQuestionnaire writes valueDateTime for
 * dates and valueString for everything else — and that's what the Superset
 * SQL reports (`final_class_obs.value.string`, `measles_igm_obs.value.string`,
 * etc.) join against. We follow the same rule so admin submissions show up
 * in the data warehouse alongside mobile entries.
 */
function mapAnswerToObservationValue(
  item: QuestionnaireItem,
  answer: CoercedAnswer,
): Record<string, unknown> {
  if (item.type === "date" || item.type === "dateTime") {
    const iso = answer.normalised;
    // Append midnight UTC so HAPI accepts it as dateTime.
    const dt = iso.length === 10 ? `${iso}T00:00:00+00:00` : iso;
    return { valueDateTime: dt };
  }
  return { valueString: answer.display };
}

