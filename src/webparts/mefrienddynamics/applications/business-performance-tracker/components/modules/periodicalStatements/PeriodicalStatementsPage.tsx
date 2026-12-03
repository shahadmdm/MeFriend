import * as React from 'react';
import type { ILookupOption } from '../../../../../shared/models/ILookupOption';
import { Dropdown } from '../../../../../shared/components/dropdowns/Dropdown';
import type { ChequeCustomerLookupService } from '../../../services/ChequeEntry/ChequeCustomerLookupService';
import { Button } from '../../../../../shared/components/buttons/Button';
import { PageContainer } from '../../../../../shared/components/pageContainer/PageContainer';
import type { IPeriodicalStatement, PeriodicalStatementsApiService } from '../../../services/periodicalStatements/periodicalStatementsApiService';
import styles from './PeriodicalStatementsPage.module.scss';
import { downloadPeriodicalStatementsPdf } from './periodicalStatementsPdf';

export interface IPeriodicalStatementsPageProps {
  selectedCompanyId: string;
  apiService: PeriodicalStatementsApiService;
  customerService: ChequeCustomerLookupService;
  loadSalespersons: (companyId: string, searchText?: string) => Promise<readonly { code: string; name: string }[]>;
}

type StatementType = 'customer' | 'salesperson';
interface IFilters {
  statementType: StatementType;
  code: string;
  fromDate: string;
  toDate: string;
}
const defaultFilters: IFilters = { statementType: 'customer', code: '', fromDate: '', toDate: '' };
const statementOptions: readonly ILookupOption[] = [
  { key: 'customer', value: 'customer', text: 'Customer Wise' },
  { key: 'salesperson', value: 'salesperson', text: 'Salesperson Wise' }
];
const pageSize = 20;
const formatDate = (value: string): string => {
  const date = value ? value.substring(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '—';
  const parts = date.split('-');
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};
const money = (value: number): string => (value ?? 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
const headings = ['BillDate', 'ClientName', 'RoNum', 'RoDate'];
const amountHeadings = ['BillAmount', 'Gst', 'Total'];
const amounts = (row: IPeriodicalStatement): number[] => [row.billAmount, Math.abs(row.gstAmount ?? 0), row.totalAmount];

export const PeriodicalStatementsPage: React.FC<IPeriodicalStatementsPageProps> = ({ selectedCompanyId, apiService, customerService, loadSalespersons }) => {
  const [draftFilters, setDraftFilters] = React.useState<IFilters>({ ...defaultFilters });
  const [appliedFilters, setAppliedFilters] = React.useState<IFilters | undefined>();
  const [records, setRecords] = React.useState<IPeriodicalStatement[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [exportingPdf, setExportingPdf] = React.useState(false);
  const pdfInProgress = React.useRef(false);
  const [error, setError] = React.useState('');
  const [filterError, setFilterError] = React.useState('');
  const [pageIndex, setPageIndex] = React.useState(0);
  const requestId = React.useRef(0);
  const [lookupVersion, setLookupVersion] = React.useState(0);
  const [lookupText, setLookupText] = React.useState('');
  const [lookupOptions, setLookupOptions] = React.useState<ILookupOption[]>([]);
  const [selectedOption, setSelectedOption] = React.useState<ILookupOption | undefined>();
  const [lookupLoading, setLookupLoading] = React.useState(false);
  const [lookupError, setLookupError] = React.useState('');
  const lookupRequestId = React.useRef(0);

  const resetLookup = (): void => {
    ++lookupRequestId.current;
    setLookupVersion(current => current + 1);
    setLookupText('');
    setLookupOptions([]);
    setSelectedOption(undefined);
    setLookupLoading(false);
    setLookupError('');
  };

  React.useEffect(() => {
    ++requestId.current;
    resetLookup();
    setDraftFilters({ ...defaultFilters });
    setAppliedFilters(undefined);
    setRecords([]);
    setLoading(false);
    setError('');
    setFilterError('');
    setPageIndex(0);
    return () => { ++requestId.current; ++lookupRequestId.current; };
  }, [selectedCompanyId, apiService]);

  // The shared Dropdown already debounces remote searches by 300ms.
  const searchCustomers = React.useCallback((value: string): void => {
    const id = ++lookupRequestId.current;
    const query = value.trim();
    setLookupText(query);
    setLookupError('');
    setLookupOptions([]);
    if (query.length < 3) {
      setLookupLoading(false);
      return;
    }
    setLookupLoading(true);
    void (async (): Promise<void> => {
      try {
        const items = await customerService.searchCustomers(query);
        if (id !== lookupRequestId.current) return;
        setLookupOptions(items.map(item => ({
          key: item.number,
          value: item.number,
          text: `${item.number} — ${item.name}${item.name2 ? ' ' + item.name2 : ''}`
        })));
      } catch (err) {
        if (id === lookupRequestId.current) {
          setLookupError(err instanceof Error ? err.message : 'Unable to load customers.');
        }
      } finally {
        if (id === lookupRequestId.current) setLookupLoading(false);
      }
    })();
  }, [customerService]);

  // Salespersons are cached by the existing service; the shared Dropdown
  // searches the complete company-specific list locally.
  React.useEffect(() => {
    if (draftFilters.statementType !== 'salesperson') return;
    const id = ++lookupRequestId.current;
    setLookupLoading(true);
    setLookupError('');
    setLookupOptions([]);
    void (async (): Promise<void> => {
      try {
        const items = await loadSalespersons(selectedCompanyId);
        if (id !== lookupRequestId.current) return;
        setLookupOptions(items.map(item => ({
          key: item.code, value: item.code, text: `${item.code} — ${item.name}`
        })));
      } catch (err) {
        if (id === lookupRequestId.current) {
          setLookupError(err instanceof Error ? err.message : 'Unable to load salespersons.');
        }
      } finally {
        if (id === lookupRequestId.current) setLookupLoading(false);
      }
    })();
    return () => { ++lookupRequestId.current; };
  }, [draftFilters.statementType, selectedCompanyId, loadSalespersons, lookupVersion]);

  const dropdownOptions = selectedOption && !lookupOptions.some(option => option.key === selectedOption.key)
    ? [selectedOption, ...lookupOptions] : lookupOptions;

  const load = async (filters: IFilters): Promise<void> => {
    const id = ++requestId.current;
    setAppliedFilters({ ...filters });
    setLoading(true);
    setRecords([]);
    setError('');
    setPageIndex(0);
    try {
      const result = await apiService.getStatements({
        companyId: selectedCompanyId,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        customerNo: filters.statementType === 'customer' ? filters.code.trim() : undefined,
        salespersonCode: filters.statementType === 'salesperson' ? filters.code.trim() : undefined
      });
      if (id === requestId.current) setRecords(result);
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : 'Unable to load statements.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };
  const handleApply = (): void => {
    if (!draftFilters.code.trim() || !draftFilters.fromDate || !draftFilters.toDate) {
      setFilterError('Select a customer or salesperson and enter both posting dates.');
      return;
    }
    if (draftFilters.fromDate > draftFilters.toDate) {
      setFilterError('Posting Date From must be on or before Posting Date To.');
      return;
    }
    setFilterError('');
    void load(draftFilters);
  };
  const handleClear = (): void => {
    ++requestId.current;
    resetLookup();
    setDraftFilters({ ...defaultFilters });
    setAppliedFilters(undefined);
    setRecords([]);
    setLoading(false);
    setError('');
    setFilterError('');
    setPageIndex(0);
  };
  const pages = Math.max(1, Math.ceil(records.length / pageSize));
  const safePageIndex = Math.min(pageIndex, pages - 1);
  const visible = records.slice(safePageIndex * pageSize, (safePageIndex + 1) * pageSize);
  const invoiceCount = new Set(records.map(row => row.invoiceNo).filter(Boolean)).size;
  const currencies = new Set(records.map(row => (row.currencyCode || '').trim().toUpperCase()));
  const mixedCurrencies = currencies.size > 1;
  const totals = records.reduce((sum, row) => sum.map((value, index) => value + (amounts(row)[index] ?? 0)), [0, 0, 0]);
  const totalLabel = (index: number): string => mixedCurrencies ? '—' : money(totals[index]);

  return (
    <PageContainer title="Periodical Statements" description="View customer-wise and salesperson-wise statements for the selected company.">
      <div className={styles.layout}>
        <section className={styles.filterPanel} aria-label="Statement filters">
          <div className={styles.toolbar}>
            <div><h3>Periodical statements</h3><p>Select a statement type and posting date range.</p></div>
            <div className={styles.actions}>
              <Button label={exportingPdf ? "Preparing PDF..." : "Download PDF"} variant="primary" disabled={exportingPdf || loading || !!error || !appliedFilters || records.length === 0}
                onClick={() => {
                  if (!appliedFilters || loading || error || records.length === 0 || pdfInProgress.current) return;
                  pdfInProgress.current = true;
                  setExportingPdf(true);
                  setFilterError('');
                  void (async (): Promise<void> => {
                    try {
                      await downloadPeriodicalStatementsPdf(records, appliedFilters);
                    } catch (err) {
                      setFilterError(err instanceof Error ? err.message : 'Unable to generate PDF.');
                    } finally {
                      pdfInProgress.current = false;
                      setExportingPdf(false);
                    }
                  })();
                }} />
              <Button label="Refresh" disabled={exportingPdf || loading || !appliedFilters} onClick={() => { if (appliedFilters) void load(appliedFilters); }} />
            </div>
          </div>
          <div className={styles.filters}>
            <Dropdown label="Statement Type" options={statementOptions} value={draftFilters.statementType}
              onChange={value => {
                if ((value === 'customer' || value === 'salesperson') && value !== draftFilters.statementType) {
                  resetLookup();
                  setDraftFilters(current => ({ ...current, statementType: value, code: '' }));
                }
              }} />
            <div>
              <Dropdown
                key={`${selectedCompanyId}:${draftFilters.statementType}:${lookupVersion}`}
                label={draftFilters.statementType === 'customer' ? 'Customer' : 'Salesperson'}
                placeholder={draftFilters.statementType === 'customer' ? 'Search customer' : 'Search salesperson'}
                options={dropdownOptions}
                value={draftFilters.code || undefined}
                searchable
                remoteSearch={draftFilters.statementType === 'customer'}
                onSearch={draftFilters.statementType === 'customer' ? searchCustomers : undefined}
                disabled={loading || exportingPdf}
                loading={draftFilters.statementType === 'salesperson' && lookupLoading}
                errorMessage={lookupError || undefined}
                onChange={value => {
                  const code = typeof value === 'string' ? value : '';
                  setSelectedOption(dropdownOptions.find(option => option.value === code));
                  setDraftFilters(current => ({ ...current, code }));
                  setFilterError('');
                }}
              />
              {draftFilters.statementType === 'customer' && !lookupError ? (
                <span role="status" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                  {lookupLoading ? 'Searching customers...' : lookupText.length < 3 ? 'Type at least 3 characters to search.' : ''}
                </span>
              ) : null}
              {draftFilters.statementType === 'salesperson' && lookupError ? (
                <Button label="Retry lookup" onClick={() => setLookupVersion(current => current + 1)} />
              ) : null}
            </div>
            <div className={styles.dateFilter}>
              <label htmlFor="statement-from-date" className={styles.dateFilterLabel}>Posting Date From</label>
              <input id="statement-from-date" type="date" className={styles.dateFilterInput} value={draftFilters.fromDate}
                onChange={event => { const value = event.currentTarget.value; setDraftFilters(current => ({ ...current, fromDate: value })); }} />
            </div>
            <div className={styles.dateFilter}>
              <label htmlFor="statement-to-date" className={styles.dateFilterLabel}>Posting Date To</label>
              <input id="statement-to-date" type="date" className={styles.dateFilterInput} value={draftFilters.toDate}
                onChange={event => { const value = event.currentTarget.value; setDraftFilters(current => ({ ...current, toDate: value })); }} />
            </div>
          </div>
          <div className={styles.actions} style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <Button label="Clear" disabled={exportingPdf} onClick={handleClear} />
            <Button label="Apply" variant="primary" disabled={loading || exportingPdf} onClick={handleApply} />
          </div>
          {lookupLoading ? <p className={styles.warning} role="status">Loading {draftFilters.statementType === 'customer' ? 'customers' : 'salespersons'}...</p> : null}
          {!lookupLoading && !lookupError && !selectedOption && lookupText.trim().length >= (draftFilters.statementType === 'customer' ? 3 : 1) && lookupOptions.length === 0 ? <p className={styles.warning}>No matching options found.</p> : null}
          {filterError ? <p className={styles.warning} role="alert">{filterError}</p> : null}
          {mixedCurrencies ? <p className={styles.warning}>Multiple currency codes returned. Combined monetary totals are not displayed.</p> : null}
        </section>
        {error ? <div className={styles.error} role="alert">Could not load statements: {error}. Select Refresh to retry.</div> : null}
        {appliedFilters && !error && !loading ? (
          <div className={styles.summaryGrid} aria-label="Statement overview">
            <div className={styles.summaryItem}><span>Total Invoices</span><strong>{invoiceCount}</strong></div>
            <div className={styles.summaryItem}><span>Bill Amount</span><strong>{totalLabel(0)}</strong></div>
            <div className={styles.summaryItem}><span>GST Amount</span><strong>{totalLabel(1)}</strong></div>
            <div className={styles.summaryItem}><span>Total Amount</span><strong>{totalLabel(2)}</strong></div>
          </div>
        ) : null}
        <section className={styles.tableShell} aria-label="Periodical statement results">
          <div className={styles.tableHeader}>
            <strong>Statement Results <span className={styles.count}>{records.length} rows</span></strong>
            <span className={styles.hint}>Scroll horizontally for more columns</span>
          </div>
          {appliedFilters ? <div className={styles.state} style={{ padding: '8px 16px', textAlign: 'left' }}>
            Applied: {appliedFilters.statementType === 'customer' ? 'Customer' : 'Salesperson'} {appliedFilters.code} | {formatDate(appliedFilters.fromDate)} – {formatDate(appliedFilters.toDate)}
          </div> : null}
          {loading ? <div className={styles.state} role="status">Loading periodical statements...</div> : error ? (
            <div className={styles.state}>The list could not be loaded.</div>
          ) : !appliedFilters ? (
            <div className={styles.state}>Select filters and click Apply to load statements.</div>
          ) : records.length === 0 ? (
            <div className={styles.state}>No statements found for these filters.</div>
          ) : (
            <>
              <div className={styles.tableScroll} role="region" tabIndex={0} aria-label="Periodical statements table">
                <table className={styles.table}>
                  <caption className={styles.srOnly}>Periodical statements for the selected company</caption>
                  <thead><tr>
                    <th scope="col">BillNo</th>
                    {headings.map(heading => <th key={heading} scope="col">{heading}</th>)}
                    {amountHeadings.map(heading => <th key={heading} className={styles.numeric} scope="col">{heading}</th>)}
                  </tr></thead>
                  <tbody>{visible.map((row, index) => (
                    <tr key={`${row.invoiceNo}-${safePageIndex * pageSize + index}`}>
                      <td>{row.invoiceNo || '—'}</td>
                      {[formatDate(row.postingDate), row.clientName, row.releaseOrderNo, formatDate(row.releaseOrderDate)].map((value, column) => <td key={column}>{value || '—'}</td>)}
                      {amounts(row).map((value, column) => <td key={column} className={styles.numeric}>{money(value)}</td>)}
                    </tr>
                  ))}</tbody>
                  <tfoot><tr>
                    <th scope="row" colSpan={5}>Grand Total (all rows)</th>
                    {totals.map((_, index) => <td key={index} className={styles.numeric}><strong>{totalLabel(index)}</strong></td>)}
                  </tr></tfoot>
                </table>
              </div>
              <div className={styles.pagination}>
                <span>Showing {safePageIndex * pageSize + 1}–{Math.min((safePageIndex + 1) * pageSize, records.length)} of {records.length}</span>
                <div>
                  <button type="button" disabled={safePageIndex === 0} onClick={() => setPageIndex(current => Math.max(0, current - 1))}>Previous</button>
                  <span> Page {safePageIndex + 1} of {pages} </span>
                  <button type="button" disabled={safePageIndex >= pages - 1} onClick={() => setPageIndex(current => Math.min(pages - 1, current + 1))}>Next</button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </PageContainer>
  );
};
