'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowPathIcon, PlusIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';
import { useAuthedFetch } from '@/lib/auth-context';
import {
  FOLLOW_UP_LABEL,
  FOLLOW_UP_STAGES,
  SCREENING_OUTCOME_LABEL,
  SCREENING_OUTCOMES,
  SCREENING_TYPE_LABEL,
  SCREENING_TYPES,
  type FollowUpStage,
  type Referral,
  type ScreenedPerson,
  type ScreeningOutcome,
  type SecondaryScreening,
  type ScreeningType,
} from '@/lib/screenings';
import { SPECIMEN_STATUS_LABEL } from '@/lib/specimens';
import { Alert } from './ui/Alert';
import NewScreeningModal from './NewScreeningModal';
import { Select, TextInput } from './ui/Field';
import { TableSkeleton } from './ui/Skeleton';
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '@/lib/pagination';

const OUTCOME_FILTER = [
  { value: '', label: 'All outcomes' },
  ...SCREENING_OUTCOMES.map((o) => ({ value: o, label: SCREENING_OUTCOME_LABEL[o] })),
];

const OUTCOME_BADGE: Record<ScreeningOutcome, string> = {
  cleared: 'bg-emerald-100 text-emerald-800',
  referred: 'bg-amber-100 text-amber-800',
  suspected: 'bg-accent-50 text-accent-700',
};

const STAGE_BADGE: Record<FollowUpStage, string> = {
  screened: 'bg-gray-100 text-gray-700',
  case: 'bg-amber-100 text-amber-800',
  specimen: 'bg-sky-100 text-sky-800',
  result: 'bg-emerald-100 text-emerald-800',
};

const RESULT_BADGE: Record<string, string> = {
  Positive: 'bg-accent-50 text-accent-700',
  Negative: 'bg-emerald-100 text-emerald-800',
};

const FEVER_CELSIUS = 38;

function formatDate(iso?: string): string {
  return iso ? new Date(iso).toLocaleDateString() : '—';
}

function formatDateTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleString() : '—';
}

function symptomLabel(code: string): string {
  return code.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function matchesSearch(p: ScreenedPerson, term: string): boolean {
  if (!term) return true;
  const latest = p.screenings[0];
  return [
    ...p.screeningNumbers,
    ...p.identifiers,
    p.name,
    p.epid,
    p.phone,
    p.nationality,
    p.county,
    p.subCounty,
    latest?.pointOfEntry,
  ].some((v) => v?.toLowerCase().includes(term));
}

export default function ScreeningsView() {
  const authedFetch = useAuthedFetch();
  const [people, setPeople] = useState<ScreenedPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState<ScreeningOutcome | ''>('');
  const [type, setType] = useState<ScreeningType | ''>('');
  const [stage, setStage] = useState<FollowUpStage | ''>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [showNew, setShowNew] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await authedFetch('/api/screenings');
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setPeople(body.people as ScreenedPerson[]);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [authedFetch]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const stageCounts = useMemo(() => {
    const out = new Map<FollowUpStage, number>();
    for (const p of people) out.set(p.stage, (out.get(p.stage) ?? 0) + 1);
    return out;
  }, [people]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return people.filter(
      (p) =>
        (!outcome || p.screenings[0]?.outcome === outcome) &&
        (!type || p.screenings[0]?.screeningType === type) &&
        (!stage || p.stage === stage) &&
        matchesSearch(p, term),
    );
  }, [people, outcome, type, stage, search]);

  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  // Clamp so a page past the end (e.g. after narrowing the search) still shows rows.
  const page = Math.min(currentPage, totalPages);
  const pageRows = visible.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {!loading && people.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {FOLLOW_UP_STAGES.filter((s) => stageCounts.get(s)).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setStage(stage === s ? '' : s);
                setCurrentPage(1);
              }}
              className={`chip ${STAGE_BADGE[s]} ${stage === s ? 'ring-2 ring-nphi-600' : ''}`}
            >
              {FOLLOW_UP_LABEL[s]} · {stageCounts.get(s)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <TextInput
            placeholder="Search Screening No., name, ID, EPID, phone or point of entry"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
          />
        </div>
        <div className="sm:w-40">
          <Select
            value={type}
            onChange={(v) => {
              setType(v as ScreeningType | '');
              setCurrentPage(1);
            }}
            options={[
              { value: '', label: 'Entry & exit' },
              ...SCREENING_TYPES.map((t) => ({ value: t, label: `${SCREENING_TYPE_LABEL[t]} screening` })),
            ]}
          />
        </div>
        <div className="sm:w-48">
          <Select
            value={outcome}
            onChange={(v) => {
              setOutcome(v as ScreeningOutcome | '');
              setCurrentPage(1);
            }}
            options={OUTCOME_FILTER}
          />
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || refreshing}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50"
        >
          <ArrowPathIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            setShowNew(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-nphi-gradient text-sm font-medium text-white shadow-sm hover:opacity-95"
        >
          <PlusIcon className="h-4 w-4" />
          New Screening
        </button>
      </div>

      {showNew && (
        <NewScreeningModal
          onClose={() => setShowNew(false)}
          onSaved={(message) => {
            setShowNew(false);
            setNotice(message);
            refresh();
          }}
        />
      )}

      {openId && people.find((p) => p.patientId === openId) && (
        <PersonModal person={people.find((p) => p.patientId === openId)!} onClose={() => setOpenId(null)} />
      )}

      {loading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : (
        <div className="card overflow-hidden">
          {visible.length === 0 ? (
            <div className="text-center py-16 px-4">
              <ShieldCheckIcon className="mx-auto h-12 w-12 text-gray-300" />
              <p className="mt-3 text-sm font-medium text-nphi-900">No screened people</p>
              <p className="mt-1 text-sm text-gray-500">
                {people.length
                  ? 'Adjust the search or filters.'
                  : 'People screened at points of entry will appear here.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-nphi-100 text-sm">
                <thead className="bg-gray-50/80">
                  <tr className="text-left">
                    <th className="px-4 py-3 font-medium text-gray-600">Screened</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Type</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Screening No.</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Person</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Point of entry</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Outcome</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Temp / symptoms</th>
                    <th className="px-4 py-3 font-medium text-gray-600">Follow-up</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nphi-100">
                  {pageRows.map((p) => {
                    const latest = p.screenings[0];
                    const specimen = p.specimens[0];
                    return (
                      <tr
                          key={p.patientId}
                          onClick={() => setOpenId(p.patientId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && e.target === e.currentTarget) setOpenId(p.patientId);
                          }}
                          tabIndex={0}
                          aria-label={`Open screening details for ${p.name ?? 'this person'}`}
                          className="cursor-pointer hover:bg-nphi-50/40 focus:bg-nphi-50/60 focus:outline-none align-top"
                        >
                          <td className="px-4 py-3 whitespace-nowrap text-gray-800">
                            {formatDate(latest?.screenedAt ?? p.lastActivity)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {latest ? (
                              <span
                                className={`chip ${
                                  latest.screeningType === 'exit' ? 'bg-sky-100 text-sky-800' : 'bg-gray-100 text-gray-700'
                                }`}
                              >
                                {SCREENING_TYPE_LABEL[latest.screeningType]}
                              </span>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          <td
                            className="px-4 py-3 whitespace-nowrap font-mono text-xs text-gray-700"
                            title={p.screeningNumbers.join('\n')}
                          >
                            {p.screeningNumbers.length ? (
                              <>
                                {p.screeningNumbers[p.screeningNumbers.length - 1]}
                                {p.screeningNumbers.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenId(p.patientId);
                                    }}
                                    title={`Show all ${p.screeningNumbers.length} screening numbers`}
                                    className="ml-1.5 chip bg-gray-100 text-gray-600 font-sans hover:bg-nphi-100 hover:text-nphi-900"
                                  >
                                    +{p.screeningNumbers.length - 1}
                                  </button>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-4 py-3 text-gray-700">
                            <div>{p.name ?? '—'}</div>
                            <div className="text-xs text-gray-500">
                              {[p.nationality, p.identifiers[0]].filter(Boolean).join(' · ')}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-gray-700">
                            {latest ? (
                              (latest.pointOfEntry ?? '—')
                            ) : (
                              <span className="text-gray-400">Mobile app</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {latest?.outcome ? (
                              <span className={`chip whitespace-nowrap ${OUTCOME_BADGE[latest.outcome]}`}>
                                {SCREENING_OUTCOME_LABEL[latest.outcome]}
                              </span>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                            {latest ? (
                              <>
                                <span
                                  className={
                                    (latest.temperatureCelsius ?? 0) >= FEVER_CELSIUS
                                      ? 'font-semibold text-accent-700'
                                      : ''
                                  }
                                >
                                  {latest.temperatureCelsius != null
                                    ? `${latest.temperatureCelsius} °C`
                                    : '—'}
                                </span>
                                <span className="text-gray-500">
                                  {' · '}
                                  {latest.symptoms.length
                                    ? `${latest.symptoms.length} symptom${latest.symptoms.length === 1 ? '' : 's'}`
                                    : 'No symptoms'}
                                </span>
                              </>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`chip whitespace-nowrap ${STAGE_BADGE[p.stage]}`}>
                                {FOLLOW_UP_LABEL[p.stage]}
                              </span>
                              {specimen?.result && (
                                <span
                                  className={`chip whitespace-nowrap ${RESULT_BADGE[specimen.result] ?? 'bg-gray-100 text-gray-700'}`}
                                >
                                  {specimen.result}
                                </span>
                              )}
                            </div>
                            {p.epid && (
                              <div className="mt-1 font-mono text-xs text-gray-500">{p.epid}</div>
                            )}
                          </td>
                        </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!loading && visible.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-sm">
          <div className="text-gray-600">
            Total <span className="font-semibold text-nphi-900">{visible.length}</span> people
            <span className="mx-2">·</span>
            Page {page} of {totalPages}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-gray-600">
              Rows
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-nphi-100 py-1.5 px-2 bg-white"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setCurrentPage(page - 1)}
              className="px-3 py-1.5 rounded-lg border border-nphi-100 disabled:opacity-40 hover:bg-gray-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setCurrentPage(page + 1)}
              className="px-3 py-1.5 rounded-lg border border-nphi-100 disabled:opacity-40 hover:bg-gray-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const txt = (v?: string | null) => (v && v.trim() ? v : undefined);
const labels = (rows?: Array<{ code: string; label?: string | null }>) =>
  (rows ?? []).map((r) => r.label || r.code).join(', ') || undefined;

/** Label/value rows, skipping the ones with nothing recorded. */
function Facts({ rows }: { rows: Array<[string, React.ReactNode | undefined]> }) {
  const shown = rows.filter(([, v]) => v != null && v !== '');
  if (!shown.length) return <div className="text-gray-500">Nothing recorded</div>;
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-[11rem_1fr] gap-x-4 gap-y-1">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-xs text-gray-500 pt-0.5">{k}</dt>
          <dd className="text-gray-800 whitespace-pre-line">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SecondaryScreeningBlock({ ss }: { ss: SecondaryScreening }) {
  const symptoms = (ss.symptoms ?? []).map((s) => `${s.label || symptomLabel(s.code)}: ${s.answer}`).join('\n');
  const exposures = (ss.exposures ?? []).map((e) => `${e.question || e.code}: ${e.answer}`).join('\n');
  return (
    <Facts
      rows={[
        ['Screened', ss.screenedAt ? formatDateTime(ss.screenedAt) : undefined],
        ['Outcome', ss.outcome ? ss.outcome.label || ss.outcome.code : undefined],
        ['Reasons for referral', [labels(ss.reasonsForReferral), txt(ss.reasonOther)].filter(Boolean).join('; ') || undefined],
        ['Temperature', ss.temperature?.celsius != null ? `${ss.temperature.celsius} °C` : ss.temperature?.measured === false ? 'not measured' : undefined],
        ['Symptom onset', ss.symptomOnsetDate ?? undefined],
        ['Symptoms', symptoms || undefined],
        ['Other symptom', txt(ss.otherSymptom)],
        ['Clinical observations', txt(ss.clinicalObservations)],
        ['Exposures', exposures || undefined],
        ['Exposure details', txt(ss.exposureDetails)],
        ['Last exposure', ss.lastExposureDate ?? undefined],
        ['Itinerary (21 days)', txt(ss.itinerary21d)],
        ['Current address', txt(ss.currentAddress)],
        ['Destination address', txt(ss.destinationAddress)],
        ['Alternate contact', txt(ss.alternateContact)],
        ['Actions taken', labels(ss.actionsTaken)],
        ['Notified', ss.notification ? [txt(ss.notification.notifiedPerson), ss.notification.at ? formatDateTime(ss.notification.at) : undefined].filter(Boolean).join(' · ') || undefined : undefined],
        ['Alert register ID', txt(ss.alertRegisterId)],
        ['Officer', txt(ss.officer)],
      ]}
    />
  );
}

function ReferralBlock({ r }: { r: Referral }) {
  const v = r.vitals;
  const vitals = v
    ? [
        v.temperatureCelsius != null ? `Temp ${v.temperatureCelsius} °C` : '',
        v.spo2 != null ? `SpO2 ${v.spo2}%` : '',
        v.bloodPressure ? `BP ${v.bloodPressure}` : '',
        v.pulse != null ? `Pulse ${v.pulse}` : '',
        v.respiratoryRate != null ? `RR ${v.respiratoryRate}` : '',
      ].filter(Boolean).join(' · ')
    : '';
  const nok = r.nextOfKin ? [r.nextOfKin.name, r.nextOfKin.relationship, r.nextOfKin.phone].filter(Boolean).join(' · ') : '';
  return (
    <Facts
      rows={[
        ['Referred', r.referredAt ? formatDateTime(r.referredAt) : undefined],
        ['Referred from', txt(r.referredFrom?.name)],
        ['Facility', [r.facility?.name, r.facility?.mflCode].filter(Boolean).join(' · ') || undefined],
        ['Type', r.type ? r.type.label || r.type.code : undefined],
        ['Transport reference', txt(r.transportReference)],
        ['Patient status', labels(r.patientStatus)],
        ['Chief complaints', txt(r.chiefComplaints)],
        ['Physical exam', txt(r.physicalExam)],
        ['Vitals', vitals || undefined],
        ['Medical history', txt(r.medicalHistory)],
        ['Current medication', txt(r.currentMedication)],
        ['Allergies', txt(r.allergies)],
        ['Lab tests', txt(r.labTests)],
        ['Clinical diagnosis', txt(r.clinicalDiagnosis)],
        ['Next of kin', nok || undefined],
        ['Referring clinician', txt(r.referringClinician)],
      ]}
    />
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-gray-500 mb-2">{title}</div>
      {children}
    </div>
  );
}

/** Close on Escape while a modal is open. */
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

function PersonModal({ person: p, onClose }: { person: ScreenedPerson; onClose: () => void }) {
  useEscape(onClose);
  const latest = p.screenings[0];
  return (
    <div
      className="fixed inset-0 bg-gray-900/75 overflow-y-auto z-50 flex items-start justify-center p-4 sm:py-10"
      role="dialog"
      aria-modal="true"
      aria-label="Screening details"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-nphi-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-nphi-900">{p.name ?? 'Unnamed person'}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
              <span className={`chip ${STAGE_BADGE[p.stage]}`}>{FOLLOW_UP_LABEL[p.stage]}</span>
              {latest && (
                <span className="chip bg-gray-100 text-gray-700">
                  Latest: {SCREENING_TYPE_LABEL[latest.screeningType]} · {formatDate(latest.screenedAt)}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            ✕
          </button>
        </div>
        <div className="px-5 py-4 space-y-5">
          {p.screeningNumbers.length > 0 && (
            <Section title={`Screening numbers (${p.screeningNumbers.length})`}>
              <div className="flex flex-wrap gap-2">
                {[...p.screeningNumbers].reverse().map((n) => (
                  <span key={n} className="chip bg-gray-100 text-gray-700 font-mono">
                    {n}
                  </span>
                ))}
              </div>
            </Section>
          )}
          <PersonDetails person={p} />
        </div>
      </div>
    </div>
  );
}

function PersonDetails({ person: p }: { person: ScreenedPerson }) {
  const rows: Array<[string, string | undefined]> = [
    ['IDs', p.identifiers.join(', ')],
    ['Sex', p.gender],
    ['Date of birth', p.birthDate],
    ['Phone', p.phone],
    ['Residence', [p.county, p.subCounty].filter(Boolean).join(' / ')],
    ['EPID', p.epid],
  ];
  return (
    <div className="space-y-5">
        <dl className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-3">
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] uppercase tracking-wider text-gray-500">{label}</dt>
                <dd className="text-gray-800">{value}</dd>
              </div>
            ))}
        </dl>

        {p.screenings.length === 0 ? (
          <p className="text-sm text-gray-500">
            Screened on the mobile app; no point-of-entry screening record.
          </p>
        ) : (
          <Section title={`Screenings (${p.screenings.length})`}>
            <div className="space-y-3">
              {p.screenings.map((s) => (
                <div key={s.id} className="rounded-xl border border-nphi-100 bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-gray-800">
                    <span className="font-medium">{formatDateTime(s.screenedAt)}</span>
                    {s.screeningNumber && (
                      <span
                        className="chip bg-nphi-50 text-nphi-800 font-mono"
                        title={s.numberInferred ? 'Matched to this screening by order; not recorded on it' : 'Screening No.'}
                      >
                        {s.screeningNumber}
                        {s.numberInferred && <span className="ml-1 font-sans italic opacity-70">by order</span>}
                      </span>
                    )}
                    <span className="chip bg-gray-100 text-gray-700">
                      {SCREENING_TYPE_LABEL[s.screeningType]} screening
                    </span>
                    {s.pointOfEntry && (
                      <span className="text-gray-500">
                        · {s.pointOfEntry}
                        {s.pointOfEntryType ? ` (${s.pointOfEntryType})` : ''}
                      </span>
                    )}
                    {s.outcome && (
                      <span className={`chip ${OUTCOME_BADGE[s.outcome]}`}>
                        {SCREENING_OUTCOME_LABEL[s.outcome]}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3 text-gray-700">
                    <div>
                      <div className="text-xs text-gray-500">
                        Temperature{' '}
                        {s.temperatureCelsius != null ? `${s.temperatureCelsius} °C` : 'not taken'}
                      </div>
                      {s.symptoms.length ? (
                        <ul className="mt-1 list-disc pl-5">
                          {s.symptoms.map((sym) => (
                            <li key={sym.code}>
                              {symptomLabel(sym.code)}
                              {sym.onsetDate ? ` — since ${sym.onsetDate}` : ''}
                              {sym.note ? ` (${sym.note})` : ''}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-1">No symptoms reported</div>
                      )}
                    </div>
                    <div>
                      <div className="text-xs text-gray-500">Travel</div>
                      {s.trips.length ? (
                        <ul className="mt-1 list-disc pl-5">
                          {s.trips.map((t, i) => (
                            <li key={i}>
                              {[t.city, t.country].filter(Boolean).join(', ')}
                              {t.departureDate || t.arrivalDate
                                ? ` (${t.departureDate ?? '?'} → ${t.arrivalDate ?? '?'})`
                                : ''}
                              {t.purpose ? ` · ${t.purpose}` : ''}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-1">
                          {s.hasTravelled === false ? 'No recent travel' : 'Not recorded'}
                        </div>
                      )}
                    </div>
                  </div>
                  {s.officerRemarks && s.officerRemarks.length > 0 && (
                    <div className="mt-3 text-gray-700">
                      <div className="text-xs text-gray-500">Officer remarks</div>
                      <ul className="mt-1 list-disc pl-5">
                        {s.officerRemarks.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {s.secondaryScreening && (
                    <div className="mt-3 border-t border-nphi-100 pt-3">
                      <div className="text-xs font-medium uppercase tracking-wider text-gray-500 mb-2">Secondary screening</div>
                      <SecondaryScreeningBlock ss={s.secondaryScreening} />
                    </div>
                  )}
                  {s.referral && (
                    <div className="mt-3 border-t border-nphi-100 pt-3">
                      <div className="text-xs font-medium uppercase tracking-wider text-gray-500 mb-2">Referral</div>
                      <ReferralBlock r={s.referral} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {p.specimens.length > 0 && (
          <Section title="Specimens sent to NPHL">
            <table className="min-w-[24rem] text-sm">
              <tbody className="divide-y divide-nphi-100">
                {p.specimens.map((s) => (
                  <tr key={s.specimenId}>
                    <td className="py-1.5 pr-6 font-mono text-xs text-gray-700">{s.label}</td>
                    <td className="py-1.5 pr-6 text-gray-700">
                      {s.status ? SPECIMEN_STATUS_LABEL[s.status] : (s.statusText ?? '—')}
                    </td>
                    <td className="py-1.5 font-medium text-gray-900">{s.result ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}
    </div>
  );
}
