import { SlidersHorizontal, ChevronDown } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/fields';

const fields = ['from', 'to', 'action'] as const;

export function selectionParams(params: URLSearchParams) {
  const selection = new URLSearchParams();
  for (const key of fields) {
    const value = params.get(key);
    if (value) selection.set(key, value);
  }
  return selection;
}

export function ScopeFilters() {
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState('');
  const selection = selectionParams(params);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams(params);
    next.delete('cursor');
    for (const key of fields) {
      const value = String(form.get(key) ?? '').trim();
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const from = next.get('from');
    const to = next.get('to');
    if (from || to) {
      if (!from || !to || from > to || Date.parse(to) - Date.parse(from) >= 31 * 86400000) {
        setError('Choose both dates in order, up to 31 days inclusive.');
        return;
      }
    }
    setError('');
    setParams(next);
  }

  function clear() {
    const next = new URLSearchParams(params);
    for (const key of fields) next.delete(key);
    next.delete('cursor');
    setError('');
    setParams(next);
  }

  return (
    <details className="group p-4" open={selection.size > 0 || undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-link">
        <SlidersHorizontal />
        Date and action filters
        <ChevronDown className="group-open:rotate-180" />
      </summary>
      <form
        key={selection.toString()}
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={apply}
      >
        <label className="grid min-w-0 gap-1">
          From (UTC)
          <Input type="date" name="from" defaultValue={selection.get('from') ?? ''} />
        </label>
        <label className="grid min-w-0 gap-1">
          To (UTC)
          <Input type="date" name="to" defaultValue={selection.get('to') ?? ''} />
        </label>
        <label className="grid min-w-0 flex-auto gap-1">
          Exact action
          <Input
            name="action"
            placeholder="All actions"
            defaultValue={selection.get('action') ?? ''}
          />
        </label>
        <Button type="submit">Apply filters</Button>
        {selection.size > 0 && (
          <Button type="button" variant="link" onClick={clear}>
            Clear selection
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="mt-3">
          {error}
        </p>
      )}
    </details>
  );
}
