const MARKER = 'wgbbPublicIntake';
const PREFIX = 'wgbb.public-intake.v1:';
type Entry = { id: string; step: number };
type Snapshot<T> = { value: T; completed: boolean; savedAt: number };

// Keep customer details out of URLs and browser history; drafts belong to this tab.
export function createIntakeHistory<T>(host: Window, count: number, handlers: {
  restore(value: T): void;
  step(step: number): void;
  navigate(): void;
}) {
  let entry: Entry;
  let snapshot: Snapshot<T> | null = null;
  let pending = false;
  function readEntry(): Entry | null {
    const value = host.history.state?.[MARKER];
    return value && typeof value.id === 'string' && /^[a-z0-9-]+$/i.test(value.id)
      && Number.isInteger(value.step) && value.step >= 0 && value.step < count ? value : null;
  }
  function write(step: number, push = false) {
    entry = { ...entry, step };
    host.history[push ? 'pushState' : 'replaceState']({ ...host.history.state, [MARKER]: entry }, '', host.location.href);
  }
  function store() {
    try { host.sessionStorage.setItem(PREFIX + entry.id, JSON.stringify(snapshot)); } catch { /* History still works when storage is unavailable. */ }
  }
  entry = readEntry() || { id: host.crypto.randomUUID(), step: 0 };
  try {
    const saved = JSON.parse(host.sessionStorage.getItem(PREFIX + entry.id) || 'null');
    if (saved && typeof saved.value === 'object' && saved.value && typeof saved.completed === 'boolean'
      && (saved.completed || Date.now() - saved.savedAt < 24 * 60 * 60 * 1000)) snapshot = saved;
  } catch { /* Start a fresh draft if storage is unavailable or invalid. */ }
  if (snapshot) handlers.restore(snapshot.value);
  else entry = { id: host.crypto.randomUUID(), step: 0 };
  write(entry.step);
  handlers.step(entry.step);
  function pop() {
    const next = readEntry();
    if (!next || next.id !== entry.id) return; // Let Back leave the first step normally.
    entry = next;
    pending = false;
    handlers.navigate();
    handlers.step(entry.step);
    if (snapshot?.completed) handlers.restore(snapshot.value);
  }
  host.addEventListener('popstate', pop);
  return {
    save(value: T) {
      if (snapshot?.completed) return;
      snapshot = { value, completed: false, savedAt: Date.now() };
      store();
    },
    complete(value: T) {
      snapshot = { value, completed: true, savedAt: Date.now() };
      store();
    },
    go(step: number) {
      if (snapshot?.completed || pending || step === entry.step || step < 0 || step >= count) return;
      if (step < entry.step) {
        pending = true;
        host.history.go(step - entry.step);
      } else if (step === entry.step + 1) {
        write(step, true);
        handlers.navigate();
        handlers.step(step);
      }
    },
    dispose() { host.removeEventListener('popstate', pop); },
  };
}
