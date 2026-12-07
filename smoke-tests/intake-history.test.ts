import assert from 'node:assert/strict';
import { createIntakeHistory } from '../lib/intakeHistory.ts';

export async function run() {
  const entries: any[] = [{ previousPage: true }, { __NA: true, tree: 'keep-next-state' }];
  let cursor = 1;
  let serial = 0;
  const storage = new Map<string, string>();
  const listeners = new Set<() => void>();
  let denied = false;
  const host = {
    location: { href: 'https://example.test/intake/overnight' },
    crypto: { randomUUID: () => `flow-${++serial}` },
    sessionStorage: {
      getItem: (key: string) => { if (denied) throw new Error('blocked'); return storage.get(key) || null; },
      setItem: (key: string, value: string) => { if (denied) throw new Error('blocked'); storage.set(key, value); },
    },
    history: {
      get state() { return entries[cursor]; },
      replaceState(value: any) { entries[cursor] = value; },
      pushState(value: any) { entries.splice(cursor + 1); entries.push(value); cursor++; },
      go(delta: number) { cursor += delta; listeners.forEach(fn => fn()); },
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  } as unknown as Window;
  let step = -1;
  let value = { customer: 'Sample Customer', notes: 'Keep roasts', completed: false };
  const mount = () => createIntakeHistory<typeof value>(host, 5, {
    restore: restored => { value = restored; }, step: next => { step = next; }, navigate() {},
  });
  let navigation = mount();
  navigation.save(value);
  assert.equal(step, 0);
  assert.equal(host.history.state.tree, 'keep-next-state');
  navigation.go(1); navigation.go(2); navigation.go(3);
  host.history.go(-1);
  assert.equal(step, 2, 'Browser Back goes to the previous intake step');
  assert.equal(value.notes, 'Keep roasts');
  host.history.go(1);
  assert.equal(step, 3, 'Browser Forward restores the next step');
  navigation.go(1);
  assert.equal(step, 1, 'Step chips use history traversal, not extra entries');
  navigation.go(2);
  assert.equal(entries.length, cursor + 1, 'Next after Back replaces the old forward branch');
  navigation.dispose();
  value = { customer: '', notes: '', completed: false };
  navigation = mount();
  assert.equal(step, 2, 'Reload restores the active history step');
  assert.equal(value.customer, 'Sample Customer', 'Reload restores draft contents');
  navigation.go(3); navigation.go(4);
  navigation.complete({ ...value, completed: true });
  navigation.save({ customer: '', notes: '', completed: false });
  host.history.go(-1);
  assert.equal(value.completed, true, 'Back after submission must not reopen an editable intake');
  const priorCursor = cursor;
  navigation.go(4);
  assert.equal(cursor, priorCursor, 'A completed flow cannot advance to submit again');
  navigation.dispose();
  value = { customer: '', notes: '', completed: false };
  navigation = mount();
  assert.equal(value.completed, true, 'Completion survives reload');
  assert.ok(!JSON.stringify(entries).includes('Sample Customer'), 'No personal data in history');
  host.history.go(-step);
  host.history.go(-1);
  assert.equal(host.history.state.previousPage, true, 'Back on the first step can leave normally');
  navigation.dispose();
  assert.equal(listeners.size, 0);
  cursor = 1; denied = true;
  navigation = mount(); navigation.save(value); navigation.go(1);
  assert.equal(step, 1, 'Blocked session storage must not break step navigation');
  navigation.dispose();
}
