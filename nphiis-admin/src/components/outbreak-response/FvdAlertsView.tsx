'use client';

// Outbreak Response > Alert Management: FVD alerts, logged here or on the mobile app.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellAlertIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useAuth, useAuthedFetch } from '@/lib/auth-context';
import { agentLabel, answerText, callLogSections, nowInKenya, todayInKenya, type CallLogPayload } from '@/lib/call-centre';
import {
  CONCLUSION_OPTIONS,
  FVD_FIELDS,
  NATURE_OPTIONS,
  areaLocations,
  fvdFormFor,
  fvdFormOf,
  siteLevelFor,
  type FvdAlert,
  type FvdAlertSummary,
  type UserArea,
} from '@/lib/fvd-alerts';
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '@/lib/pagination';
import { isHidden, labelFor, type QuestionnaireItem } from '@/lib/questionnaires';
import { NATIONAL_ROLES, hasAnyRole } from '@/lib/roles';
import CallLogForm from '../call-centre/CallLogForm';
import { Modal, formatDateTime, type Row } from '../call-centre/CallCentreView';
import SupersetDashboard from '../SupersetDashboard';
import { Alert } from '../ui/Alert';
import { Select, TextInput } from '../ui/Field';
import { TableSkeleton } from '../ui/Skeleton';
import Spinner from '../ui/Spinner';

const API = '/api/outbreak-response/fvd-alerts';
const SUPERSET_URL = process.env.NEXT_PUBLIC_SUPERSET_URL ?? '';
// Embed id fixed by NPHIIS-superset/docker/nphiis-analytics/fvd_alerts_setup.py.
const FVD_DASHBOARD_ID = '413ad521-2c14-5c3c-a959-33f8df0fab4e';

const CONCLUSION_FILTER = [
  { value: '', label: 'All conclusions' },
  ...CONCLUSION_OPTIONS.map((o) => ({ value: o.code, label: o.display })),
];
const NATURE_FILTER = [{ value: '', label: 'All alerts' }, ...NATURE_OPTIONS.map((o) => ({ value: o.code, label: o.display }))];

const CONCLUSION_BADGE: Record<string, string> = {
  'In progress': 'bg-amber-100 text-amber-800',
  Validated: 'bg-red-100 text-red-800',
  Discarded: 'bg-gray-100 text-gray-700',
};

function ConclusionChip({ value }: { value?: string }) {
  if (!value) return <>—</>;
  return <span className={`chip whitespace-nowrap ${CONCLUSION_BADGE[value] ?? 'bg-gray-100 text-gray-700'}`}>{value}</span>;
}

type Panel = { kind: 'new' } | { kind: 'view'; patientId: string } | { kind: 'edit'; alert: FvdAlert };
type Tab = 'alerts' | 'dashboard';

export default function FvdAlertsView() {
  const authedFetch = useAuthedFetch();
  const { user, roles, locationInfo, can } = useAuth();
  const agentName = agentLabel(
    user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || undefined,
    user?.username,
  );

  // County and sub-county officers work in their own area: those pickers are locked.
  const area = useMemo<UserArea | null>(() => {
    if (hasAnyRole(roles, NATIONAL_ROLES)) return null;
    return {
      ...(locationInfo?.county ? { county: { id: locationInfo.county, name: locationInfo.countyName } } : {}),
      ...(locationInfo?.subCounty ? { subCounty: { id: locationInfo.subCounty, name: locationInfo.subCountyName } } : {}),
    };
  }, [roles, locationInfo]);

  const [tab, setTab] = useState<Tab>('alerts');
  const [alerts, setAlerts] = useState<FvdAlertSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [conclusion, setConclusion] = useState('');
  const [nature, setNature] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [reload, setReload] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
        if (debouncedSearch) query.set('q', debouncedSearch);
        if (conclusion) query.set('conclusion', conclusion);
        if (nature) query.set('nature', nature);
        const res = await authedFetch(`${API}?${query}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
        if (!cancelled) {
          setAlerts(body.alerts as FvdAlertSummary[]);
          setTotal(body.total as number);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authedFetch, page, pageSize, debouncedSearch, conclusion, nature, reload]);

  /** Saves an alert; returns the answers the server refused, if any. */
  const save = useCallback(
    async (payload: CallLogPayload, patientId?: string): Promise<Record<string, string> | void> => {
      const res = await authedFetch(patientId ? `${API}/${encodeURIComponent(patientId)}` : API, {
        method: patientId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: payload.answers, locations: payload.locations }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 400 && body.errors) return body.errors as Record<string, string>;
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setPanel(null);
      setNotice(patientId ? 'Alert updated.' : 'Alert logged.');
      setReload((n) => n + 1);
    },
    [authedFetch],
  );

  /** What CallLogForm needs to show this form: blank, or for a saved alert. */
  const custom = useCallback(
    (alert?: FvdAlert) => {
      const now = nowInKenya();
      return {
        form: alert ? fvdFormOf(alert) : fvdFormFor(siteLevelFor(area)),
        defaults: {
          [FVD_FIELDS.date]: now.slice(0, 10),
          [FVD_FIELDS.time]: now.slice(11, 16),
          [FVD_FIELDS.officerDate]: todayInKenya(),
          ...(agentName ? { [FVD_FIELDS.receivedBy]: agentName, [FVD_FIELDS.officerName]: agentName } : {}),
        },
        locations: areaLocations(area),
        autoField: FVD_FIELDS.receivedBy,
      };
    },
    [area, agentName],
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = !!(debouncedSearch || conclusion || nature);
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'alerts', label: 'Alerts' },
    ...(can('VHF_REPORTS') ? [{ id: 'dashboard' as const, label: 'Dashboard' }] : []),
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-nphi-900">Alert Management</h1>
        <p className="text-sm text-gray-500">FVD alert notifications: log an alert, verify it, and record the conclusion.</p>
      </div>

      <div className="border-b border-nphi-100/60">
        <nav className="-mb-px flex gap-6" aria-label="Alert Management">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap py-3 px-1 border-b-2 text-sm font-medium transition-colors ${
                t.id === tab
                  ? 'border-nphi-600 text-nphi-700'
                  : 'border-transparent text-gray-500 hover:text-nphi-700 hover:border-nphi-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {tab === 'dashboard' &&
        (SUPERSET_URL ? (
          <div className="card overflow-hidden">
            <SupersetDashboard dashboardId={FVD_DASHBOARD_ID} supersetUrl={SUPERSET_URL} height="calc(100vh - 5rem)" />
          </div>
        ) : (
          <Alert variant="warning">Superset URL is not configured. Set NEXT_PUBLIC_SUPERSET_URL to show the dashboard.</Alert>
        ))}

      {tab === 'alerts' && (
        <>
          {error && <Alert variant="error">{error}</Alert>}
          {notice && <Alert variant="success">{notice}</Alert>}

          <div className="flex flex-col lg:flex-row gap-3">
            <div className="flex-1">
              <TextInput
                placeholder="Search EPID, reference, case, reporter, phone, place or officer"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="lg:w-60">
              <Select
                value={nature}
                onChange={(v) => {
                  setNature(v);
                  setPage(1);
                }}
                options={NATURE_FILTER}
              />
            </div>
            <div className="lg:w-48">
              <Select
                value={conclusion}
                onChange={(v) => {
                  setConclusion(v);
                  setPage(1);
                }}
                options={CONCLUSION_FILTER}
              />
            </div>
            <button
              type="button"
              className="btn-primary inline-flex items-center justify-center gap-2 whitespace-nowrap"
              onClick={() => {
                setNotice(null);
                setPanel({ kind: 'new' });
              }}
            >
              <PlusIcon className="h-4 w-4" />
              New alert
            </button>
          </div>

          {!loaded ? (
            <TableSkeleton rows={6} cols={7} />
          ) : (
            <div className={`card overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {alerts.length === 0 ? (
                <div className="text-center py-16 px-4">
                  <BellAlertIcon className="mx-auto h-12 w-12 text-gray-300" />
                  <p className="mt-3 text-sm font-medium text-nphi-900">No alerts</p>
                  <p className="mt-1 text-sm text-gray-500">
                    {filtered
                      ? 'Adjust the search or filters.'
                      : 'Alerts logged here, or on the mobile app, will appear here.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-nphi-100 text-sm">
                    <thead className="bg-gray-50/80">
                      <tr className="text-left">
                        {['EPID', 'Conclusion', 'Received', 'Case / event', 'Location', 'Source', 'Symptoms'].map((h) => (
                          <th key={h} className="px-4 py-3 font-medium text-gray-600">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-nphi-100">
                      {alerts.map((a) => (
                        <tr
                          key={a.patientId}
                          onClick={() => {
                            setNotice(null);
                            setPanel({ kind: 'view', patientId: a.patientId });
                          }}
                          className="cursor-pointer hover:bg-nphi-50/40 align-top"
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-mono text-xs text-gray-800">
                              {a.epid ?? <span className="text-gray-400">Pending</span>}
                            </div>
                            {a.reference && <div className="text-xs text-gray-500">Ref {a.reference}</div>}
                          </td>
                          <td className="px-4 py-3">
                            <ConclusionChip value={a.conclusion} />
                          </td>
                          <td className="px-4 py-3 text-gray-800 min-w-[7rem]">{formatDateTime(a.receivedAt)}</td>
                          <td className="px-4 py-3 text-gray-700 max-w-[14rem]">
                            <div className="truncate">{a.subject ?? '—'}</div>
                            {a.nature && <div className="text-xs text-gray-500">{a.nature}</div>}
                          </td>
                          <td className="px-4 py-3 text-gray-700">
                            <div>{[a.county, a.subCounty].filter(Boolean).join(' / ') || '—'}</div>
                            {a.village && <div className="text-xs text-gray-500">{a.village}</div>}
                          </td>
                          <td className="px-4 py-3 text-gray-700">{a.source ?? '—'}</td>
                          <td className="px-4 py-3 text-gray-700 max-w-[12rem] truncate">{a.symptoms ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {loaded && total > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-sm">
              <div className="text-gray-600">
                Total <span className="font-semibold text-nphi-900">{total}</span> alerts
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
                      setPage(1);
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
                  disabled={page <= 1 || loading}
                  onClick={() => setPage(page - 1)}
                  className="px-3 py-1.5 rounded-lg border border-nphi-100 disabled:opacity-40 hover:bg-gray-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage(page + 1)}
                  className="px-3 py-1.5 rounded-lg border border-nphi-100 disabled:opacity-40 hover:bg-gray-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {panel?.kind === 'new' && (
        <Modal title="FVD alert notification" onClose={() => setPanel(null)}>
          <CallLogForm agentName={agentName} custom={custom()} onSubmit={(p) => save(p)} onCancel={() => setPanel(null)} />
        </Modal>
      )}
      {panel?.kind === 'edit' && (
        <Modal title="Edit alert" onClose={() => setPanel(null)}>
          <CallLogForm
            initial={panel.alert}
            custom={custom(panel.alert)}
            onSubmit={(p) => save(p, panel.alert.summary.patientId)}
            onCancel={() => setPanel({ kind: 'view', patientId: panel.alert.summary.patientId })}
          />
        </Modal>
      )}
      {panel?.kind === 'view' && (
        <FvdAlertDetails
          patientId={panel.patientId}
          onClose={() => setPanel(null)}
          onEdit={(alert) => setPanel({ kind: 'edit', alert })}
        />
      )}
    </div>
  );
}

/** Answered questions of a section (nested groups flattened). */
function answeredIn(group: QuestionnaireItem, alert: FvdAlert): Row[] {
  const form = fvdFormOf(alert);
  return (group.item ?? []).flatMap((it): Row[] => {
    if (it.type === 'group') return answeredIn(it, alert);
    if (it.type === 'display' || isHidden(it)) return [];
    let value = answerText(alert, it.linkId, form);
    if (!value) return [];
    if (it.type === 'date') value = formatDateTime(value);
    return [{ linkId: it.linkId, label: labelFor(it), value, wide: it.type === 'text' || value.length > 60 }];
  });
}

function FvdAlertDetails({
  patientId,
  onClose,
  onEdit,
}: {
  patientId: string;
  onClose: () => void;
  onEdit: (alert: FvdAlert) => void;
}) {
  const authedFetch = useAuthedFetch();
  const [alert, setAlert] = useState<FvdAlert | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await authedFetch(`${API}/${encodeURIComponent(patientId)}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
        if (!cancelled) setAlert(body as FvdAlert);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authedFetch, patientId]);

  const footer = alert && (
    <div className="flex justify-end">
      <button type="button" className="btn-primary" onClick={() => onEdit(alert)}>
        Edit
      </button>
    </div>
  );

  return (
    <Modal title={alert?.summary.epid ? `FVD alert ${alert.summary.epid}` : 'FVD alert'} onClose={onClose} footer={footer}>
      {error && <Alert variant="error">{error}</Alert>}
      {!alert && !error && <Spinner label="Loading…" />}
      {alert && (
        <div className="space-y-5">
          {alert.summary.conclusion === 'Validated' && (
            <Alert variant="warning">
              Alert validated: notify the PHEOC Manager, the CDSC and the National Disease Surveillance Head.
            </Alert>
          )}
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 rounded-2xl bg-nphi-50/60 px-4 py-3">
            {[
              ['Received', formatDateTime(alert.summary.receivedAt)],
              ['Received by', alert.summary.receivedBy ?? '—'],
              ['Nature', alert.summary.nature ?? '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-gray-500">{label}</dt>
                <dd className="text-sm font-medium text-gray-900">{value}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-gray-500">Conclusion</dt>
              <dd className="text-sm">
                <ConclusionChip value={alert.summary.conclusion} />
              </dd>
            </div>
          </dl>
          {callLogSections(fvdFormOf(alert)).map((section) => {
            const rows = answeredIn(section, alert);
            if (rows.length === 0) return null;
            return (
              <section key={section.linkId} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-nphi-700 border-b border-nphi-100/60 pb-1.5">
                  {section.text}
                </h4>
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5">
                  {rows.map((r) => (
                    <div key={r.linkId} className={r.wide ? 'sm:col-span-2 lg:col-span-3' : ''}>
                      <dt className="text-xs text-gray-500">{r.label}</dt>
                      <dd className="text-sm font-medium text-gray-900 whitespace-pre-wrap break-words">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
