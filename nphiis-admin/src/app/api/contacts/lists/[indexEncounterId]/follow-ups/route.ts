import { NextRequest, NextResponse } from "next/server";
import { contactsError, contactsSession } from "@/lib/contacts-auth";
import { buildBoard, followUpContacts, postTransaction, refreshCaseList } from "@/lib/fhir-contacts";
import { checkFollowUpRows, contactsWithoutId, followUpTemplateCsv, kenyaToday } from "@/lib/follow-up-upload";
import { buildFollowUpAnswersBundle } from "@/lib/vhf-contacts";

const MAX_ROWS = 2000;

type Params = { params: Promise<{ indexEncounterId: string }> };

/** The follow-up template of a case: { csv, withoutId[] } (contacts left out for lack of an ID number). */
export async function GET(req: NextRequest, context: Params) {
  const s = await contactsSession(req);
  if (s instanceof NextResponse) return s;
  const { indexEncounterId } = await context.params;
  try {
    const contacts = await followUpContacts(await refreshCaseList(s.token, indexEncounterId), s.token, s.scope);
    return NextResponse.json({
      csv: followUpTemplateCsv(contacts, kenyaToday()),
      withoutId: contactsWithoutId(contacts).map((c) => ({ name: c.name, contactId: c.contactId })),
    });
  } catch (err) {
    return contactsError("follow-up template", err);
  }
}

/**
 * Checks, then saves, a sheet of daily follow ups for a case's contacts.
 * Body { rows: Array<Record<header, value>>, save?: boolean }. Without save (or when any row
 * fails) nothing is written and the check is returned; with save and no errors every row is
 * recorded and the refreshed board returned.
 */
export async function POST(req: NextRequest, context: Params) {
  const s = await contactsSession(req);
  if (s instanceof NextResponse) return s;
  const { indexEncounterId } = await context.params;
  const body = (await req.json().catch(() => null)) as { rows?: unknown; save?: unknown } | null;
  if (!body || !Array.isArray(body.rows)) return NextResponse.json({ error: "No rows in the upload" }, { status: 400 });
  if (body.rows.length > MAX_ROWS) return NextResponse.json({ error: `Upload at most ${MAX_ROWS} rows at a time` }, { status: 400 });
  const rows = body.rows.map((r) =>
    Object.fromEntries(Object.entries(r && typeof r === "object" ? (r as Record<string, unknown>) : {}).map(([k, v]) => [k, v == null ? "" : String(v)])),
  );
  try {
    const contacts = await followUpContacts(await refreshCaseList(s.token, indexEncounterId), s.token, s.scope);
    const checked = checkFollowUpRows(rows, contacts, kenyaToday());
    const summary = {
      ready: checked.ready.map((r) => ({ row: r.row, name: r.contact.name, contactId: r.contact.contactId, day: r.day, date: r.date })),
      errors: checked.errors,
      skipped: checked.skipped,
    };
    if (body.save !== true || checked.errors.length || !checked.ready.length) return NextResponse.json({ saved: 0, ...summary });

    const facility = s.profile.locationInfo?.facility
      ? { id: s.profile.locationInfo.facility, name: s.profile.locationInfo.facilityName ?? s.profile.locationInfo.facility }
      : undefined;
    const now = new Date();
    let saved = 0;
    for (const r of checked.ready) {
      try {
        await postTransaction(
          buildFollowUpAnswersBundle({ patientId: r.contact.patientId, contactEncounterId: r.contact.encounterId }, r.day, r.answers, {
            practitionerId: s.profile.practitionerId,
            facility,
            now,
          }),
          s.token,
        );
        saved++;
      } catch (err) {
        // Rows before this one are saved; uploading the same sheet again reports them as already recorded.
        const board = await buildBoard(await refreshCaseList(s.token, indexEncounterId), s.token, s.scope);
        return NextResponse.json(
          { saved, error: `Row ${r.row} (${r.contact.name}, day ${r.day}) could not be saved: ${(err as Error).message}`, board },
          { status: 502 },
        );
      }
    }
    const board = await buildBoard(await refreshCaseList(s.token, indexEncounterId), s.token, s.scope);
    return NextResponse.json({ saved, ...summary, board });
  } catch (err) {
    return contactsError("follow-up upload", err);
  }
}
