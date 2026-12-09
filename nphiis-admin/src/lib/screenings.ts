// Client-safe types for screened people. The FHIR access lives in
// `fhir-screenings.ts` (server-only).

import type { SpecimenStatus } from './specimens';

export const SCREENING_OUTCOMES = ['cleared', 'referred', 'suspected'] as const;
export type ScreeningOutcome = (typeof SCREENING_OUTCOMES)[number];

export const SCREENING_OUTCOME_LABEL: Record<ScreeningOutcome, string> = {
  cleared: 'Cleared',
  referred: 'Referred',
  suspected: 'Suspected',
};

export function isScreeningOutcome(value: unknown): value is ScreeningOutcome {
  return SCREENING_OUTCOMES.includes(value as ScreeningOutcome);
}

/** How far a screened person has gone: screened only, a VHF case, specimen at NPHL, result back. */
export const FOLLOW_UP_STAGES = ['screened', 'case', 'specimen', 'result'] as const;
export type FollowUpStage = (typeof FOLLOW_UP_STAGES)[number];

export const FOLLOW_UP_LABEL: Record<FollowUpStage, string> = {
  screened: 'Screened only',
  case: 'VHF case',
  specimen: 'Specimen at NPHL',
  result: 'Lab result',
};

export const SCREENING_TYPES = ['entry', 'exit'] as const;
export type ScreeningType = (typeof SCREENING_TYPES)[number];

export const SCREENING_TYPE_LABEL: Record<ScreeningType, string> = {
  entry: 'Entry',
  exit: 'Exit',
};

export interface Trip {
  country: string;
  city?: string;
  departureDate?: string;
  arrivalDate?: string;
  purpose?: string;
}

type CodeLabel = { code: string; label?: string | null };

/** Secondary screening as sent by the screening system (hie-auth screening-supplement.ts). Every field is optional. */
export interface SecondaryScreening {
  screenedAt?: string;
  reasonsForReferral?: CodeLabel[];
  reasonOther?: string | null;
  outcome?: CodeLabel | null;
  temperature?: { celsius?: number | null; measured?: boolean };
  symptomOnsetDate?: string | null;
  symptoms?: Array<{ code: string; label?: string | null; answer: string }>;
  otherSymptom?: string | null;
  clinicalObservations?: string | null;
  exposures?: Array<{ code: string; question?: string | null; answer: string }>;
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
}

/** Referral as sent by the screening system. Every field is optional. */
export interface Referral {
  referredAt?: string;
  referredFrom?: { name?: string };
  facility?: { name?: string; mflCode?: string | null };
  type?: CodeLabel | null;
  transportReference?: string | null;
  patientStatus?: CodeLabel[];
  chiefComplaints?: string | null;
  physicalExam?: string | null;
  vitals?: { temperatureCelsius?: number | null; spo2?: number | null; bloodPressure?: string | null; pulse?: number | null; respiratoryRate?: number | null };
  medicalHistory?: string | null;
  currentMedication?: string | null;
  allergies?: string | null;
  labTests?: string | null;
  clinicalDiagnosis?: string | null;
  nextOfKin?: { relationship?: string | null; name?: string | null; phone?: string | null };
  referringClinician?: string | null;
}

export interface Screening {
  id: string;
  officerRemarks?: string[];
  secondaryScreening?: SecondaryScreening;
  referral?: Referral;
  /** The Screening No. this screening was taken under. */
  screeningNumber?: string;
  /** True when the number was matched to this screening by order, not recorded on it. */
  numberInferred?: boolean;
  screenedAt?: string;
  /** Responses saved before exit screening have no tag and are entry. */
  screeningType: ScreeningType;
  outcome?: ScreeningOutcome;
  pointOfEntry?: string;
  pointOfEntryType?: string;
  temperatureCelsius?: number;
  /** Symptoms answered "present", with onset date when given. */
  symptoms: Array<{ code: string; onsetDate?: string; note?: string }>;
  hasTravelled?: boolean;
  trips: Trip[];
}

export interface ScreenedSpecimen {
  specimenId: string;
  label: string;
  status?: SpecimenStatus;
  statusText?: string;
  result?: string;
  submittedAt?: string;
}

export interface ScreenedPerson {
  patientId: string;
  screeningNumbers: string[];
  name?: string;
  gender?: string;
  birthDate?: string;
  phone?: string;
  nationality?: string;
  county?: string;
  subCounty?: string;
  /** Travel documents and IDs, e.g. "Passport 40350008". */
  identifiers: string[];
  /** Newest first. Empty when the person was screened on the mobile app only. */
  screenings: Screening[];
  epid?: string;
  specimens: ScreenedSpecimen[];
  stage: FollowUpStage;
  lastActivity?: string;
}
