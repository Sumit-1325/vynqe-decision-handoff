import type { ReactNode } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/fields';
import { Search } from 'lucide-react';

export type Column<T> = { label: string; render: (row: T) => ReactNode };
type TableProps<T> = { name: string; rows: T[]; columns: Column<T>[]; card: (row: T) => ReactNode };

export function DataTable<T extends { id: string }>({ name, rows, columns, card }: TableProps<T>) {
  return (
    <>
      <table aria-label={name} className="desktop-only w-full text-left">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((c) => (
                <td key={c.label}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul aria-label={name} className="mobile-only">
        {rows.map((row) => (
          <li key={row.id} className="border-t p-4 text-sm">
            {card(row)}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Pagination({
  page,
  count,
  change,
}: {
  page: number;
  count: number;
  change: (value: number) => void;
}) {
  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-end gap-3 p-3 text-sm"
    >
      <Button variant="outline" disabled={page <= 1} onClick={() => change(page - 1)}>
        Previous
      </Button>
      <span aria-live="polite">
        {page} of {count}
      </span>
      <Button variant="outline" disabled={page >= count} onClick={() => change(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export function SearchBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2">
      <Search />
      Search
      <Input
        type="search"
        className="w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
