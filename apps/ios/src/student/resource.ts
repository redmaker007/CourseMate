import { useCallback, useEffect, useRef, useState } from 'react';

import { messageFor, type Page } from './api';
import { useResume } from './lifecycle';

export function usePage<T>(load: (offset: number) => Promise<Page<T>>, keyOf: (item: T) => string) {
  const applied = useRef<Page<T> | null>(null);
  const generation = useRef(0);
  const [data, setData] = useState<Page<T> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const read = useCallback(async (offset: number) => {
    const attempt = ++generation.current;
    setBusy(true);
    setError('');
    try {
      let incoming = await load(offset);
      if (attempt !== generation.current) return;
      const previous = applied.current;
      if (offset !== 0 && previous?.scope === incoming.scope) {
        const items = new Map(previous.items.map(item => [keyOf(item), item]));
        for (const item of incoming.items) items.set(keyOf(item), item);
        incoming = { ...incoming, items: [...items.values()] };
      } else if (offset !== 0) {
        applied.current = null;
        setData(null);
        incoming = await load(0);
        if (attempt !== generation.current) return;
      }
      applied.current = incoming;
      setData(incoming);
    } catch (problem) {
      if (attempt === generation.current) setError(messageFor(problem));
    } finally {
      if (attempt === generation.current) setBusy(false);
    }
  }, [keyOf, load]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return read(0); });
    return () => { active = false; generation.current += 1; };
  }, [read]);
  useResume(() => { void read(0); });
  // 保持引用稳定，外层可以把它放进 useCallback 的依赖。
  const reload = useCallback(() => read(0), [read]);

  return {
    items: data?.items ?? [],
    busy,
    error,
    hasMore: data != null && data.next !== null,
    reload,
    more: () => { if (!busy && data?.next != null) void read(data.next); },
  };
}
