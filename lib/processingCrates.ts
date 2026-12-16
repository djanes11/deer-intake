import {
  buildSmallLabelSet, connectSmallLabelPrinter, readSmallLabelSettings, sendSmallLabelSet, smallLabelData,
} from '@/lib/smallLabelPrinting';

async function authorize() {
  const response = await fetch('/api/staff/session', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Unable to verify staff session.');
}

// Keep each pair together even if the next deer is scanned while DYMO is busy.
let queue = Promise.resolve();
export function printProcessingCrates(tag: string, result: Record<string, any>) {
  if (result.ok !== true || result.progressedField !== 'status' || result.nextStatus !== 'Processing') return;
  const settings = readSmallLabelSettings();
  if (!settings.autoPrintCrates || !settings.cratePrinter) return;
  const data = smallLabelData(result.job || {});
  const task = queue.then(async () => {
    if (data.tag !== tag) throw new Error('Could not verify the scanned tag.');
    const labels = buildSmallLabelSet(data, 2).slice(1);
    const sdk = await connectSmallLabelPrinter();
    await sendSmallLabelSet(sdk, settings, labels, authorize);
  });
  queue = task.catch(() => {}); // Allow the next deer through, never retry an uncertain print.
  return task;
}
