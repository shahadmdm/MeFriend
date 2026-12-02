import { SPHttpClient } from '@microsoft/sp-http';
import type { IChequeEntryPayload, IChequeBill } from '../../components/modules/ChequeEntry/ChequeEntryForm';

/**
 * Persist a cheque and its bill allocations as ONE SharePoint list item.
 * All column names below are SharePoint INTERNAL names.
 * Do not use this class until the list columns have been provisioned.
 */
export interface IChequeEntrySharePointServiceOptions {
  spHttpClient: SPHttpClient;
  webAbsoluteUrl: string;
  listTitle: string;
}

export type BCPostingStatus = 'Not Posted' | 'Posting' | 'Posted' | 'Failed' | 'Verification Required';

export interface IChequeEntryListItem {
  refNo: string;
  bcPostingStatus: BCPostingStatus;
  bcPostingError: string;
  bcPostedDate?: string;
  id: number;
  /** SharePoint ETag required for safe, conditional editing. */
  etag?: string;
  companyId: string;
  branchId: string;
  entryDate: string;
  chequeNo: string;
  chequeDate: string;
  bank: string;
  customerNo: string;
  bankAccountNo: string;
  description: string;
  amount: number;
  totalAllocated: number;
  unallocated: number;
  billCount: number;
  bills: readonly IChequeBill[];
  billsReadError: boolean;
}

export interface IChequeEntryListResult {
  entries: readonly IChequeEntryListItem[];
  hasMore: boolean;
}

interface ISharePointChequeItem {
  Id?: number;
  '@odata.etag'?: string;
  'odata.etag'?: string;
  __metadata?: { etag?: string };
  CompanyId?: string;
  BranchId?: string;
  EntryDate?: string;
  ChequeNo?: string;
  ChequeDate?: string;
  Bank?: string;
  CustomerNo?: string;
  BankAccountNo?: string;
  Description?: string;
  Amount?: number;
  TotalAllocated?: number;
  Unallocated?: number;
  BillCount?: number;
  BillsJson?: string;
  RefNo?: string;
  BCPostingStatus?: string;
  BCPostingError?: string;
  BCPostedDate?: string;
}

interface ISharePointChequePage {
  value?: ISharePointChequeItem[];
  'odata.nextLink'?: string;
  '@odata.nextLink'?: string;
  d?: { results?: ISharePointChequeItem[]; __next?: string };
}

/** Entries share the exact list/columns used by save(). */
export class ChequeEntrySharePointService {
  private readonly spHttpClient: SPHttpClient;
  private readonly webAbsoluteUrl: string;
  private readonly listTitle: string;

  constructor(options: IChequeEntrySharePointServiceOptions) {
    this.spHttpClient = options.spHttpClient;
    this.webAbsoluteUrl = options.webAbsoluteUrl.replace(/\/$/, '');
    this.listTitle = options.listTitle;

    if (!this.webAbsoluteUrl || !this.listTitle.trim()) {
      throw new Error('SharePoint web URL and cheque entry list title are required.');
    }
  }

  private static dateOnly(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error('Entry Date and Cheque Date must use YYYY-MM-DD.');
    }
    // For date-only SharePoint fields; confirm how this displays in site regional settings.
    return value + 'T12:00:00Z';
  }


  private static mapItem(
    item: ISharePointChequeItem,
    etag?: string
  ): IChequeEntryListItem {
    let bills: readonly IChequeBill[] = [];
    let billsReadError = false;
    try {
      const decoded: unknown = JSON.parse(item.BillsJson || '[]');
      if (!Array.isArray(decoded)) {
        billsReadError = true;
      } else {
        bills = decoded.filter((bill: IChequeBill) =>
          bill && typeof bill.billNo === 'string' &&
          typeof bill.billAmount === 'number' &&
          typeof bill.balance === 'number' &&
          typeof bill.amount === 'number'
        );
        billsReadError = bills.length !== decoded.length;
      }
    } catch {
      billsReadError = true;
    }
    return {
      id: Number(item.Id || 0),
      refNo: item.RefNo || '',
      bcPostingStatus: ChequeEntrySharePointService.normalizePostingStatus(item.BCPostingStatus),
      bcPostingError: item.BCPostingError || '',
      bcPostedDate: item.BCPostedDate || undefined,
      etag: etag || item['@odata.etag'] || item['odata.etag'] ||
        (item.__metadata && item.__metadata.etag) || undefined,
      companyId: item.CompanyId || '',
      branchId: item.BranchId || '',
      entryDate: item.EntryDate || '',
      chequeNo: item.ChequeNo || '',
      chequeDate: item.ChequeDate || '',
      bank: item.Bank || '',
      customerNo: item.CustomerNo || '',
      bankAccountNo: item.BankAccountNo || '',
      description: item.Description || '',
      amount: Number(item.Amount || 0),
      totalAllocated: Number(item.TotalAllocated || 0),
      unallocated: Number(item.Unallocated || 0),
      billCount: Number(item.BillCount || 0),
      bills,
      billsReadError
    };
  }

  private static normalizePostingStatus(value?: string): BCPostingStatus {
    switch (value) {
      case 'Not Posted':
      case 'Posting':
      case 'Posted':
      case 'Failed':
      case 'Verification Required':
        return value;
      default:
        return 'Verification Required';
    }
  }

  private getItemsUrl(): string {
    const escapedTitle = this.listTitle.replace(/'/g, "''");
    return this.webAbsoluteUrl +
      "/_api/web/lists/getbytitle('" + encodeURIComponent(escapedTitle) + "')/items";
  }

  /**
   * Read the newest 500 entries for ONE selected company, following SharePoint
   * server paging. The hasMore indicator is displayed if the cap is reached.
   * Index CompanyId in SharePoint for lists above the view threshold.
   */
  public async getEntriesForCompany(
    selectedCompanyId: string,
    allowedBranchCodes?: readonly string[]
  ): Promise<IChequeEntryListResult> {
    const companyId = selectedCompanyId.trim();
    if (!companyId) {
      throw new Error('Select an active company to view cheque entries.');
    }

    const select = [
      'Id', 'CompanyId', 'BranchId', 'EntryDate', 'ChequeNo',
      'ChequeDate', 'Bank', 'CustomerNo', 'BankAccountNo', 'Description',
      'Amount', 'TotalAllocated',
      'Unallocated', 'BillCount', 'BillsJson',
      'RefNo', 'BCPostingStatus', 'BCPostingError', 'BCPostedDate'
    ].join(',');
    const escapedCompany = companyId.replace(/'/g, "''");
    // When unit-scoped, include the authorized BranchIds in the OData query.
    // No assigned units must never fall back to a company-wide query.
    const allowedNormalized = allowedBranchCodes === undefined ? undefined :
      new Set(allowedBranchCodes.map(code => code.trim().toUpperCase()).filter(Boolean));
    if (allowedNormalized && allowedNormalized.size === 0) {
      return { entries: [], hasMore: false };
    }
    const unitFilter = allowedBranchCodes === undefined ? '' :
      ' and (' + Array.from(new Set(allowedBranchCodes.map(code => code.trim())
        .filter(Boolean))).map(code => "BranchId eq '" + code.replace(/'/g, "''") + "'")
        .join(' or ') + ')';
    const filter = encodeURIComponent("CompanyId eq '" + escapedCompany + "'" + unitFilter);
    let url: string | undefined = this.getItemsUrl() +
      '?$select=' + select + '&$filter=' + filter +
      '&$orderby=Id%20desc&$top=100';

    const rows: IChequeEntryListItem[] = [];
    const visited = new Set<string>();
    const maximumEntries = 500;

    while (url && rows.length < maximumEntries) {
      // Never follow a nextLink outside the configured SharePoint site.
      if (url.indexOf(this.webAbsoluteUrl + '/_api/') !== 0 || visited.has(url)) {
        throw new Error('SharePoint returned an invalid cheque-entry paging link.');
      }
      visited.add(url);

      const response = await this.spHttpClient.get(
        url,
        SPHttpClient.configurations.v1,
        { headers: { Accept: 'application/json;odata=nometadata' } }
      );
      if (!response.ok) {
        const responseText = await response.text();
        throw new Error(
          'Unable to load cheque entries (HTTP ' + response.status + '): ' +
          (responseText || response.statusText).slice(0, 800)
        );
      }

      const result = await response.json() as ISharePointChequePage;
      const items: ISharePointChequeItem[] = result.value ||
        (result.d && result.d.results) || [];

      items.forEach(item => {
        // Defence in depth: reject rows for another company even if
        // SharePoint returns an unexpectedly broad result.
        if ((item.CompanyId || '').trim().toLowerCase() !== companyId.toLowerCase() ||
            (allowedNormalized && !allowedNormalized.has(
              (item.BranchId || '').trim().toUpperCase()
            ))) {
          return;
        }
        rows.push(ChequeEntrySharePointService.mapItem(item));
      });

      url = result['odata.nextLink'] || result['@odata.nextLink'] ||
        (result.d && result.d.__next) || undefined;
    }

    return {
      entries: rows.slice(0, maximumEntries),
      hasMore: Boolean(url) || rows.length > maximumEntries
    };
  }

  /** Load the current item and ETag, and verify the selected company. */
  public async getEntryForCompany(
    itemId: number,
    selectedCompanyId: string
  ): Promise<IChequeEntryListItem> {
    if (!Number.isSafeInteger(itemId) || itemId <= 0 ||
        !selectedCompanyId || !selectedCompanyId.trim()) {
      throw new Error('Invalid cheque entry or selected company.');
    }
    const select = [
      'Id', 'CompanyId', 'BranchId', 'EntryDate', 'ChequeNo',
      'ChequeDate', 'Bank', 'CustomerNo', 'BankAccountNo', 'Description',
      'Amount', 'TotalAllocated',
      'Unallocated', 'BillCount', 'BillsJson',
      'RefNo', 'BCPostingStatus', 'BCPostingError', 'BCPostedDate'
    ].join(',');
    const url = this.getItemsUrl() + '(' + itemId + ')?$select=' + select;
    const response = await this.spHttpClient.get(
      url,
      SPHttpClient.configurations.v1,
      { headers: { Accept: 'application/json;odata=nometadata' } }
    );
    if (!response.ok) {
      const body = await response.text();
      throw new Error('Unable to open cheque entry (HTTP ' + response.status + '): ' +
        (body || response.statusText).slice(0, 800));
    }
    const item = await response.json() as ISharePointChequeItem;
    if ((item.CompanyId || '').trim().toLowerCase() !==
        selectedCompanyId.trim().toLowerCase()) {
      throw new Error('This cheque does not belong to the selected company.');
    }
    const etagFromHeaders = response.headers.get('ETag') || undefined;
    return ChequeEntrySharePointService.mapItem(item, etagFromHeaders);
  }

  private static buildBody(
    entry: IChequeEntryPayload,
    selectedCompanyId: string
  ): {
    Title: string; CompanyId: string; BranchId: string;
    EntryDate: string; ChequeNo: string; ChequeDate: string;
    Bank: string; Amount: number; BillsJson: string;
    CustomerNo: string; BankAccountNo: string; Description: string;
    TotalAllocated: number; Unallocated: number; BillCount: number;
  } {
    if (!selectedCompanyId || !selectedCompanyId.trim()) {
      throw new Error('Select an active company before saving a cheque.');
    }
    if (!entry.branchId || !entry.chequeNo || !entry.bank ||
        !Number.isFinite(entry.amount) || entry.amount <= 0 ||
        !entry.bills || entry.bills.length === 0) {
      throw new Error('Cheque details and at least one bill assignment are required.');
    }

    if ([entry.customerNo, entry.bankAccountNo, entry.description].some(
      value => (value || '').trim().length > 255
    )) {
      throw new Error('Customer, Bank Account and Description must not exceed 255 characters.');
    }

    // Compare monetary amounts in integer paise to avoid floating-point errors.
    const toPaise = (value: number): number => {
      const paise = Math.round(value * 100);
      if (!Number.isSafeInteger(paise) || Math.abs(value - paise / 100) > 0.00000001) {
        throw new Error('Amounts must have a maximum of two decimal places.');
      }
      return paise;
    };
    const chequePaise = toPaise(entry.amount);
    if (chequePaise <= 0) {
      throw new Error('Cheque amount must be greater than zero.');
    }
    const allocatedPaise = entry.bills.reduce((sum, bill) => {
      if (!bill.billNo || !Number.isFinite(bill.billAmount) || bill.billAmount <= 0 ||
          !Number.isFinite(bill.balance) || bill.balance < 0 ||
          !Number.isFinite(bill.amount) || bill.amount <= 0 ||
          bill.amount > bill.balance + 0.001 ||
          bill.balance > bill.billAmount + 0.001) {
        throw new Error('Invalid bill assignment. Verify amounts and balances.');
      }
      const billPaise = toPaise(bill.amount);
      if (billPaise <= 0) {
        throw new Error('Assigned amount must be greater than zero.');
      }
      const next = sum + billPaise;
      if (!Number.isSafeInteger(next)) {
        throw new Error('Total allocated amount is too large.');
      }
      return next;
    }, 0);

    if (allocatedPaise > chequePaise) {
      throw new Error('Total assigned bill amount exceeds the cheque amount.');
    }
    if (allocatedPaise !== chequePaise) {
      throw new Error('The full cheque amount must be allocated to bills. Unallocated amount must be zero.');
    }
    const allocated = allocatedPaise / 100;

    const billsJson = JSON.stringify(entry.bills);
    if (billsJson.length > 60000) {
      throw new Error('Too many bill assignments for a single SharePoint list item.');
    }

    return {
      Title: entry.chequeNo.trim(),
      CompanyId: selectedCompanyId.trim(),
      BranchId: entry.branchId.trim(),
      EntryDate: ChequeEntrySharePointService.dateOnly(entry.entryDate),
      ChequeNo: entry.chequeNo.trim(),
      ChequeDate: ChequeEntrySharePointService.dateOnly(entry.chequeDate),
      Bank: entry.bank.trim(),
      CustomerNo: (entry.customerNo || '').trim(),
      BankAccountNo: (entry.bankAccountNo || '').trim(),
      Description: (entry.description || '').trim(),
      Amount: chequePaise / 100,
      BillsJson: billsJson,
      TotalAllocated: allocated,
      Unallocated: 0,
      BillCount: entry.bills.length
    };

  }

  public async save(
    entry: IChequeEntryPayload,
    selectedCompanyId: string
  ): Promise<number> {
    const body = ChequeEntrySharePointService.buildBody(entry, selectedCompanyId);

    const url = this.getItemsUrl();

    const response = await this.spHttpClient.post(
      url,
      SPHttpClient.configurations.v1,
      {
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=nometadata'
        },
        body: JSON.stringify({ ...body, BCPostingStatus: 'Not Posted' })
      }
    );

    if (!response.ok) {
      const responseText = await response.text();
      throw new Error(
        'SharePoint save failed (HTTP ' + response.status + '): ' +
        (responseText || response.statusText).slice(0, 800)
      );
    }

    const result: { Id?: number; ID?: number } = await response.json();
    const itemId = result.Id || result.ID;
    if (!itemId) {
      throw new Error('SharePoint returned no item ID. Check the list for the entry before retrying.');
    }
    return itemId;
  }

  /**
   * Update the SAME list item, not a new item. If-Match rejects stale edits.
   * SharePoint ACLs must independently grant Edit Items permission.
   */
  public async update(
    original: IChequeEntryListItem,
    entry: IChequeEntryPayload,
    selectedCompanyId: string,
    postingReference?: string
  ): Promise<void> {
    if (!Number.isSafeInteger(original.id) || original.id <= 0) {
      throw new Error('Invalid SharePoint cheque entry ID.');
    }
    if (!selectedCompanyId ||
        original.companyId.trim().toLowerCase() !== selectedCompanyId.trim().toLowerCase()) {
      throw new Error('The cheque does not belong to the selected company.');
    }
    if (!original.etag || original.etag === '*') {
      throw new Error('SharePoint version information is missing. Refresh and reopen the cheque.');
    }
    if (original.bcPostingStatus === 'Posting') {
      throw new Error('A BC submission is in progress or unresolved. Verify its result before saving another update.');
    }
    if (original.billsReadError) {
      throw new Error('Saved bill data cannot be read safely. Edit is blocked.');
    }

    const body = ChequeEntrySharePointService.buildBody(entry, selectedCompanyId);
    // When supplied, claim posting in the same conditional write as the edit.
    // This prevents another save from changing the payload before submission.
    const updateBody = postingReference === undefined ? body : {
      ...body,
      RefNo: ChequeEntrySharePointService.validateReference(original, postingReference),
      BCPostingStatus: 'Posting',
      BCPostingError: '',
      BCPostedDate: null
    };
    const url = this.getItemsUrl() + '(' + original.id + ')';
    const response = await this.spHttpClient.post(
      url,
      SPHttpClient.configurations.v1,
      {
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=nometadata',
          'IF-MATCH': original.etag,
          'X-HTTP-Method': 'MERGE'
        },
        body: JSON.stringify(updateBody)
      }
    );
    if (!response.ok) {
      if (response.status === 412) {
        throw new Error('Another user changed this cheque. Refresh the list before editing again.');
      }
      const responseText = await response.text();
      throw new Error('SharePoint update failed (HTTP ' + response.status + '): ' +
        (responseText || response.statusText).slice(0, 800));
    }
  }

  /** Claim the saved item before sending the financial transaction to BC. */
  public async beginPosting(
    item: IChequeEntryListItem,
    refNo: string
  ): Promise<void> {
    const reference = ChequeEntrySharePointService.validateReference(item, refNo);
    if (item.bcPostingStatus === 'Posting') {
      throw new Error('A BC submission is already in progress or unresolved.');
    }
    await this.mergePostingFields(item, {
      RefNo: reference,
      BCPostingStatus: 'Posting',
      BCPostingError: '',
      BCPostedDate: null
    });
  }

  private static validateReference(item: IChequeEntryListItem, refNo: string): string {
    const reference = refNo.trim();
    if (!reference || reference.length > 255) {
      throw new Error('Invalid BC reference number.');
    }
    if (item.refNo && item.refNo !== reference) {
      throw new Error('The existing BC reference number must be retained.');
    }
    return reference;
  }

  /** Use a freshly loaded item and ETag after the posting claim. */
  public async finishPosting(
    item: IChequeEntryListItem,
    status: 'Posted' | 'Failed' | 'Verification Required',
    error: string = ''
  ): Promise<void> {
    if (item.bcPostingStatus !== 'Posting' || !item.refNo) {
      throw new Error('No active posting claim exists for this cheque.');
    }
    await this.mergePostingFields(item, {
      BCPostingStatus: status,
      BCPostingError: status === 'Posted' ? '' : error.slice(0, 2000),
      BCPostedDate: status === 'Posted' ? new Date().toISOString() : null
    });
  }

  private async mergePostingFields(
    item: IChequeEntryListItem,
    fields: Record<string, string | null>
  ): Promise<void> {
    if (!Number.isSafeInteger(item.id) || item.id <= 0 ||
        !item.etag || item.etag === '*') {
      throw new Error('Valid item ID and SharePoint version are required.');
    }
    const response = await this.spHttpClient.post(
      this.getItemsUrl() + '(' + item.id + ')',
      SPHttpClient.configurations.v1,
      {
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=nometadata',
          'IF-MATCH': item.etag,
          'X-HTTP-Method': 'MERGE'
        },
        body: JSON.stringify(fields)
      }
    );
    if (!response.ok) {
      if (response.status === 412) {
        throw new Error('The cheque was changed by another request. Refresh before proceeding.');
      }
      throw new Error('Unable to update BC posting status (HTTP ' + response.status + ').');
    }
  }

}
