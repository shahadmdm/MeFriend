import html2pdf from 'html2pdf.js';
import type { IPeriodicalStatement } from '../../../services/periodicalStatements/periodicalStatementsApiService';

export interface IPeriodicalStatementPdfFilters {
  statementType: 'customer' | 'salesperson';
  code: string;
  fromDate: string;
  toDate: string;
}

// Logo extracted from the supplied statement PDF.
const logo = 'data:image/jpeg;base64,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';
const money = (value: number): string => (value ?? 0).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
const dateOnly = (value: string): string => value ? value.substring(0, 10) : '';
const periodDate = (value: string): string => dateOnly(value).split('-').reverse().join('-');

export const downloadPeriodicalStatementsPdf = async (
  records: readonly IPeriodicalStatement[],
  filters: IPeriodicalStatementPdfFilters
): Promise<void> => {
  if (!records.length) return;
  const code = filters.code.trim();
  const customer = filters.statementType === 'customer';
  const names = new Set(records.filter(row =>
    (customer ? row.customerNo : row.salespersonCode)?.trim().toUpperCase() === code.toUpperCase()
  ).map(row => (customer ? row.customerName : row.salespersonName)?.trim()).filter(Boolean));
  const name = names.size === 1 ? Array.from(names)[0] : '';
  const mixed = new Set(records.map(row => (row.currencyCode || '').trim().toUpperCase())).size > 1;
  const totals = records.reduce((sum, row) => [
    sum[0] + (row.billAmount ?? 0), sum[1] + Math.abs(row.gstAmount ?? 0), sum[2] + (row.totalAmount ?? 0)
  ], [0, 0, 0]);
  const esc = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const logoImage = new Image();
  logoImage.src = logo;
  await logoImage.decode();
  const root = document.createElement('div');
  root.style.cssText = 'width:177mm;background:white;color:black;font:11px Arial,sans-serif;box-sizing:border-box;';
  const widths = [10, 11, 20, 13, 11, 13, 10, 12];
  const cell = (value: string, index: number): string => `<td style="padding:4px 3px;vertical-align:top;overflow-wrap:anywhere;text-align:${index >= 5 ? 'right' : 'left'}">${esc(value)}</td>`;
  // Build each PDF page according to its measured rendered height.
  // A4 content height is 270 mm (297 - 15 - 12); reserve 4 mm
  // for canvas rounding and page-break calculation.
  const createPage = (): HTMLElement => {
    const page = document.createElement('section');
    page.style.cssText = 'box-sizing:border-box;width:177mm;padding:0;';
    page.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:22px">
        <img src="${logo}" alt="Madhyamam" style="width:275px;height:auto;display:block" />
        <div style="text-align:right;font-size:9px;font-weight:bold;line-height:1.5">H.No: 5/3243, U K SANKUNNI ROAD, MAVOOR ROAD, CALICUT-1<br>PH: 0495 2724590, 0495 2724584</div>
      </div>
      <div style="text-align:center;font-size:13px;margin-bottom:12px">Advertisement Periodical Statement</div>
      <div style="margin-bottom:4px">${customer ? 'Advertiser Code' : 'Salesperson Code'} : ${esc(code)}${name ? '-' + esc(name) : ''}</div>
      <div style="margin-bottom:8px">Period : ${esc(periodDate(filters.fromDate))} - ${esc(periodDate(filters.toDate))}</div>
      ${mixed ? '<div style="margin-bottom:6px">Multiple currencies: combined totals omitted.</div>' : ''}
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;line-height:1.35">
        <colgroup>${widths.map(w => `<col style="width:${w}%">`).join('')}</colgroup>
        <thead><tr>${['Bill No','BillDate','Client Name','Ro Num','Ro Date','BillAmount','Gst','Total'].map((h,j) => `<th style="background:#ccddf9;border:1px solid #777;padding:5px 3px;text-align:${j >= 5 ? 'right' : 'left'};font-weight:normal">${h}</th>`).join('')}</tr></thead>
        <tbody></tbody>
        <tfoot><tr style="border-top:1px solid black;border-bottom:1px solid black;break-inside:avoid"><td colspan="5" style="text-align:center;padding:5px">Total</td>${totals.map((v,j) => cell(mixed ? '-' : money(v), j + 5)).join('')}</tr></tfoot>
      </table>`;
    root.appendChild(page);
    return page;
  };
  const createRow = (row: IPeriodicalStatement): HTMLTableRowElement => {
    const tr = document.createElement('tr');
    tr.style.breakInside = 'avoid';
    tr.innerHTML = [row.invoiceNo || '', dateOnly(row.postingDate), row.clientName || '', row.releaseOrderNo || '', dateOnly(row.releaseOrderDate), money(row.billAmount), money(Math.abs(row.gstAmount ?? 0)), money(row.totalAmount)].map(cell).join('');
    return tr;
  };
  const safeCode = code.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `PeriodicalStatement_${safeCode}_${filters.fromDate}_${filters.toDate}.pdf`;
  // Keep report styling independent from the application and wait for assets.
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:177mm;pointer-events:none;';
  host.appendChild(root);
  document.body.appendChild(host);
  try {
    if (document.fonts) await document.fonts.ready;
    const ruler = document.createElement('div');
    ruler.style.cssText = 'height:266mm;width:1px;';
    host.appendChild(ruler);
    const maxHeight = ruler.getBoundingClientRect().height;
    ruler.remove();

    const startPage = async (): Promise<HTMLElement> => {
      const page = createPage();
      await Promise.all(Array.from(page.querySelectorAll('img')).map(image => image.decode()));
      return page;
    };
    let page = await startPage();
    let body = page.querySelector('tbody') as HTMLTableSectionElement;
    for (let index = 0; index < records.length; index++) {
      const tr = createRow(records[index]);
      body.appendChild(tr);
      // Reserve room for the total on every candidate page. On a
      // non-final page the reserved footer is removed before rendering.
      if (page.getBoundingClientRect().height > maxHeight) {
        if (body.rows.length === 1) {
          throw new Error('A statement row is too tall to fit on one PDF page.');
        }
        tr.remove();
        const footer = page.querySelector('tfoot');
        if (footer) footer.remove();
        page = await startPage();
        page.style.breakBefore = 'page';
        body = page.querySelector('tbody') as HTMLTableSectionElement;
        body.appendChild(tr);
        if (page.getBoundingClientRect().height > maxHeight) {
          throw new Error('A statement row is too tall to fit on one PDF page.');
        }
      }
    }
    const options = {
    margin: [15, 16.5, 12, 16.5] as [number, number, number, number], filename,
    image: { type: 'png' as const, quality: 1 },
    html2canvas: { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' as const },
    enableLinks: false,
    pagebreak: { mode: ['css', 'legacy'], avoid: ['tr'] }
    };
    const worker = html2pdf().set(options).from(root).toPdf();
    await worker.get('pdf').then((pdf: {
    getNumberOfPages(): number;
    setPage(page: number): void;
    setFontSize(size: number): void;
    text(text: string, x: number, y: number, options: { align: string }): void;
    internal: { pageSize: { getWidth(): number; getHeight(): number } };
  }) => {
    const pages = pdf.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      pdf.setPage(page);
      pdf.setFontSize(8);
      pdf.text(`Page ${page}/${pages}`, pdf.internal.pageSize.getWidth() / 2,
        pdf.internal.pageSize.getHeight() - 6, { align: 'center' });
    }
  });
    await worker.save();
  } finally {
    host.remove();
  }
};
