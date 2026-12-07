"use client";

import { useEffect, useState } from "react";
import Papa from "papaparse";

const MAX_ROWS = 500;
const MAX_COLUMNS = 100;

export default function CsvPreview({ file }: { file: Blob }) {
  const [result, setResult] = useState<{ rows: string[][]; limited: boolean; warning: boolean; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const input = file instanceof File ? file : new File([file], "attachment.csv", { type: "text/csv" });
    Papa.parse<string[]>(input, {
      worker: true,
      preview: MAX_ROWS + 1,
      skipEmptyLines: "greedy",
      dynamicTyping: false,
      complete: ({ data, errors, meta }) => {
        if (cancelled) return;
        setResult({ rows: data.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLUMNS)), limited: Boolean(meta.truncated) || data.length > MAX_ROWS || data.some((row) => row.length > MAX_COLUMNS), warning: errors.length > 0 });
      },
      error: () => { if (!cancelled) setResult({ rows: [], limited: false, warning: false, error: "This CSV could not be read." }); },
    });
    return () => { cancelled = true; };
  }, [file]);

  if (!result) return <p className="p-6 text-sm text-secondary" role="status">Reading table…</p>;
  if (result.error || !result.rows.length) return <p className="p-6 text-sm text-secondary" role="status">{result.error ?? "This CSV is empty."}</p>;
  const columns = Math.max(...result.rows.map((row) => row.length));

  return <div className="flex h-full min-h-0 flex-col">
    {result.limited && <p className="preview-notice">Preview limited to {MAX_ROWS} rows and {MAX_COLUMNS} columns. Download the original for all data.</p>}
    {result.warning && <p className="preview-notice">Some CSV fields could not be parsed consistently. Check the original file.</p>}
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain" tabIndex={0} aria-label="CSV table">
      <table className="preview-table"><caption className="sr-only">CSV contents; the first row is shown as a header</caption>
        <thead><tr><th scope="col">#</th>{Array.from({ length: columns }, (_, column) => <th scope="col" key={column}>{result.rows[0][column] ?? ""}</th>)}</tr></thead>
        <tbody>{result.rows.slice(1).map((row, index) => <tr key={index}><th scope="row" className="text-muted">{index + 2}</th>{Array.from({ length: columns }, (_, column) => <td key={column}>{row[column] ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </div>;
}