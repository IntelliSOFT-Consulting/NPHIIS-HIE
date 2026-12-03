// Client-safe types and form logic for Outbreak Response > Alert Management
// ("fvd-alert-notification.json"). The FHIR access lives in `fhir-fvd-alerts.ts` (server-only).
// The answers work like the Alert Log's (call-centre.ts), so its form logic is reused.

import fvdForm from "@/questionnaires/fvd-alert-notification.json";
import { type CallLogPayload, type LocationAnswer, callLogItems } from "./call-centre";
import type { FhirQuestionnaire, QuestionnaireItem } from "./questionnaires";

// Copied verbatim from the mobile app (nphiis/src/main/assets/fvd-alert-notification.json);
// keep them in sync so both save and read the same answers.
export const FVD_MOBILE_FORM = fvdForm as unknown as FhirQuestionnaire;

/** Encounter.reasonCode and Patient identifier system (mobile CaseTypes / CaseSlugs.FVD_ALERT). */
export const FVD_REASON = "FVD Alert Notification";
export const FVD_SYSTEM = "fvd-alert-notification";

export const FVD_FIELDS = {
  reference: "fvd-reference",
  date: "fvd-notification-date",
  time: "fvd-time",
  receivedBy: "fvd-received-by",
  source: "fvd-source",
  reporterName: "fvd-reporter-name",
  reporterPhone: "fvd-reporter-phone",
  county: "a4-county",
  subCounty: "a3-sub-county",
  ward: "a2-ward",
  village: "fvd-village",
  facility: "fvd-facility",
  nature: "fvd-alert-nature",
  caseName: "fvd-case-name",
  sex: "929966324957",
  symptoms: "fvd-symptoms",
  eventDescription: "fvd-event-description",
  conclusion: "fvd-conclusion",
  verifier: "fvd-verifier",
  officerName: "fvd-officer-name",
  officerDate: "fvd-officer-date",
} as const;

/** The reporting site is asked once per level of user; `user_role` picks the group on mobile. */
export const USER_ROLE = "user_role";
export const SITE_GROUP = "151479012557";
const SITE_LEVELS = {
  facility_level: { role: "VACCINATOR", suffix: "" },
  sub_county_level: { role: "SUBCOUNTY_DISEASE_SURVEILLANCE_OFFICER", suffix: "_sub_county" },
  county_level: { role: "COUNTY_DISEASE_SURVEILLANCE_OFFICER", suffix: "_county" },
  national_level: { role: "ADMINISTRATOR", suffix: "_national" },
} as const;
export type SiteLevel = keyof typeof SITE_LEVELS;
export const SITE_LEVEL_IDS = Object.keys(SITE_LEVELS) as SiteLevel[];

export const siteRole = (level: SiteLevel): string => SITE_LEVELS[level].role;

/** linkIds of a level's reporting-site location questions. */
export function siteLocationIds(level: SiteLevel) {
  const s = SITE_LEVELS[level].suffix;
  return { county: `294367770999${s}`, subCounty: `819946803642${s}`, ward: `819943434${s}`, facility: `819946803677${s}` };
}

/** Hidden questions the mobile app fills in; kept as they are when an alert is edited here. */
export const HIDDEN_LINK_IDS: ReadonlySet<string> = new Set([
  USER_ROLE,
  "user_facility",
  "user_ward",
  "user_sub_county",
  "user_county",
  ...SITE_LEVEL_IDS.map((l) => `438862163919${SITE_LEVELS[l].suffix}`),
]);

function webItems(items: QuestionnaireItem[], level: SiteLevel): QuestionnaireItem[] {
  return items
    .filter((it) => !HIDDEN_LINK_IDS.has(it.linkId))
    .filter((it) => it.linkId === level || !(it.linkId in SITE_LEVELS))
    .map((it) => {
      const out = { ...it, ...(it.item ? { item: webItems(it.item, level) } : {}) };
      // Shown on its own here, not through the hidden user_role answer.
      if (it.linkId === level) delete out.enableWhen;
      return out;
    });
}

const forms = new Map<SiteLevel, FhirQuestionnaire>();

/** The form for one level of reporting site. */
export function fvdFormFor(level: SiteLevel): FhirQuestionnaire {
  let form = forms.get(level);
  if (!form) {
    form = { ...FVD_MOBILE_FORM, item: webItems(FVD_MOBILE_FORM.item ?? [], level) };
    forms.set(level, form);
  }
  return form;
}

/** The level whose reporting-site questions are answered; national when none is. */
export function siteLevelOf(linkIds: Iterable<string>): SiteLevel {
  const ids = new Set(Array.from(linkIds));
  return (
    SITE_LEVEL_IDS.find((l) => ids.has(l)) ??
    SITE_LEVEL_IDS.find((l) => Object.values(siteLocationIds(l)).some((id) => ids.has(id))) ??
    "national_level"
  );
}

export function fvdFormOf(payload: Pick<CallLogPayload, "answers" | "locations">): FhirQuestionnaire {
  return fvdFormFor(siteLevelOf([...Object.keys(payload.answers), ...Object.keys(payload.locations)]));
}

export interface UserArea {
  county?: LocationAnswer;
  subCounty?: LocationAnswer;
}

/** The reporting-site level of a user with this area (null: whole country). */
export function siteLevelFor(area: UserArea | null): SiteLevel {
  if (area?.subCounty) return "sub_county_level";
  if (area?.county) return "county_level";
  return "national_level";
}

/** A new alert's locations for an area-limited user: their own county and sub-county, which cannot be changed. */
export function areaLocations(area: UserArea | null): Record<string, LocationAnswer> {
  const out: Record<string, LocationAnswer> = {};
  if (!area) return out;
  const site = siteLocationIds(siteLevelFor(area));
  for (const [ids, loc] of [
    [[FVD_FIELDS.county, site.county], area.county],
    [[FVD_FIELDS.subCounty, site.subCounty], area.subCounty],
  ] as const) {
    if (loc) for (const id of ids) out[id] = loc;
  }
  return out;
}

function optionsOf(linkId: string): Array<{ code: string; display: string }> {
  return (callLogItems(FVD_MOBILE_FORM).get(linkId)?.answerOption ?? [])
    .map((o) => o.valueCoding)
    .filter((c): c is { code: string; display: string } => Boolean(c));
}
export const CONCLUSION_OPTIONS = optionsOf(FVD_FIELDS.conclusion);
export const NATURE_OPTIONS = optionsOf(FVD_FIELDS.nature);

/** One row of the alert list. */
export interface FvdAlertSummary {
  patientId: string;
  /** Given by the server shortly after saving (KEN-…-FVD-001). */
  epid?: string;
  reference?: string;
  receivedAt?: string;
  receivedBy?: string;
  source?: string;
  nature?: string;
  /** The case's name, or what the public health event is. */
  subject?: string;
  county?: string;
  subCounty?: string;
  village?: string;
  symptoms?: string;
  conclusion?: string;
}

export interface FvdAlert extends CallLogPayload {
  summary: FvdAlertSummary;
}
