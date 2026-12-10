// Bulk upload of VHF contact daily follow ups (the mobile "VHF Contact Follow Up" form,
// vhf-contact-follow-up.json) for one case's contacts.
//
// The template is a CSV with one row per contact still under follow up, pre-filled with the
// contact's ID number, name and today's follow-up day and date; the other columns are the
// form's questions. Each uploaded row is matched to a contact of the case by ID number and
// checked against the form (required answers, skip logic, ranges, formats) and the mobile
// rules (day N falls N days after the date of contact; a day is recorded once). Nothing is
// saved unless every row passes.

import Papa from "papaparse";
import followUpForm from "@/questionnaires/vhf-contact-follow-up.json";
import { csvHeaderFor, flattenItems, type FhirQuestionnaire, type QuestionnaireItem } from "./questionnaires";
import { extractAnswers, hasFormValues, RowMappingError } from "./lab-submission";
import { addDays, FOLLOW_UP_WINDOW_DAYS, L, type Answers, type AnswerValue } from "./vhf-contacts";

export const FOLLOW_UP_QUESTIONNAIRE = followUpForm as unknown as FhirQuestionnaire;
const FORM = { questionnaire: FOLLOW_UP_QUESTIONNAIRE };

/** Matches a row to its contact. */
export const ID_COLUMN = "id_number";
/** For reading the sheet only: the upload ignores these. */
export const REFERENCE_COLUMNS = ["contact_id", "contact_name"] as const;

/** Statuses whose follow up is over: no more daily records. */
const CLOSED = new Set(["completed", "converted", "died", "transferred"]);

export interface FollowUpContact {
  encounterId: string;
  patientId: string;
  name: string;
  contactId: string | null;
  /** The person's ID numbers (any type: national ID, passport, birth certificate). */
  idNumbers: string[];
  status: string;
  /** Date of contact; null when it was not captured (day 0 is then the registration date). */
  exposureDate: string | null;
  dayZero: string;
  daysSinceExposure: number;
  /** Days 0-21 already followed up. */
  recordedDays: number[];
}

export interface RowError {
  /** Spreadsheet row number (the header is row 1). */
  row: number;
  column?: string;
  message: string;
}

export interface ReadyFollowUp {
  row: number;
  contact: FollowUpContact;
  day: number;
  date: string;
  answers: Answers;
}

export interface CheckedUpload {
  ready: ReadyFollowUp[];
  errors: RowError[];
  /** Rows with no answers (template rows left blank). */
  skipped: number;
}

/** The form's question columns, in form order. */
export function formColumns(): string[] {
  return flattenItems(FOLLOW_UP_QUESTIONNAIRE).map(csvHeaderFor);
}

const headerOf = (linkId: string) => {
  const item = flattenItems(FOLLOW_UP_QUESTIONNAIRE).find((i) => i.linkId === linkId);
  return item ? csvHeaderFor(item) : linkId;
};

/** Screening intake (hie-auth): the traveller's ID number, typed by identification type. */
const SCREENING_PERSON_ID = "/identifier/screening-patient";
/** Screening numbers, not ID numbers (mobile FormFields.Vhf.SCREENED_SYSTEMS, hie-auth SCREENING_NUMBER_SYSTEMS). */
const SCREENING_NUMBER_SYSTEMS = new Set(["vhf-screening-number", "vhf-screened", "screened"]);

/** True for an identifier that holds a person's ID number rather than a record link, stamp or screening number. */
export function isPersonIdSystem(system = ""): boolean {
  if (system.endsWith(SCREENING_PERSON_ID)) return true;
  if (system.startsWith("http")) return false; // EPID, Case ID, registry links
  return system !== "system-creation" && !system.endsWith("-case-information") && !SCREENING_NUMBER_SYSTEMS.has(system);
}

/** The person's ID numbers, of any type captured (national-id, passport, birth-certificate, screening). */
export function personIdNumbers(p: { identifier?: Array<{ system?: string; value?: string }> } | undefined): string[] {
  return Array.from(new Set((p?.identifier ?? []).filter((i) => i.value && isPersonIdSystem(i.system)).map((i) => String(i.value))));
}

/** ID numbers compare without spaces, dashes or case ("12 345-678" = "12345678"). */
export const idKey = (v: string | undefined | null) => (v ?? "").replace(/[\s-]/g, "").toUpperCase();

export const kenyaToday = (now = new Date()) => new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

const isOpen = (c: FollowUpContact) => !CLOSED.has(c.status);

/**
 * The template for a case: one row per contact under follow up that has an ID number, with
 * today's day and date filled in when today is in the 21 days and not yet recorded.
 */
export function followUpTemplateCsv(contacts: FollowUpContact[], today: string): string {
  const columns = formColumns();
  const dayCol = headerOf(L.followUpDay);
  const dateCol = headerOf(L.followUpDate);
  const rows = contacts
    .filter((c) => isOpen(c) && c.idNumbers.length)
    .sort((a, b) => (a.contactId ?? a.name).localeCompare(b.contactId ?? b.name))
    .map((c) => {
      const day = c.daysSinceExposure;
      const prefill = day >= 0 && day <= FOLLOW_UP_WINDOW_DAYS && !c.recordedDays.includes(day) && addDays(c.dayZero, day) === today;
      const row: Record<string, string> = { [ID_COLUMN]: c.idNumbers[0], contact_id: c.contactId ?? "", contact_name: c.name };
      for (const col of columns) row[col] = "";
      if (prefill) {
        row[dayCol] = String(day);
        row[dateCol] = today;
      }
      return row;
    });
  return Papa.unparse({ fields: [ID_COLUMN, ...REFERENCE_COLUMNS, ...columns], data: rows.map((r) => [ID_COLUMN, ...REFERENCE_COLUMNS, ...columns].map((f) => r[f])) }) + "\n";
}

/** Contacts of the case left out of the template because they have no ID number. */
export function contactsWithoutId(contacts: FollowUpContact[]): FollowUpContact[] {
  return contacts.filter((c) => isOpen(c) && !c.idNumbers.length);
}

/** A form answer as vhf-contacts writes it (choice codes, numbers, dates, text). */
function toAnswerValues(item: QuestionnaireItem, coded: { fhir: Record<string, unknown>; fhirValues?: Record<string, unknown>[] }): AnswerValue[] {
  return (coded.fhirValues ?? [coded.fhir]).map((v) => {
    if (v.valueCoding) return { code: String((v.valueCoding as { code: string }).code) };
    if (v.valueInteger !== undefined) return Number(v.valueInteger);
    if (v.valueDecimal !== undefined) return Number(v.valueDecimal);
    if (v.valueDate !== undefined) return String(v.valueDate);
    return String(v.valueString ?? "");
  });
}

/** Rows that answer at least one question; blank template rows are skipped. */
const answered = (row: Record<string, string>) => hasFormValues(FORM, row);

/**
 * Checks every row of an upload against the case's contacts and the form. [rows] are the
 * sheet's rows keyed by header (Papa.parse with header: true), in sheet order.
 */
export function checkFollowUpRows(rows: Array<Record<string, string>>, contacts: FollowUpContact[], today: string): CheckedUpload {
  const byId = new Map<string, FollowUpContact[]>();
  for (const c of contacts) {
    for (const id of Array.from(new Set(c.idNumbers.map(idKey)))) {
      if (id) byId.set(id, [...(byId.get(id) ?? []), c]);
    }
  }
  const ready: ReadyFollowUp[] = [];
  const errors: RowError[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;

  rows.forEach((raw, i) => {
    const row = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.trim(), String(v ?? "").trim()]));
    const rowNumber = i + 2;
    if (!answered(row)) {
      skipped++;
      return;
    }
    const fail = (message: string, column?: string) => errors.push({ row: rowNumber, column, message });

    const id = idKey(row[ID_COLUMN]);
    if (!id) return fail("Enter the contact's ID number", ID_COLUMN);
    const matches = byId.get(id) ?? [];
    if (!matches.length) return fail(`No contact of this case has ID number ${row[ID_COLUMN]}`, ID_COLUMN);
    if (matches.length > 1) {
      return fail(`ID number ${row[ID_COLUMN]} belongs to ${matches.length} contacts of this case (${matches.map((m) => m.contactId ?? m.name).join(", ")}); record this follow up on the board`, ID_COLUMN);
    }
    const contact = matches[0];
    if (!isOpen(contact)) return fail(`${contact.name}'s follow up has ended (${contact.status}); no more daily records`, ID_COLUMN);

    let extracted;
    try {
      extracted = extractAnswers(FORM, row);
    } catch (e) {
      if (e instanceof RowMappingError) return fail(e.message, e.column);
      throw e;
    }
    const answers: Answers = {};
    for (const { item, answer } of extracted) answers[item.linkId] = toAnswerValues(item, answer);

    const day = Number(answers[L.followUpDay]?.[0]);
    const date = String(answers[L.followUpDate]?.[0] ?? "");
    if (date > today) return fail("Date of follow up cannot be in the future", headerOf(L.followUpDate));
    // As on mobile, when the date of contact is known: not before it, and day N is N days after it.
    if (contact.exposureDate) {
      if (date < contact.dayZero) {
        return fail(`Date of follow up cannot be before the date of contact (${contact.dayZero})`, headerOf(L.followUpDate));
      }
      const expected = addDays(contact.dayZero, day);
      if (expected !== date) {
        return fail(`Day ${day} falls on ${expected}, but the date of follow up is ${date}. Correct the day or the date`, headerOf(L.followUpDay));
      }
    }
    if (contact.recordedDays.includes(day)) return fail(`Day ${day} follow up of ${contact.name} is already recorded`, headerOf(L.followUpDay));
    const key = `${contact.encounterId}|${day}`;
    if (seen.has(key)) return fail(`Day ${day} of ${contact.name} is also on row ${seen.get(key)}`, headerOf(L.followUpDay));
    seen.set(key, rowNumber);

    const deathDate = String(answers["vhf-follow-up-death-date"]?.[0] ?? "");
    if (deathDate && deathDate > date) return fail("Date of death cannot be after the date of follow up", headerOf("vhf-follow-up-death-date"));

    ready.push({ row: rowNumber, contact, day, date, answers });
  });

  return { ready, errors, skipped };
}
