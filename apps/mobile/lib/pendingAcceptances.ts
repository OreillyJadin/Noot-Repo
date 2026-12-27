export function createPendingAcceptances(onChange: (ids: ReadonlySet<string>) => void) {
  const ids = new Set<string>();
  let latest: symbol | undefined;
  return {
    has: (id: string) => ids.has(id),
    invalidateNavigation: () => { latest = undefined; },
    async run(id: string, action: (canNavigate: () => boolean) => Promise<void>) {
      if (ids.has(id)) return;
      const intent = Symbol();
      latest = intent;
      ids.add(id);
      onChange(new Set(ids));
      try {
        await action(() => latest === intent);
      } finally {
        ids.delete(id);
        onChange(new Set(ids));
      }
    },
  };
}
