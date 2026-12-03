import { NextRequest, NextResponse } from "next/server";
import { forbidden, resolveUserProfile, unauthorized, verifyToken, type UserProfile } from "./server-auth";
import { canAccess } from "./roles";
import { agentLabel, validateCallLog, type CallLogPayload } from "./call-centre";
import { CallLogNotFoundError } from "./fhir-call-centre";
import { type FvdArea, FvdAreaError } from "./fhir-fvd-alerts";
import { rumourScopeFor } from "./fhir-rumours";
import { FVD_FIELDS, fvdFormFor, fvdFormOf, siteLevelFor, type SiteLevel } from "./fvd-alerts";

export interface FvdSession {
  token: string;
  profile: UserProfile;
  /** null = whole country. */
  area: FvdArea | null;
  level: SiteLevel;
  agent?: string;
}

/** The caller's session for the FVD alert routes, or the response that refuses it. */
export async function fvdSession(req: NextRequest): Promise<FvdSession | NextResponse> {
  const session = await verifyToken(req);
  if (!session) return unauthorized();
  const profile = await resolveUserProfile(session);
  if (!canAccess(profile.roles, "FVD_ALERTS")) return forbidden("Alert Management access required");
  const scope = rumourScopeFor(profile);
  if (scope === undefined) return forbidden("Your account has no county or sub-county assigned");
  const loc = profile.locationInfo;
  const area: FvdArea | null = scope && {
    scope,
    ...(loc?.countyName ? { county: { id: loc.county, name: loc.countyName } } : {}),
    ...(loc?.subCountyName ? { subCounty: { id: loc.subCounty, name: loc.subCountyName } } : {}),
  };
  const p = session.payload;
  const name = [p.given_name, p.family_name].filter(Boolean).join(" ") || undefined;
  return { token: session.raw, profile, area, level: siteLevelFor(area), agent: agentLabel(name, p.preferred_username) };
}

/** A valid alert from the request body, or the 400 response explaining what is wrong. */
export async function fvdFromBody(
  req: NextRequest,
  opts: { newAlert?: { level: SiteLevel; receivedBy?: string } } = {},
): Promise<CallLogPayload | NextResponse> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { answers, locations } = (body ?? {}) as Partial<CallLogPayload>;
  const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!isRecord(answers) || !isRecord(locations ?? {})) {
    return NextResponse.json({ error: "Body must have answers and locations" }, { status: 400 });
  }
  const payload: CallLogPayload = { answers: {}, locations: {} };
  for (const [k, v] of Object.entries(answers)) {
    if (typeof v === "string" || typeof v === "number") payload.answers[k] = String(v);
  }
  for (const [k, v] of Object.entries(locations ?? {})) {
    const loc = v as { id?: unknown; name?: unknown };
    if (typeof loc?.id === "string" && typeof loc?.name === "string") payload.locations[k] = { id: loc.id, name: loc.name };
  }
  // Who received the alert is whoever is logged in, not what the form sent.
  if (opts.newAlert?.receivedBy) payload.answers[FVD_FIELDS.receivedBy] = opts.newAlert.receivedBy;
  const errors = validateCallLog(payload, opts.newAlert ? fvdFormFor(opts.newAlert.level) : fvdFormOf(payload));
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: "Some answers need attention", errors }, { status: 400 });
  }
  return payload;
}

export function fvdError(tag: string, err: unknown): NextResponse {
  if (err instanceof CallLogNotFoundError) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  if (err instanceof FvdAreaError) return NextResponse.json({ error: err.message }, { status: 403 });
  console.error(`[fvd-alerts] ${tag} failed:`, (err as Error).message);
  return NextResponse.json({ error: (err as Error).message }, { status: 502 });
}
