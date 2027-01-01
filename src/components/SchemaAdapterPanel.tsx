import { useState } from 'react';
import { FileCode2, Globe, Loader2, Upload, X } from 'lucide-react';
import type { EmittedFile } from '../engine/systemCompiler';
import { mizanApiFetch } from '../engine/apiSession';

interface SchemaAdapterPanelProps {
  open: boolean;
  onClose: () => void;
  onSubmitAdapt: (existingFiles: EmittedFile[], rulesSpec: string, label: string) => Promise<void>;
}

const PRESET_PRISMA_HOTEL = {
  path: 'prisma/schema.prisma',
  schema: `enum RoomStatus {
  free
  booked
  cleaning
}

model Room {
  id        String     @id @default(cuid())
  status    RoomStatus
  rate      Int
  updatedAt DateTime   @default(now())
}

model Guest {
  id      String  @id @default(cuid())
  balance Float
  vip     Boolean
}`,
  rules: `Action book(room: Room, guest: Guest): when room.status == free and guest.balance >= room.rate then room.status = booked, guest.balance -= room.rate
Action checkout(room: Room): when room.status == booked then room.status = cleaning
Action clean(room: Room): when room.status == cleaning then room.status = free
Forbidden noBookCleaning: never book when room.status == cleaning`,
};

const PRESET_OPENAPI_BOOKING = {
  path: 'openapi.json',
  schema: JSON.stringify(
    {
      openapi: '3.1.0',
      info: { title: 'Wallet Service', version: '1.0.0' },
      components: {
        schemas: {
          Account: {
            type: 'object',
            properties: {
              balance: { type: 'number', minimum: 0, maximum: 50000 },
              status: { type: 'string', enum: ['open', 'frozen'] },
            },
          },
          Payout: {
            type: 'object',
            properties: {
              account: { $ref: '#/components/schemas/Account' },
              amount: { type: 'integer', minimum: 1, maximum: 10000 },
              status: { type: 'string', enum: ['queued', 'settled'] },
            },
          },
        },
      },
      paths: {},
    },
    null,
    2
  ),
  rules: `Action settle(payout: Payout, acc: Account): when payout.status == queued and acc.status == open and acc.balance >= payout.amount then acc.balance -= payout.amount, payout.status = settled
Forbidden noFrozenPayout: never settle when acc.status == frozen`,
};

export function SchemaAdapterPanel({
  open,
  onClose,
  onSubmitAdapt,
}: SchemaAdapterPanelProps) {
  const [schemaPath, setSchemaPath] = useState(PRESET_PRISMA_HOTEL.path);
  const [schemaContent, setSchemaContent] = useState(PRESET_PRISMA_HOTEL.schema);
  const [rulesSpec, setRulesSpec] = useState(PRESET_PRISMA_HOTEL.rules);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleFetchSchemaUrl = async () => {
    const trimmed = remoteUrl.trim();
    if (!trimmed) {
      setError('Enter any public HTTP/HTTPS schema URL to fetch.');
      return;
    }
    setError(null);
    setFetchingUrl(true);
    try {
      const res = await mizanApiFetch('/api/web-sot/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        rawText?: string;
        extract?: string;
        sourceUrl?: string;
        error?: string;
      };
      if (!data.ok) {
        setError(data.error ?? 'Failed to fetch schema from URL.');
        return;
      }
      const text = (data.rawText || data.extract || '').trim();
      if (!text) {
        setError('Fetched URL returned empty content.');
        return;
      }
      const urlPath = (data.sourceUrl || trimmed).split('?')[0];
      const fileName = urlPath.split('/').pop() || 'schema.prisma';
      const inferredPath = fileName.endsWith('.prisma')
        ? 'prisma/schema.prisma'
        : fileName.endsWith('.json') || text.trimStart().startsWith('{')
          ? 'openapi.json'
          : fileName.endsWith('.ts')
            ? `domain/${fileName}`
            : schemaPath;
      setSchemaPath(inferredPath);
      setSchemaContent(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch remote schema URL.');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleLoadFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const text = await file.text();
    const inferredPath = file.name.endsWith('.prisma')
      ? 'prisma/schema.prisma'
      : file.name.endsWith('.json')
        ? 'openapi.json'
        : `domain/${file.name}`;
    setSchemaPath(inferredPath);
    setSchemaContent(text);
    setError(null);
  };

  const handleSubmit = async () => {
    if (!schemaContent.trim()) {
      setError('Paste or upload an existing Prisma, OpenAPI, or TypeScript schema first.');
      return;
    }
    if (!rulesSpec.trim()) {
      setError('Enter at least one Action or rule in English or Arabic to layer on top.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const cleanPath = schemaPath.trim() || 'prisma/schema.prisma';
      await onSubmitAdapt(
        [{ path: cleanPath, content: schemaContent }],
        rulesSpec.trim(),
        `Adapt ${cleanPath} with verified rules`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adapt schema.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="adapt-schema-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2
              id="adapt-schema-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Adapt existing schema
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Ingest an existing Prisma, OpenAPI 3.1, or TypeScript schema into Mīzān&apos;s Arabic algebraic IR and layer verified rules on top.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close adapt schema dialog"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Quick Presets + Upload */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSchemaPath(PRESET_PRISMA_HOTEL.path);
                  setSchemaContent(PRESET_PRISMA_HOTEL.schema);
                  setRulesSpec(PRESET_PRISMA_HOTEL.rules);
                  setError(null);
                }}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                <span>Load Prisma example</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSchemaPath(PRESET_OPENAPI_BOOKING.path);
                  setSchemaContent(PRESET_OPENAPI_BOOKING.schema);
                  setRulesSpec(PRESET_OPENAPI_BOOKING.rules);
                  setError(null);
                }}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                <span>Load OpenAPI 3.1 example</span>
              </button>
            </div>

            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>Load local file</span>
              <input
                type="file"
                accept=".prisma,.json,.ts"
                className="sr-only"
                onChange={(e) => {
                  void handleLoadFile(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {/* Fetch Schema Directly from Any Public Web URL */}
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="url"
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleFetchSchemaUrl();
                  }
                }}
                aria-label="Fetch schema from any public web URL"
                placeholder="https://… (any public Prisma, OpenAPI JSON, or TypeScript URL)"
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pe-3 ps-8 font-mono text-xs text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
            </div>
            <button
              type="button"
              disabled={fetchingUrl || !remoteUrl.trim()}
              onClick={() => void handleFetchSchemaUrl()}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {fetchingUrl ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>Fetching…</span>
                </>
              ) : (
                <span>Fetch URL</span>
              )}
            </button>
          </div>

          {/* Existing Schema Path & Editor */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="adapt-schema-path"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Existing file path in repository
              </label>
              <input
                id="adapt-schema-path"
                type="text"
                value={schemaPath}
                onChange={(e) => setSchemaPath(e.target.value)}
                className="w-56 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
            </div>
            <textarea
              aria-label="Existing schema content"
              rows={7}
              value={schemaContent}
              onChange={(e) => setSchemaContent(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
          </div>

          {/* New Behavioral Rules */}
          <div className="space-y-1.5">
            <label
              htmlFor="adapt-rules-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Behavioral actions &amp; rules (English or Arabic — entities come automatically from the schema above)
            </label>
            <textarea
              id="adapt-rules-input"
              rows={4}
              value={rulesSpec}
              onChange={(e) => setRulesSpec(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            {submitting ? 'Adapting…' : 'Adapt & compile'}
          </button>
        </div>
      </div>
    </div>
  );
}
