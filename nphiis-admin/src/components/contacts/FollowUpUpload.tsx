'use client';

import { useState } from 'react';
import Papa from 'papaparse';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useAuthedFetch } from '@/lib/auth-context';
import type { Board } from '@/lib/fhir-contacts';
import { Alert } from '../ui/Alert';
import Spinner from '../ui/Spinner';

interface RowError {
  row: number;
  column?: string;
  message: string;
}
interface ReadyRow {
  row: number;
  name: string;
  contactId: string | null;
  day: number;
  date: string;
}
interface CheckResult {
  saved: number;
  ready: ReadyRow[];
  errors: RowError[];
  skipped: number;
  board?: Board;
  error?: string;
}

function saveCsv(csv: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Daily follow ups of a case's contacts from a sheet (the mobile Contact Follow Up form, one
 * row per contact and day): download the case's template, fill it in, upload, check, save.
 */
export default function FollowUpUpload({
  indexEncounterId,
  caseLabel,
  onClose,
  onSaved,
}: {
  indexEncounterId: string;
  caseLabel: string;
  onClose: () => void;
  onSaved: (board: Board, saved: number) => void;
}) {
  const authedFetch = useAuthedFetch();
  const [busy, setBusy] = useState<null | 'template' | 'check' | 'save'>(null);
  const [error, setError] = useState<string | null>(null);
  const [withoutId, setWithoutId] = useState<Array<{ name: string; contactId: string | null }> | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<Array<Record<string, string>> | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const url = `/api/contacts/lists/${encodeURIComponent(indexEncounterId)}/follow-ups`;

  const downloadTemplate = async () => {
    setBusy('template');
    setError(null);
    try {
      const res = await authedFetch(url);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      const today = new Date().toISOString().slice(0, 10);
      saveCsv(body.csv, `follow-ups-${caseLabel.replace(/[^\w-]+/g, '_')}-${today}.csv`);
      setWithoutId(body.withoutId ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const send = async (data: Array<Record<string, string>>, save: boolean) => {
    const res = await authedFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: data, save }),
    });
    const body = (await res.json().catch(() => ({}))) as CheckResult;
    if (!res.ok && !body.board) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body;
  };

  const readFile = (file: File) => {
    setFileName(file.name);
    setRows(null);
    setCheck(null);
    setError(null);
    setBusy('check');
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: async (result) => {
        try {
          if (result.errors.length) throw new Error(`Could not read the file: ${result.errors[0].message}`);
          setRows(result.data);
          setCheck(await send(result.data, false));
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(null);
        }
      },
      error: (err) => {
        setError(err.message);
        setBusy(null);
      },
    });
  };

  const save = async () => {
    if (!rows) return;
    setBusy('save');
    setError(null);
    try {
      const result = await send(rows, true);
      if (result.board && result.error) {
        // Some rows were saved before one failed.
        onSaved(result.board, result.saved);
        setError(`${plural(result.saved, 'follow up')} saved. ${result.error}`);
        setCheck(null);
        return;
      }
      if (result.errors?.length) {
        setCheck(result);
        return;
      }
      if (result.board) onSaved(result.board, result.saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const errors = check?.errors ?? [];
  const ready = check?.ready ?? [];

  return (
    <section className="card p-5 space-y-5" aria-label={`Upload follow ups for ${caseLabel}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold text-nphi-900">Upload daily follow ups for contacts of {caseLabel}</p>
          <p className="text-sm text-gray-600">
            One row per contact and day, with the questions of the mobile Contact Follow Up form. Rows are matched to contacts by ID number.
          </p>
        </div>
        <button type="button" className="p-1 text-gray-400 hover:text-gray-700" onClick={onClose} aria-label="Close" disabled={busy === 'save'}>
          <XMarkIcon className="h-5 w-5" />
        </button>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-gray-200 p-4 space-y-2">
          <p className="font-medium text-nphi-900">1. Download the template</p>
          <p className="text-sm text-gray-600">
            Lists the contacts still under follow up, with today&apos;s day and date filled in where today is due. Fill in the other
            columns; leave a row blank to skip it. Choices take the option code or its label; for several, separate them with
            &quot;;&quot;. Dates are yyyy-mm-dd.
          </p>
          <button type="button" className="btn-secondary inline-flex items-center gap-2" onClick={downloadTemplate} disabled={!!busy}>
            {busy === 'template' ? <Spinner size="sm" /> : <ArrowDownTrayIcon className="h-4 w-4" />}
            Download template
          </button>
          {withoutId && withoutId.length > 0 && (
            <Alert variant="warning">
              {plural(withoutId.length, 'contact')} with no ID number {withoutId.length === 1 ? 'is' : 'are'} not in the template (
              {withoutId.map((c) => c.contactId ?? c.name).join(', ')}). Record their follow ups from the board.
            </Alert>
          )}
        </div>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-6 text-center hover:border-nphi-400 hover:bg-gray-50">
          {busy === 'check' ? <Spinner size="md" /> : <ArrowUpTrayIcon className="h-8 w-8 text-nphi-600" />}
          <span className="font-medium text-nphi-900">{busy === 'check' ? 'Checking the file…' : '2. Upload the filled template'}</span>
          <span className="text-sm text-gray-600">{fileName ?? 'CSV file. Every row is checked before anything is saved.'}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            disabled={!!busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) readFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {check && (
        <div className="space-y-3">
          {errors.length > 0 ? (
            <Alert variant="error" title={`${plural(errors.length, 'problem')} to fix — nothing has been saved`}>
              Correct these rows in the sheet and upload it again.
            </Alert>
          ) : ready.length ? (
            <Alert variant="success">
              {plural(ready.length, 'follow up')} ready to save{check.skipped ? `; ${plural(check.skipped, 'blank row')} skipped` : ''}.
            </Alert>
          ) : (
            <Alert variant="warning">The file has no filled-in rows.</Alert>
          )}

          {errors.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-lg border border-gray-200">
              <table className="min-w-full divide-y divide-nphi-100 text-sm">
                <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Column</th>
                    <th className="px-3 py-2">Problem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {errors.map((e, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-mono">{e.row}</td>
                      <td className="px-3 py-2 font-mono text-gray-600">{e.column ?? '—'}</td>
                      <td className="px-3 py-2">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {errors.length === 0 && ready.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-lg border border-gray-200">
              <table className="min-w-full divide-y divide-nphi-100 text-sm">
                <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Contact</th>
                    <th className="px-3 py-2">Day</th>
                    <th className="px-3 py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {ready.map((r) => (
                    <tr key={r.row}>
                      <td className="px-3 py-2 font-mono">{r.row}</td>
                      <td className="px-3 py-2">
                        {r.name}
                        {r.contactId ? <span className="ml-2 font-mono text-xs text-gray-500">{r.contactId}</span> : null}
                      </td>
                      <td className="px-3 py-2">{r.day}</td>
                      <td className="px-3 py-2">{r.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy === 'save'}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2"
          onClick={save}
          disabled={!!busy || !check || errors.length > 0 || ready.length === 0}
        >
          {busy === 'save' && <Spinner size="sm" />}
          Save {ready.length ? plural(ready.length, 'follow up') : 'follow ups'}
        </button>
      </div>
    </section>
  );
}
