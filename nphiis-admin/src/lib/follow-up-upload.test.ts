import { describe, expect, it } from "vitest";
import Papa from "papaparse";
import {
  checkFollowUpRows,
  contactsWithoutId,
  followUpTemplateCsv,
  formColumns,
  ID_COLUMN,
  isPersonIdSystem,
  type FollowUpContact,
} from "./follow-up-upload";
import { buildFollowUpAnswersBundle, VHF_FOLLOW_UP_REASON } from "./vhf-contacts";


const TODAY = "2026-12-07";

const contact = (over: Partial<FollowUpContact> = {}): FollowUpContact => ({
  encounterId: "enc-1",
  patientId: "pat-1",
  name: "Jane Wanjiru",
  contactId: "KEN-047-001-2026-VHF-001-C001",
  idNumbers: ["12345678"],
  status: "active",
  exposureDate: "2026-12-01",
  dayZero: "2026-12-01",
  daysSinceExposure: 6,
  recordedDays: [1, 2],
  ...over,
});

/** A complete, valid row: alive, no symptoms, temperatures not taken. */
const row = (over: Record<string, string> = {}): Record<string, string> => ({
  [ID_COLUMN]: "12345678",
  contact_name: "Jane Wanjiru",
  day_of_follow_up: "6",
  date_of_follow_up: "2026-12-07",
  contact_status_today: "alive",
  symptomatic: "no",
  temperature_am_taken: "no",
  temperature_pm_taken: "no",
  volunteer_chp_name: "Peter Otieno",
  volunteer_chp_mobile_number: "0712345678",
  follow_up_approach: "physical-visit",
  ...over,
});

const check = (rows: Array<Record<string, string>>, contacts = [contact()]) => checkFollowUpRows(rows, contacts, TODAY);

describe("follow-up template", () => {
  it("lists open contacts with an ID number and pre-fills today when it is due", () => {
    const csv = followUpTemplateCsv(
      [
        contact(),
        contact({ encounterId: "enc-2", name: "Done Person", status: "completed", idNumbers: ["999"] }),
        contact({ encounterId: "enc-3", name: "No Id", idNumbers: [] }),
        contact({ encounterId: "enc-4", name: "Seen Today", idNumbers: ["555"], recordedDays: [6] }),
      ],
      TODAY,
    );
    const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.meta.fields).toEqual([ID_COLUMN, "contact_id", "contact_name", ...formColumns()]);
    expect(parsed.data.map((r) => r.contact_name)).toEqual(["Jane Wanjiru", "Seen Today"]);
    expect(parsed.data[0]).toMatchObject({ [ID_COLUMN]: "12345678", day_of_follow_up: "6", date_of_follow_up: TODAY });
    // Day 6 already recorded: nothing pre-filled.
    expect(parsed.data[1]).toMatchObject({ day_of_follow_up: "", date_of_follow_up: "" });
  });

  it("reports open contacts left out for lack of an ID number", () => {
    expect(contactsWithoutId([contact(), contact({ name: "No Id", idNumbers: [] })]).map((c) => c.name)).toEqual(["No Id"]);
  });
});

describe("checkFollowUpRows", () => {
  it("accepts a complete row and returns the form's answers", () => {
    const r = check([row()]);
    expect(r.errors).toEqual([]);
    expect(r.ready).toHaveLength(1);
    expect(r.ready[0]).toMatchObject({ row: 2, day: 6, date: "2026-12-07" });
    expect(r.ready[0].answers).toMatchObject({
      "vhf-follow-up-day": [6],
      "vhf-follow-up-date": ["2026-12-07"],
      "vhf-follow-up-contact-status": [{ code: "alive" }],
      "vhf-follow-up-symptomatic": [{ code: "no" }],
      "vhf-follow-up-approach": [{ code: "physical-visit" }],
    });
  });

  it("matches the ID number ignoring spaces, dashes and case, and skips blank rows", () => {
    const r = check([row({ [ID_COLUMN]: " 1234-5678 " }), { [ID_COLUMN]: "12345678", contact_name: "Jane Wanjiru" }]);
    expect(r.errors).toEqual([]);
    expect(r.ready).toHaveLength(1);
    expect(r.skipped).toBe(1);
  });

  it("asks for symptomatic when contact status is left blank (enableWhen exists = false)", () => {
    const r = check([row({ contact_status_today: "", symptomatic: "" })]);
    expect(r.errors.map((e) => e.message).join()).toMatch(/Contact status today/);
    const r2 = check([row({ symptomatic: "" })]);
    expect(r2.errors[0].message).toMatch(/Symptomatic/);
  });

  it("needs a date of death, not symptoms, when the contact died", () => {
    const died = row({ contact_status_today: "died", symptomatic: "", temperature_am_taken: "", temperature_pm_taken: "" });
    expect(check([died]).errors[0].message).toMatch(/Date of death/);
    const ok = check([{ ...died, date_of_death: "2026-12-06" }]);
    expect(ok.errors).toEqual([]);
    expect(ok.ready[0].answers["vhf-follow-up-symptomatic"]).toBeUndefined();
    expect(check([{ ...died, date_of_death: "2026-12-07", date_of_follow_up: "2026-12-07" }]).errors).toEqual([]);
  });

  it("takes several symptoms and asks for the bleeding site and the referral", () => {
    const sick = row({ symptomatic: "yes", symptoms_tick_all_that_apply: "fever; Headache; unexplained-bleeding" });
    const messages = check([sick]).errors.map((e) => e.message);
    expect(messages[0]).toMatch(/Hemorrhage/);
    const withSite = { ...sick, hemorrhage_specify_site: "gums" };
    expect(check([withSite]).errors[0].message).toMatch(/Referred to hospital/);
    const ok = check([{ ...withSite, referred_to_hospital: "yes", referred_to_health_facility: "KNH" }]);
    expect(ok.errors).toEqual([]);
    expect(ok.ready[0].answers["vhf-follow-up-symptoms"]).toEqual([{ code: "fever" }, { code: "headache" }, { code: "unexplained-bleeding" }]);
  });

  it("asks for the referral when a temperature is 38 °C or more (numeric enableWhen)", () => {
    const hot = row({ temperature_am_taken: "yes", temperature_am_c: "38.4" });
    expect(check([hot]).errors[0].message).toMatch(/Referred to hospital/);
    const mild = row({ temperature_am_taken: "yes", temperature_am_c: "37.2" });
    expect(check([mild]).errors).toEqual([]);
  });

  it("applies the form's ranges and formats", () => {
    expect(check([row({ temperature_am_taken: "yes", temperature_am_c: "47" })]).errors[0].message).toMatch(/between 30 and 45/);
    expect(check([row({ day_of_follow_up: "22" })]).errors[0].message).toMatch(/between 0 and 21/);
    expect(check([row({ volunteer_chp_mobile_number: "12345" })]).errors[0].message).toMatch(/valid phone number/);
    expect(check([row({ volunteer_chp_email_address: "not-an-email" })]).errors[0].message).toMatch(/valid email/);
    expect(check([row({ follow_up_approach: "teleport" })]).errors[0].message).toMatch(/not a valid option/);
  });

  it("applies the mobile day and date rules", () => {
    expect(check([row({ day_of_follow_up: "5" })]).errors[0].message).toMatch(/Day 5 falls on 2026-12-06/);
    expect(check([row({ day_of_follow_up: "7", date_of_follow_up: "2026-12-08" })]).errors[0].message).toMatch(/future/);
    expect(check([row({ day_of_follow_up: "2", date_of_follow_up: "2026-12-03" })]).errors[0].message).toMatch(/already recorded/);
    const dup = check([row(), row()]);
    expect(dup.errors).toEqual([expect.objectContaining({ row: 3, message: expect.stringMatching(/also on row 2/) })]);
  });

  it("skips the day/date rule when the date of contact was not captured (as mobile)", () => {
    const r = check([row({ day_of_follow_up: "3" })], [contact({ exposureDate: null })]);
    expect(r.errors).toEqual([]);
  });

  it("refuses unknown IDs, shared IDs and closed follow ups", () => {
    expect(check([row({ [ID_COLUMN]: "000" })]).errors[0].message).toMatch(/No contact of this case/);
    const twins = [contact(), contact({ encounterId: "enc-2", contactId: "C002" })];
    expect(check([row()], twins).errors[0].message).toMatch(/belongs to 2 contacts/);
    expect(check([row()], [contact({ status: "converted" })]).errors[0].message).toMatch(/has ended/);
    expect(check([row({ [ID_COLUMN]: "" })]).errors[0].message).toMatch(/Enter the contact's ID number/);
  });

  it("reports every bad row with its sheet row number", () => {
    const r = check([row(), row({ [ID_COLUMN]: "000" }), row({ follow_up_approach: "" })]);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4]);
    expect(r.ready).toHaveLength(1);
  });
});

describe("buildFollowUpAnswersBundle", () => {
  it("writes the follow up as mobile does: child Encounter, response, one Observation per answer", () => {
    const { ready } = check([row({ symptomatic: "yes", symptoms_tick_all_that_apply: "fever;headache", temperature_am_taken: "yes", temperature_am_c: "37.5", referred_to_hospital: "no" })]);
    expect(ready).toHaveLength(1);
    const bundle = buildFollowUpAnswersBundle({ patientId: "pat-1", contactEncounterId: "enc-1" }, ready[0].day, ready[0].answers, {
      practitionerId: "prac-1",
      now: new Date("2026-12-07T08:00:00Z"),
    });
    const [enc, qr, ...obs] = bundle.entry.map((e) => e.resource as Record<string, any>);
    expect(enc).toMatchObject({
      resourceType: "Encounter",
      partOf: { reference: "Encounter/enc-1" },
      subject: { reference: "Patient/pat-1" },
      reasonCode: [{ coding: [{ code: VHF_FOLLOW_UP_REASON }] }],
    });
    expect(qr.resourceType).toBe("QuestionnaireResponse");
    expect(qr.encounter).toEqual({ reference: `Encounter/${enc.id}` });
    const byCode = Object.fromEntries(obs.map((o) => [o.code.coding[0].code, o.valueString]));
    expect(byCode).toMatchObject({
      "vhf-follow-up-day": "6",
      "vhf-follow-up-date": "2026-12-07",
      "vhf-follow-up-symptomatic": "Yes",
      "vhf-follow-up-symptoms": "Fever, Headache",
      "vhf-follow-up-temperature-am": "37.5",
      "vhf-follow-up-tracer-phone": "0712345678",
    });
    expect(obs.every((o) => o.encounter.reference === `Encounter/${enc.id}`)).toBe(true);
  });
});

describe("isPersonIdSystem", () => {
  it("keeps ID numbers and drops record links, stamps and screening numbers", () => {
    for (const s of ["national-id", "passport", "birth-certificate", "http://nphiis.health.go.ke/fhir/identifier/screening-patient"]) {
      expect(isPersonIdSystem(s)).toBe(true);
    }
    for (const s of ["system-creation", "vhf-case-information", "vhf-screening-number", "vhf-screened", "screened", "http://hie.org/identifiers/EPID"]) {
      expect(isPersonIdSystem(s)).toBe(false);
    }
  });
});
