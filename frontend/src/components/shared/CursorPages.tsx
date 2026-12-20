import { useSearchParams } from 'react-router-dom';
import { Button } from '../ui/button';

export function useFilters() {
  const [params, setParams] = useSearchParams();
  function change(name: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete('cursor');
    if (value.trim()) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: name === 'q' });
  }
  return { params, change, reset: () => setParams({}) };
}

export function CursorPages({ next }: { next: string | null }) {
  const { params, change } = useFilters();
  if (!params.has('cursor') && !next) return null;
  return (
    <nav className="flex justify-end gap-3 p-4" aria-label="Pagination">
      {params.has('cursor') && (
        <Button variant="outline" onClick={() => change('cursor', '')}>
          First page
        </Button>
      )}
      {next && <Button onClick={() => change('cursor', next)}>Next</Button>}
    </nav>
  );
}
