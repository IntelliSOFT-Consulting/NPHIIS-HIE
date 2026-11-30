import { NextRequest, NextResponse } from "next/server";
import { fvdError, fvdFromBody, fvdSession } from "@/lib/fvd-alerts-auth";
import { getFvdAlert, updateFvdAlert } from "@/lib/fhir-fvd-alerts";

type Context = { params: Promise<{ id: string }> };

/** One alert with its answers, to view or edit. */
export async function GET(req: NextRequest, context: Context) {
  const auth = await fvdSession(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await context.params;
  try {
    return NextResponse.json(await getFvdAlert(id, auth.area?.scope ?? null, auth.token));
  } catch (err) {
    return fvdError("read", err);
  }
}

/** Save an edited alert (verification and conclusion included). */
export async function PUT(req: NextRequest, context: Context) {
  const auth = await fvdSession(req);
  if (auth instanceof NextResponse) return auth;
  const payload = await fvdFromBody(req);
  if (payload instanceof NextResponse) return payload;
  const { id } = await context.params;
  try {
    await updateFvdAlert(id, payload, { practitionerId: auth.profile.practitionerId, area: auth.area }, auth.token);
    return NextResponse.json({ patientId: id });
  } catch (err) {
    return fvdError("update", err);
  }
}
