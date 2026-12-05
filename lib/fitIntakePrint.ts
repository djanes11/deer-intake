/** Measure at the fixed Letter-page width after print styles are active. */
export function fitIntakePrint(root: HTMLElement) {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.page'));
  const printableHeight = Math.floor(11 * 96 - 10 * 96 / 25.4 - 18);
  for (const page of pages) {
    page.style.setProperty('--print-scale', '1');
    page.style.setProperty('--print-page-height', '0px');
  }
  for (const page of pages) {
    const height = Math.max(page.scrollHeight, page.getBoundingClientRect().height);
    let scale = Math.min(1, Math.floor(printableHeight / Math.max(1, height) * 1000) / 1000);
    page.style.setProperty('--print-scale', String(scale));
    // Font rounding under CSS zoom can add a few pixels to a crowded sheet.
    for (let attempt = 0; attempt < 3; attempt++) {
      const actualHeight = page.getBoundingClientRect().height;
      if (actualHeight <= printableHeight) break;
      scale = Math.floor(scale * printableHeight / actualHeight * 0.995 * 1000) / 1000;
      page.style.setProperty('--print-scale', String(scale));
    }
    // Stretch blank space above the contact/payment footer to the same page bottom.
    page.style.setProperty('--print-page-height', `${Math.floor(printableHeight / scale)}px`);
    page.dataset.overflow = scale < 1 ? '1' : '0';
  }
}
