import { NextRequest, NextResponse } from "next/server";
import { fvdError, fvdFromBody, fvdSession } from "@/lib/fvd-alerts-auth";
import { createFvdAlert, listFvdAlerts } from "@/lib/fhir-fvd-alerts";
import { parsePaging } from "@/lib/pagination";

/** One page of FVD alerts in the caller's area. */
export async function GET(req: NextRequest) {
  const auth = await fvdSession(req);
  if (auth instanceof NextResponse) return auth;
  const params = req.nextUrl.searchParams;
  const search = (params.get("q") ?? "").trim();
  const conclusion = params.get("conclusion") ?? "";
  const nature = params.get("nature") ?? "";
  try {
    return NextResponse.json(
      await listFvdAlerts(auth.token, auth.area?.scope ?? null, {
        ...parsePaging(params),
        ...(search ? { search } : {}),
        ...(conclusion ? { conclusion } : {}),
        ...(nature ? { nature } : {}),
      }),
    );
  } catch (err) {
    return fvdError("list", err);
  }
}

/** Log an FVD alert. */
export async function POST(req: NextRequest) {
  const auth = await fvdSession(req);
  if (auth instanceof NextResponse) return auth;
  const payload = await fvdFromBody(req, { newAlert: { level: auth.level, receivedBy: auth.agent } });
  if (payload instanceof NextResponse) return payload;
  try {
    const patientId = await createFvdAlert(
      payload,
      { practitionerId: auth.profile.practitionerId, level: auth.level, area: auth.area },
      auth.token,
    );
    return NextResponse.json({ patientId }, { status: 201 });
  } catch (err) {
    return fvdError("create", err);
  }
}
