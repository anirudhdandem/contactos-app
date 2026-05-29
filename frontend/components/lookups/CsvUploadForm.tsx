'use client';

import { useCallback, useRef, useState } from 'react';
import { UploadCloud, FileText, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { parseCsvFile, ParsedCsvRow } from '@/lib/csv-parser';

export interface CsvUploadResult {
  file: File;
  rows: ParsedCsvRow[];
}

export function CsvUploadForm({
  onParsed,
  value,
  onClear,
}: {
  onParsed: (result: CsvUploadResult) => void;
  value?: CsvUploadResult | null;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setLoading(true);
      const result = await parseCsvFile(file);
      setLoading(false);
      if (result.errors.length > 0) {
        setError(result.errors.join('. '));
        return;
      }
      if (result.rows.length === 0) {
        setError('No valid rows found in the CSV.');
        return;
      }
      onParsed({ file, rows: result.rows });
    },
    [onParsed]
  );

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  return (
    <div>
      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{value.file.name}</p>
              <p className="text-xs text-gray-500">
                {value.rows.length} companies · {(value.file.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="text-gray-400 hover:text-gray-600"
              aria-label="Remove file"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex flex-col items-center justify-center border-2 border-dashed rounded-xl px-6 py-10 cursor-pointer transition-colors',
            dragOver
              ? 'border-brand-400 bg-brand-50'
              : 'border-gray-200 hover:border-brand-300 hover:bg-gray-50'
          )}
        >
          <div className="w-11 h-11 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mb-3">
            <UploadCloud className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-gray-800">
            {loading ? 'Parsing CSV…' : 'Drop your CSV here or click to upload'}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Must include &quot;Company Name&quot;; optional &quot;Company URL&quot; and &quot;Requirement&quot;
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
    </div>
  );
}
