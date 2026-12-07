const BASE = "http://nphiis.health.go.ke/fhir";

/** Nested screening intake (secondary assessment, referral) stored on the QuestionnaireResponse. */
export const SCREENING_INTAKE_SUPPLEMENT_URL = `${BASE}/StructureDefinition/screening-intake-supplement`;

export const SECONDARY_SYMPTOM_ANSWERS = ["yes", "no", "unknown"] as const;
export const EXPOSURE_ANSWERS = ["yes", "no", "unknown"] as const;

export type CodeLabel = { code: string; label?: string | null };

export type SecondaryScreeningPayload = {
    screenedAt?: string;
    reasonsForReferral?: CodeLabel[];
    reasonOther?: string | null;
    outcome?: CodeLabel | null;
    temperature?: { celsius?: number | null; measured?: boolean };
    symptomOnsetDate?: string | null;
    symptoms?: Array<{ code: string; label?: string | null; answer: (typeof SECONDARY_SYMPTOM_ANSWERS)[number] }>;
    otherSymptom?: string | null;
    clinicalObservations?: string | null;
    exposures?: Array<{ code: string; question?: string | null; answer: (typeof EXPOSURE_ANSWERS)[number] }>;
    exposureDetails?: string | null;
    lastExposureDate?: string | null;
    itinerary21d?: string | null;
    currentAddress?: string | null;
    destinationAddress?: string | null;
    alternateContact?: string | null;
    actionsTaken?: CodeLabel[];
    notification?: { at?: string; notifiedPerson?: string | null } | null;
    alertRegisterId?: string | null;
    officer?: string | null;
};

export type ReferralPayload = {
    referredAt?: string;
    referredFrom?: { name?: string; code?: string | null };
    facility?: { name?: string; mflCode?: string | null };
    type?: CodeLabel | null;
    transportReference?: string | null;
    patientStatus?: CodeLabel[];
    chiefComplaints?: string | null;
    physicalExam?: string | null;
    vitals?: {
        temperatureCelsius?: number | null;
        spo2?: number | null;
        bloodPressure?: string | null;
        pulse?: number | null;
        respiratoryRate?: number | null;
    };
    medicalHistory?: string | null;
    currentMedication?: string | null;
    allergies?: string | null;
    labTests?: string | null;
    clinicalDiagnosis?: string | null;
    preferredLanguage?: string | null;
    nextOfKin?: { relationship?: string | null; name?: string | null; phone?: string | null };
    referringClinician?: string | null;
};

const isObj = (v: unknown): v is Record<string, any> =>
    v != null && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

function dateField(errors: string[], path: string, value: unknown, opts?: { required?: boolean }) {
    if (value == null) {
        if (opts?.required) errors.push(`${path} is required`);
        return;
    }
    if (!(isStr(value) && DATE_RE.test(value))) errors.push(`${path} must be YYYY-MM-DD`);
}

function datetimeField(errors: string[], path: string, value: unknown, opts?: { required?: boolean }) {
    if (value == null) {
        if (opts?.required) errors.push(`${path} is required`);
        return;
    }
    if (!(isStr(value) && DATETIME_RE.test(value))) errors.push(`${path} must be an ISO 8601 date/datetime`);
}

function codeLabelList(errors: string[], path: string, value: unknown) {
    if (value == null) return;
    if (!Array.isArray(value)) return errors.push(`${path} must be an array`);
    value.forEach((row, i) => {
        if (!isObj(row) || !isStr(row.code)) errors.push(`${path}[${i}].code is required`);
        if (row.label != null && typeof row.label !== "string") errors.push(`${path}[${i}].label must be a string when given`);
    });
}

function codeLabel(errors: string[], path: string, value: unknown) {
    if (value == null) return;
    if (!isObj(value) || !isStr(value.code)) errors.push(`${path}.code is required when ${path} is given`);
    if (isObj(value) && value.label != null && typeof value.label !== "string")
        errors.push(`${path}.label must be a string when given`);
}

function validateSecondary(errors: string[], ss: unknown) {
    if (ss == null) return;
    if (!isObj(ss)) return errors.push("secondaryScreening must be an object");
    datetimeField(errors, "secondaryScreening.screenedAt", ss.screenedAt);
    codeLabelList(errors, "secondaryScreening.reasonsForReferral", ss.reasonsForReferral);
    if (ss.reasonOther != null && typeof ss.reasonOther !== "string")
        errors.push("secondaryScreening.reasonOther must be a string when given");
    codeLabel(errors, "secondaryScreening.outcome", ss.outcome);
    if (ss.temperature != null) {
        if (!isObj(ss.temperature)) errors.push("secondaryScreening.temperature must be an object");
        else {
            if (ss.temperature.celsius != null && typeof ss.temperature.celsius !== "number")
                errors.push("secondaryScreening.temperature.celsius must be a number when given");
            if (ss.temperature.measured != null && typeof ss.temperature.measured !== "boolean")
                errors.push("secondaryScreening.temperature.measured must be a boolean when given");
        }
    }
    dateField(errors, "secondaryScreening.symptomOnsetDate", ss.symptomOnsetDate);
    dateField(errors, "secondaryScreening.lastExposureDate", ss.lastExposureDate);
    for (const key of ["otherSymptom", "clinicalObservations", "exposureDetails", "itinerary21d", "currentAddress", "destinationAddress", "alternateContact", "alertRegisterId", "officer"] as const) {
        if (ss[key] != null && typeof ss[key] !== "string") errors.push(`secondaryScreening.${key} must be a string when given`);
    }
    if (ss.symptoms != null) {
        if (!Array.isArray(ss.symptoms)) errors.push("secondaryScreening.symptoms must be an array");
        else
            ss.symptoms.forEach((s: any, i: number) => {
                const p = `secondaryScreening.symptoms[${i}]`;
                if (!isObj(s) || !isStr(s.code)) errors.push(`${p}.code is required`);
                else if (!(SECONDARY_SYMPTOM_ANSWERS as readonly string[]).includes(s.answer))
                    errors.push(`${p}.answer must be one of ${SECONDARY_SYMPTOM_ANSWERS.join(", ")}`);
            });
    }
    if (ss.exposures != null) {
        if (!Array.isArray(ss.exposures)) errors.push("secondaryScreening.exposures must be an array");
        else
            ss.exposures.forEach((e: any, i: number) => {
                const p = `secondaryScreening.exposures[${i}]`;
                if (!isObj(e) || !isStr(e.code)) errors.push(`${p}.code is required`);
                else if (!(EXPOSURE_ANSWERS as readonly string[]).includes(e.answer))
                    errors.push(`${p}.answer must be one of ${EXPOSURE_ANSWERS.join(", ")}`);
            });
    }
    codeLabelList(errors, "secondaryScreening.actionsTaken", ss.actionsTaken);
    if (ss.notification != null) {
        if (!isObj(ss.notification)) errors.push("secondaryScreening.notification must be an object");
        else {
            datetimeField(errors, "secondaryScreening.notification.at", ss.notification.at);
            if (ss.notification.notifiedPerson != null && typeof ss.notification.notifiedPerson !== "string")
                errors.push("secondaryScreening.notification.notifiedPerson must be a string when given");
        }
    }
}

function validateReferral(errors: string[], ref: unknown) {
    if (ref == null) return;
    if (!isObj(ref)) return errors.push("referral must be an object");
    datetimeField(errors, "referral.referredAt", ref.referredAt);
    if (ref.referredFrom != null) {
        if (!isObj(ref.referredFrom)) errors.push("referral.referredFrom must be an object");
        else if (ref.referredFrom.name != null && typeof ref.referredFrom.name !== "string")
            errors.push("referral.referredFrom.name must be a string when given");
    }
    if (ref.facility != null) {
        if (!isObj(ref.facility)) errors.push("referral.facility must be an object");
        else if (ref.facility.name != null && typeof ref.facility.name !== "string")
            errors.push("referral.facility.name must be a string when given");
    }
    codeLabel(errors, "referral.type", ref.type);
    codeLabelList(errors, "referral.patientStatus", ref.patientStatus);
    for (const key of [
        "transportReference",
        "chiefComplaints",
        "physicalExam",
        "medicalHistory",
        "currentMedication",
        "allergies",
        "labTests",
        "clinicalDiagnosis",
        "preferredLanguage",
        "referringClinician",
    ] as const) {
        if (ref[key] != null && typeof ref[key] !== "string") errors.push(`referral.${key} must be a string when given`);
    }
    if (ref.vitals != null) {
        if (!isObj(ref.vitals)) errors.push("referral.vitals must be an object");
        else {
            const t = ref.vitals.temperatureCelsius;
            if (t != null && !(typeof t === "number" && t >= 25 && t <= 45))
                errors.push("referral.vitals.temperatureCelsius must be a number between 25 and 45 when given");
        }
    }
    if (ref.nextOfKin != null && !isObj(ref.nextOfKin)) errors.push("referral.nextOfKin must be an object");
}

/** Validates optional top-level supplement fields on a screening intake body. */
export function screeningSupplementErrors(body: Record<string, unknown>): string[] {
    const errors: string[] = [];
    if (body.officerRemarks != null) {
        if (!Array.isArray(body.officerRemarks)) errors.push("officerRemarks must be an array");
        else if (!body.officerRemarks.every(isStr)) errors.push("officerRemarks must be an array of non-empty strings");
    }
    validateSecondary(errors, body.secondaryScreening);
    validateReferral(errors, body.referral);
    return errors;
}

type SupplementParts = {
    officerRemarks?: string[];
    secondaryScreening?: SecondaryScreeningPayload;
    referral?: ReferralPayload;
};

function jsonPart(name: string, value: unknown) {
    return { url: name, valueString: JSON.stringify(value) };
}

/** FHIR extensions on the screening QuestionnaireResponse for intake data not mapped to vhf-case items. */
export function screeningSupplementExtensions(parts: SupplementParts): any[] {
    const inner: any[] = [];
    if (parts.officerRemarks?.length) inner.push(jsonPart("officerRemarks", parts.officerRemarks));
    if (parts.secondaryScreening) inner.push(jsonPart("secondaryScreening", parts.secondaryScreening));
    if (parts.referral) inner.push(jsonPart("referral", parts.referral));
    if (!inner.length) return [];
    return [{ url: SCREENING_INTAKE_SUPPLEMENT_URL, extension: inner }];
}

export function supplementFromQuestionnaireResponse(qr: any): SupplementParts {
    const root = (qr?.extension ?? []).find((e: any) => e?.url === SCREENING_INTAKE_SUPPLEMENT_URL);
    if (!root?.extension?.length) return {};
    const out: SupplementParts = {};
    for (const part of root.extension) {
        if (typeof part?.valueString !== "string") continue;
        try {
            const parsed = JSON.parse(part.valueString);
            if (part.url === "officerRemarks" && Array.isArray(parsed)) out.officerRemarks = parsed;
            if (part.url === "secondaryScreening" && parsed && typeof parsed === "object") out.secondaryScreening = parsed;
            if (part.url === "referral" && parsed && typeof parsed === "object") out.referral = parsed;
        } catch {
            /* ignore corrupt stored JSON */
        }
    }
    return out;
}