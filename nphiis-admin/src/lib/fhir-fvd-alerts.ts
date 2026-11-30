// FVD alerts in HAPI, saved the way the mobile app saves an "FVD Alert Notification"
// (AddClientViewModel.kt, FVD_ALERT). Same record shape as the alert logs, so the saving and
// reading is fhir-call-centre.ts; hie-auth gives each alert an EPID (…-FVD-001).
// County and sub-county officers see only alerts located in their own area.

import type { CallLogPayload, LocationAnswer } from "./call-centre";
import {
  type AlertKind,
  CallLogNotFoundError,
  EPID_SYSTEM,
  createCallLog,
  idsAnswering,
  idsMatching,
  intersect,
  latestByCode,
  loadCallLog,
  obsValue,
  officialEpid,
  payloadFromObservations,
  payloadFromResponse,
  receivedAt,
  saveUpdate,
  subjectId,
} from "./fhir-call-centre";
import { FHIR_BASE_URL, searchAll, searchPage } from "./fhir-search";
import { type RumourScope, inScope, sameName } from "./fhir-rumours";
import {
  type FvdAlert,
  type FvdAlertSummary,
  type SiteLevel,
  FVD_FIELDS as F,
  FVD_MOBILE_FORM,
  FVD_REASON,
  FVD_SYSTEM,
  HIDDEN_LINK_IDS,
  SITE_GROUP,
  SITE_LEVEL_IDS,
  USER_ROLE,
  fvdFormFor,
  fvdFormOf,
  siteLevelOf,
  siteRole,
} from "./fvd-alerts";

type Resource = Record<string, any>;
const OBSERVATION_PAGE_SIZE = 1000;

/** "Jane Akinyi Otieno" → family Otieno; a public health event is "<village, facility or sub-county> Alert". */
export function fvdPerson(payload: CallLogPayload): Pick<Resource, "name" | "gender" | "telecom" | "address"> {
  const answer = (id: string) => payload.answers[id]?.trim() || undefined;
  const county = payload.locations[F.county]?.name;
  const subCounty = payload.locations[F.subCounty]?.name;
  const words = answer(F.caseName)?.split(/\s+/);
  const place = answer(F.village) ?? answer(F.facility) ?? subCounty;
  const name: Resource = words
    ? { family: words[words.length - 1], ...(words.length > 1 ? { given: words.slice(0, -1) } : {}) }
    : { family: "Alert", ...(place ? { given: [place] } : {}) };
  const sex = answer(F.sex);
  const line = [subCounty, county].filter((v): v is string => !!v);
  return {
    name: [name],
    gender: sex ? (sex === "male" || sex === "female" ? sex : "unknown") : undefined,
    // The form has no phone for the case itself, so telecom is left out.
    telecom: undefined,
    address: line.length
      ? [{ ...(subCounty ? { state: subCounty } : {}), ...(county ? { city: county } : {}), line }]
      : undefined,
  };
}

/** Adds the mobile form's hidden answers: the saved ones, or the user_role its reporting site needs. */
export function withHiddenAnswers(items: Resource[], old?: Resource[]): Resource[] {
  const merge = (next: Resource[], prev: Resource[]): Resource[] => {
    const out = [...next];
    for (const p of prev) {
      const i = out.findIndex((x) => x.linkId === p.linkId);
      if (HIDDEN_LINK_IDS.has(p.linkId)) {
        if (i < 0) out.push(p);
      } else if (p.item?.length) {
        const children = merge(i < 0 ? [] : out[i].item ?? [], p.item);
        if (i >= 0) out[i] = { ...out[i], item: children };
        // A group kept only because it held hidden answers.
        else if (children.length && !SITE_LEVEL_IDS.includes(p.linkId as SiteLevel)) out.push({ ...p, item: children });
      }
    }
    return out;
  };
  const merged = old ? merge(items, old) : items;
  return merged.map((g) => {
    if (g.linkId !== SITE_GROUP) return g;
    const children: Resource[] = g.item ?? [];
    if (children.some((c) => c.linkId === USER_ROLE)) return g;
    const role = siteRole(siteLevelOf(children.map((c) => c.linkId)));
    return { ...g, item: [{ linkId: USER_ROLE, text: "User Role", answer: [{ valueString: role }] }, ...children] };
  });
}

export function fvdKind(level: SiteLevel = "national_level"): AlertKind {
  return {
    system: FVD_SYSTEM,
    reason: FVD_REASON,
    newForm: fvdFormFor(level),
    formFor: fvdFormOf,
    formForLinkIds: (ids) => fvdFormFor(siteLevelOf(ids)),
    person: fvdPerson,
    finishItems: withHiddenAnswers,
  };
}

export class FvdAreaError extends Error {
  constructor() {
    super("The alert must be located in your own area");
    this.name = "FvdAreaError";
  }
}

/** The user's own county and sub-county (by id and name); null = whole country. */
export interface FvdArea {
  scope: RumourScope;
  county?: LocationAnswer;
  subCounty?: LocationAnswer;
}

export function assertInArea(payload: CallLogPayload, area: FvdArea | null): void {
  if (!area) return;
  const matches = (linkId: string, own?: LocationAnswer) => {
    if (!own) return true;
    const picked = payload.locations[linkId];
    return !!picked && sameName(picked.name, own.name) && (!own.id || picked.id === own.id);
  };
  if (!matches(F.county, area.county) || !matches(F.subCounty, area.subCounty)) throw new FvdAreaError();
}

/* ── Reading ────────────────────────────────────────────────────────────── */

const SUMMARY_CODES = [
  F.reference, F.date, F.time, F.receivedBy, F.source, F.nature, F.caseName, F.eventDescription,
  F.county, F.subCounty, F.village, F.symptoms, F.conclusion,
];

const SEARCH_CODES = [
  F.reference, F.caseName, F.eventDescription, F.reporterName, F.reporterPhone, F.receivedBy, F.verifier,
  F.officerName, F.county, F.subCounty, F.ward, F.village, F.facility,
];

export function toFvdSummary(patient: Resource, observations: Resource[]): FvdAlertSummary {
  const latest = latestByCode(observations);
  const value = (code: string) => {
    const o = latest.get(code);
    return o ? obsValue(o) : undefined;
  };
  return {
    patientId: patient.id,
    epid: officialEpid(patient),
    reference: value(F.reference),
    receivedAt: receivedAt(value(F.date), value(F.time)) ?? patient.meta?.lastUpdated,
    receivedBy: value(F.receivedBy),
    source: value(F.source),
    nature: value(F.nature),
    subject: value(F.caseName) ?? value(F.eventDescription),
    county: value(F.county) ?? patient.address?.[0]?.city,
    subCounty: value(F.subCounty) ?? patient.address?.[0]?.state,
    village: value(F.village),
    symptoms: value(F.symptoms),
    conclusion: value(F.conclusion),
  };
}

async function loadInScope(patientId: string, scope: RumourScope | null, token: string) {
  const log = await loadCallLog(patientId, token, FVD_SYSTEM);
  // Out-of-scope alerts are reported as missing so their existence isn't leaked.
  if (!inScope(log.patient, scope)) throw new CallLogNotFoundError(patientId);
  return log;
}

export async function getFvdAlert(patientId: string, scope: RumourScope | null, token: string): Promise<FvdAlert> {
  const log = await loadInScope(patientId, scope, token);
  const kind = fvdKind();
  const payload = log.response ? payloadFromResponse(log.response, kind) : payloadFromObservations(log.observations, kind);
  return { ...payload, summary: toFvdSummary(log.patient, log.observations) };
}

export async function createFvdAlert(
  payload: CallLogPayload,
  ctx: { practitionerId?: string; level: SiteLevel; area: FvdArea | null },
  token: string,
): Promise<string> {
  assertInArea(payload, ctx.area);
  return createCallLog(payload, { practitionerId: ctx.practitionerId }, token, fvdKind(ctx.level));
}

export async function updateFvdAlert(
  patientId: string,
  payload: CallLogPayload,
  ctx: { practitionerId?: string; area: FvdArea | null },
  token: string,
): Promise<void> {
  const log = await loadInScope(patientId, ctx.area?.scope ?? null, token);
  assertInArea(payload, ctx.area);
  await saveUpdate(log, payload, { practitionerId: ctx.practitionerId }, token, fvdKind());
}

export interface FvdQuery {
  page: number;
  pageSize: number;
  search?: string;
  /** Option codes. */
  conclusion?: string;
  nature?: string;
}

export interface FvdPage {
  alerts: FvdAlertSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/** One page of alerts, newest first. Search and filters resolve to ids first. */
export async function listFvdAlerts(token: string, scope: RumourScope | null, query: FvdQuery): Promise<FvdPage> {
  const { page, pageSize } = query;
  const sets = await Promise.all([
    query.search ? idsMatching(query.search, token, SEARCH_CODES, EPID_SYSTEM) : undefined,
    query.conclusion ? idsAnswering(F.conclusion, query.conclusion, token, FVD_MOBILE_FORM) : undefined,
    query.nature ? idsAnswering(F.nature, query.nature, token, FVD_MOBILE_FORM) : undefined,
  ]);
  let only: Set<string> | undefined;
  for (const s of sets) if (s) only = intersect(only, s);
  if (only && only.size === 0) return { alerts: [], total: 0, page, pageSize };

  const params = new URLSearchParams({
    identifier: `${FVD_SYSTEM}|`,
    "active:not": "false",
    _sort: "-_lastUpdated",
    _count: String(pageSize),
    _offset: String((page - 1) * pageSize),
    _total: "accurate",
  });
  if (scope?.subCounty) params.set("address-state", scope.subCounty);
  else if (scope?.county) params.set("address-city", scope.county);
  if (only) params.set("_id", Array.from(only).join(","));

  const { resources, total } = await searchPage<Resource>("Patient", params, token);
  // HAPI matches address names by prefix; drop near-misses so other areas' alerts never show.
  const patients = resources.filter((p) => p.id && inScope(p, scope));
  if (patients.length === 0) return { alerts: [], total, page, pageSize };

  const observations = await searchAll<Resource>(
    `${FHIR_BASE_URL}/Observation?${new URLSearchParams({
      subject: patients.map((p) => `Patient/${p.id}`).join(","),
      code: SUMMARY_CODES.join(","),
      _count: String(OBSERVATION_PAGE_SIZE),
    })}`,
    token,
  );
  const bySubject = new Map<string, Resource[]>();
  for (const o of observations) bySubject.set(subjectId(o), [...(bySubject.get(subjectId(o)) ?? []), o]);
  return { alerts: patients.map((p) => toFvdSummary(p, bySubject.get(p.id) ?? [])), total, page, pageSize };
}
