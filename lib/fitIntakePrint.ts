/** Measure at the fixed Letter-page width after print styles are active. */
export function fitIntakePrint(root: HTMLElement) {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.page'));
  const printableHeight = Math.floor(11 * 96 - 10 * 96 / 25.4 - 18);
  for (const page of pages) page.style.setProperty('--print-scale', '1');
  for (const page of pages) {
    const height = Math.max(page.scrollHeight, page.getBoundingClientRect().height);
    const scale = Math.min(1, Math.floor(printableHeight / Math.max(1, height) * 1000) / 1000);
    page.style.setProperty('--print-scale', String(scale));
    page.dataset.overflow = scale < 1 ? '1' : '0';
  }
}
