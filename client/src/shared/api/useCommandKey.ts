import { useRef } from 'react';

export function useCommandKey() {
  const last = useRef<{ fingerprint: string; key: string } | null>(null);

  return (target: string, payload: object): string => {
    const fingerprint = JSON.stringify([target, payload]);
    if (last.current?.fingerprint !== fingerprint) {
      last.current = { fingerprint, key: crypto.randomUUID() };
    }
    return last.current.key;
  };
}
