import { beforeAll, describe, expect, it } from "vitest";
import { type CallLogPayload, callLogItems, cleanPayload, validateCallLog } from "./call-centre";
import { areaLocations, fvdFormFor, siteLevelOf } from "./fvd-alerts";

process.env.FHIR_BASE_URL = "http://hapi.internal:8080/fhir";
let mod: typeof import("./fhir-fvd-alerts");
let core: typeof import("./fhir-call-centre");
beforeAll(async () => {
  core = await import("./fhir-call-centre");
  mod = await import("./fhir-fvd-alerts");
});

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const busia = { id: "c1", name: "Busia" };
const teso = { id: "s1", name: "Teso North" };
const ward = { id: "w1", name: "Malaba" };

const alert: CallLogPayload = {
  answers: {
    "fvd-notification-date": "2026-11-26",
    "fvd-time": "11:20",
    "fvd-received-by": "Jane Officer",
    "fvd-source": "walk-in",
    "fvd-anonymous": "yes",
    // Not asked of an anonymous reporter: must not be saved.
    "fvd-reporter-name": "left over",
    "fvd-village": "Kibra",
    "fvd-alert-nature": "case",
    "fvd-case-name": "Jane  Akinyi Otieno",
    "929966324957": "female",
    "fvd-symptoms": "fever;vomiting",
    "fvd-conclusion": "in-progress",
    "fvd-officer-name": "Jane Officer",
    "fvd-officer-date": "2026-11-26",
  },
  locations: {
    "a4-county": busia,
    "a3-sub-county": teso,
    "294367770999_county": busia,
    "819946803642_county": teso,
    "819943434_county": ward,
  },
};

const create = (p = alert) =>
  core
    .buildCreateBundle(p, { now: new Date("2026-11-26T08:30:00Z"), newId: ids() }, mod.fvdKind("county_level"))
    .entry.map((e) => e.resource!);

describe("FVD alert form", () => {
  it("shows only the user's reporting-site level, and every section", () => {
    const items = callLogItems(fvdFormFor("county_level"));
    expect(items.has("294367770999_county")).toBe(true);
    expect(items.has("294367770999_national")).toBe(false);
    expect(items.has("user_role")).toBe(false);
    expect(items.has("fvd-notification-date")).toBe(true);
    expect((fvdFormFor("national_level").item ?? []).map((g) => g.text?.[0])).toEqual("ABCDEFGH".split(""));
  });

  it("accepts a complete alert and names what is missing", () => {
    const form = fvdFormFor("county_level");
    expect(validateCallLog(alert, form)).toEqual({});
    const { "fvd-conclusion": _c, ...answers } = alert.answers;
    expect(Object.keys(validateCallLog({ ...alert, answers }, form))).toEqual(["fvd-conclusion"]);
    // A public health event needs a description, not a case name.
    const event = { ...alert, answers: { ...alert.answers, "fvd-alert-nature": "non-case-(public-health-event)" } };
    expect(Object.keys(validateCallLog(event, form))).toEqual(["fvd-event-description"]);
    expect(cleanPayload(event, form).answers["fvd-case-name"]).toBeUndefined();
  });

  it("gives area-limited users their own area in the site and the location", () => {
    expect(areaLocations({ county: busia })).toEqual({ "a4-county": busia, "294367770999_county": busia });
    expect(Object.keys(areaLocations({ county: busia, subCounty: teso })).sort()).toEqual(
      ["294367770999_sub_county", "819946803642_sub_county", "a3-sub-county", "a4-county"].sort(),
    );
    expect(areaLocations(null)).toEqual({});
  });
});

describe("saving", () => {
  it("saves the record as the mobile app does", () => {
    const [patient, encounter, response, ...obs] = create();
    expect(patient.identifier[1]).toMatchObject({ system: "fvd-alert-notification", value: encounter.id });
    expect(patient.name).toEqual([{ family: "Otieno", given: ["Jane", "Akinyi"] }]);
    expect(patient.gender).toBe("female");
    expect(patient.address[0]).toMatchObject({ state: "Teso North", city: "Busia" });
    expect(encounter.reasonCode[0].coding[0].code).toBe("FVD Alert Notification");
    const byCode = Object.fromEntries(obs.map((o) => [o.code.coding[0].code, o.valueString]));
    expect(byCode).toMatchObject({ "fvd-symptoms": "Fever, Vomiting", "a3-sub-county": "Teso North", "fvd-conclusion": "In progress" });
    expect(byCode["fvd-reporter-name"]).toBeUndefined();
    // Mobile shows the reporting site by user_role.
    const site = response.item[0];
    expect(site.item[0]).toMatchObject({ linkId: "user_role", answer: [{ valueString: "COUNTY_DISEASE_SURVEILLANCE_OFFICER" }] });
    expect(site.item.map((i: { linkId: string }) => i.linkId)).toContain("county_level");
  });

  it("names a public health event after its place", () => {
    expect(mod.fvdPerson({ answers: { "fvd-village": "Kibra" }, locations: {} }).name).toEqual([{ family: "Alert", given: ["Kibra"] }]);
  });

  it("reads back what it saved, and keeps hidden mobile answers on edit", () => {
    const [patient, , response, ...observations] = create();
    const kind = mod.fvdKind();
    const back = core.payloadFromResponse(response, kind);
    expect(back.locations).toEqual(alert.locations);
    expect(back.answers["fvd-symptoms"]).toBe("fever;vomiting");
    expect(siteLevelOf(Object.keys(back.locations))).toBe("county_level");

    const site = response.item[0];
    site.item[0].answer[0].valueString = "COUNTY_DISEASE_SURVEILLANCE_OFFICER";
    site.item.push({ linkId: "user_county", answer: [{ valueString: "c1" }] });
    const group = site.item.find((i: { linkId: string }) => i.linkId === "county_level");
    group.item.push({ linkId: "438862163919_county", answer: [{ valueCoding: { code: "Public" } }] });
    const edited = { ...back, answers: { ...back.answers, "fvd-conclusion": "validated" } };
    const bundle = core.buildUpdateBundle(
      { patient, encounter: null, encounterId: "e", response, observations },
      edited,
      { newId: ids() },
      kind,
    );
    const saved = bundle.entry.map((e) => e.resource).find((r) => r?.resourceType === "QuestionnaireResponse")!;
    const text = JSON.stringify(saved.item);
    for (const id of ["user_role", "user_county", "438862163919_county"]) expect(text.split(`"${id}"`).length).toBe(2);
    // Only the changed answer is rewritten; nothing is deleted.
    const changed = bundle.entry.filter((e) => e.resource?.resourceType === "Observation");
    expect(changed.map((e) => e.resource!.valueString)).toEqual(["Validated"]);
    expect(bundle.entry.some((e) => e.request.method === "DELETE")).toBe(false);
  });
});

describe("area", () => {
  const area = { scope: { subCounty: "Teso North" }, county: busia, subCounty: teso };
  it("refuses an alert outside the user's own area", () => {
    expect(() => mod.assertInArea(alert, area)).not.toThrow();
    expect(() => mod.assertInArea(alert, null)).not.toThrow();
    const other = { ...alert, locations: { ...alert.locations, "a3-sub-county": { id: "s2", name: "Matayos" } } };
    expect(() => mod.assertInArea(other, area)).toThrow("own area");
    // Right name, someone else's id.
    const forged = { ...alert, locations: { ...alert.locations, "a4-county": { id: "c9", name: "Busia" } } };
    expect(() => mod.assertInArea(forged, area)).toThrow("own area");
  });
});
