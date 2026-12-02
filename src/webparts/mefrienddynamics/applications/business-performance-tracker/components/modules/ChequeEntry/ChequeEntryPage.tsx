import * as React from 'react';
import { SPHttpClient } from '@microsoft/sp-http';
import type { ApiClient } from '../../../../../shared/api/apiClient';
import type { ChequeCustomerLookupService } from '../../../services/ChequeEntry/ChequeCustomerLookupService';
import type { ILookupOption } from '../../../../../shared/models/ILookupOption';
import { ChequeEntryPostApiService, type IChequeEntryPostRequest } from '../../../services/ChequeEntry/ChequeEntryPostApiService';
import { BillAmountApiService } from '../../../services/ChequeEntry/BillAmountApiService';
import type { UnitService } from '../../../services/units/unitService';
import type {
  BusinessPerformanceUnitAccessService
} from '../../../services/access/businessPerformanceUnitAccessService';
import { AppLoader } from '../../../../../shared/components/loaders/AppLoader';
import { ErrorState } from '../../../../../shared/components/errorState/ErrorState';
import { getUserFriendlyError } from '../../../../../shared/api/apiErrorHandler';
import ChequeEntryForm, {
  IBranchOption,
  IChequeEntryPayload
} from './ChequeEntryForm';
import { ChequeEntryList } from './ChequeEntryList';
import { ChequeEntryDetails } from './ChequeEntryDetails';
import {
  ChequeEntrySharePointService,
  IChequeEntryListItem
} from '../../../services/ChequeEntry/ChequeEntrySharePointService';

export interface IChequeEntryPageProps {
  spHttpClient: SPHttpClient;
  apiClient: ApiClient;
  customerService: ChequeCustomerLookupService;
  webAbsoluteUrl: string;
  selectedCompanyId: string;
  unitService: UnitService;
  unitAccessService: BusinessPerformanceUnitAccessService;
  /** User ID from the verified BPT authorization gate (not the SP user ID). */
  appUserId?: number;
  /** Independent Cheque Entry create/edit permissions. */
  canCreate: boolean;
  canManage: boolean;
  /** Existing SharePoint list with the documented column internal names. */
  listTitle: string;
}

// Must match the company hardcoded in the backend ChequeEntry POST URL.
// Ideal Publications Trust (IPT).
const chequePostingCompanyId = 'bd36648e-7581-f011-b4ca-7c1e523b2493';

const normalizeBranch = (value: string): string => value.trim().toUpperCase();

interface IChequeUnitScope {
  companyId: string;
  appUserId: number;
  branches: IBranchOption[];
  codes: readonly string[];
}

/** Resolve SharePoint unit lookup IDs against ACTIVE Unit Master records. */
const getAllowedBranches = (
  assignedIds: readonly number[],
  units: readonly { id: number; unitCode?: string; unitName: string; isActive: boolean }[]
): IBranchOption[] => {
  const allowedIds = new Set(assignedIds);
  const seen = new Set<string>();
  const options: IBranchOption[] = [];
  units.forEach(unit => {
    const code = (unit.unitCode || '').trim();
    const normalizedCode = normalizeBranch(code);
    if (!allowedIds.has(unit.id) || !unit.isActive || !normalizedCode ||
        seen.has(normalizedCode)) return;
    seen.add(normalizedCode);
    const name = (unit.unitName || '').trim() || code;
    options.push({ id: code, name: name === code ? code : name + ' (' + code + ')' });
  });
  options.sort((left, right) => left.name.localeCompare(right.name));
  return options;
};

export const ChequeEntryPage: React.FC<IChequeEntryPageProps> = props => {
  const isIptCompany = props.selectedCompanyId.trim().toLowerCase() === chequePostingCompanyId;
  const [unitScope, setUnitScope] = React.useState<IChequeUnitScope>();
  const [loadingBranches, setLoadingBranches] = React.useState(true);
  const [branchError, setBranchError] = React.useState('');
  const [unitRefreshVersion, setUnitRefreshVersion] = React.useState(0);
  const currentUnitScope = unitScope &&
    unitScope.companyId === props.selectedCompanyId &&
    unitScope.appUserId === props.appUserId ? unitScope : undefined;
  const branches = currentUnitScope ? currentUnitScope.branches : [];
  const [entries, setEntries] = React.useState<readonly IChequeEntryListItem[]>([]);
  const [loadingEntries, setLoadingEntries] = React.useState(true);
  const [entryError, setEntryError] = React.useState('');
  const [hasMore, setHasMore] = React.useState(false);
  const [mode, setMode] = React.useState<'list' | 'create' | 'view' | 'edit'>('list');
  const [selectedEntry, setSelectedEntry] =
    React.useState<IChequeEntryListItem | undefined>();
  const [openingEntry, setOpeningEntry] = React.useState(false);
  const [openError, setOpenError] = React.useState('');
  const [postingNotice, setPostingNotice] = React.useState('');
  const openRequestId = React.useRef(0);
  const [refreshVersion, setRefreshVersion] = React.useState(0);
  const listRequestId = React.useRef(0);

  // Unit Access is per App User AND selected company. Fail closed if
  // assignments cannot be verified; never use all global Unit Master rows.
  React.useEffect(() => {
    let active = true;
    setLoadingBranches(true);
    setBranchError('');
    setUnitScope(undefined);
    setMode('list');
    setSelectedEntry(undefined);
    openRequestId.current += 1;
    listRequestId.current += 1;

    if (!props.selectedCompanyId || !props.appUserId ||
        !Number.isSafeInteger(props.appUserId) || props.appUserId <= 0) {
      setBranchError('Unable to verify your Cheque Entry unit access.');
      setLoadingBranches(false);
      return () => { active = false; };
    }

    const loadScope = async (): Promise<void> => {
      try {
        const [assignedIds, units] = await Promise.all([
          props.unitAccessService.getAssignedUnitIds(
            props.appUserId as number, props.selectedCompanyId
          ),
          props.unitService.getUnits()
        ]);
        if (!active) return;
        const allowedBranches = getAllowedBranches(assignedIds, units);
        if (allowedBranches.length === 0) {
          setBranchError(
            'No active units are assigned to you for this company. ' +
            'Ask an administrator to configure Settings → Unit Access.'
          );
          return;
        }
        setUnitScope({
          companyId: props.selectedCompanyId,
          appUserId: props.appUserId as number,
          branches: allowedBranches,
          codes: allowedBranches.map(branch => branch.id)
        });
      } catch (loadError) {
        if (active) {
          setBranchError('Could not verify Cheque Entry unit access: ' +
            getUserFriendlyError(loadError));
        }
      } finally {
        if (active) setLoadingBranches(false);
      }
    };
    void loadScope();
    return () => { active = false; };
  }, [props.selectedCompanyId, props.appUserId,
    props.unitAccessService, props.unitService, unitRefreshVersion]);

  // Recheck the actual saved assignments before sensitive operations.
  const getFreshAllowedCodes = React.useCallback(async (): Promise<Set<string>> => {
    if (!props.selectedCompanyId || !props.appUserId ||
        !Number.isSafeInteger(props.appUserId) || props.appUserId <= 0) {
      throw new Error('Unable to identify your authorized units.');
    }
    const [assignedIds, units] = await Promise.all([
      props.unitAccessService.getAssignedUnitIds(props.appUserId, props.selectedCompanyId),
      props.unitService.getUnits()
    ]);
    const codes = getAllowedBranches(assignedIds, units).map(branch =>
      normalizeBranch(branch.id)
    );
    if (codes.length === 0) {
      throw new Error('You have no active units assigned for this company.');
    }
    return new Set(codes);
  }, [props.selectedCompanyId, props.appUserId,
    props.unitAccessService, props.unitService]);

  const service = React.useMemo(() => new ChequeEntrySharePointService({
    spHttpClient: props.spHttpClient,
    webAbsoluteUrl: props.webAbsoluteUrl,
    listTitle: props.listTitle
  }), [props.spHttpClient, props.webAbsoluteUrl, props.listTitle]);

  const postService = React.useMemo(
    () => new ChequeEntryPostApiService(props.apiClient),
    [props.apiClient]
  );

  const billAmountService = React.useMemo(
    () => new BillAmountApiService(props.apiClient),
    [props.apiClient]
  );

  const lookupBillAmount = React.useCallback(async (invoiceNo: string) => {
    if (!currentUnitScope) {
      throw new Error('Unable to verify your Cheque Entry unit access.');
    }
    return billAmountService.getBillAmount(props.selectedCompanyId, invoiceNo);
  }, [billAmountService, props.selectedCompanyId, currentUnitScope]);

  // Search only when requested by the form; never preload the customer master.
  const searchCustomers = React.useCallback(async (query: string): Promise<readonly ILookupOption[]> => {
    if (!isIptCompany || !currentUnitScope || !((mode === 'create' && props.canCreate) ||
        (mode === 'edit' && props.canManage))) {
      throw new Error('Customer lookup is unavailable for this action.');
    }
    if (query.trim().length < 3) return [];
    const result = await props.customerService.searchCustomers(query);
    const seen = new Set<string>();
    const options: ILookupOption[] = [];
    result.forEach(customer => {
      const number = customer.number.trim();
      const code = number.toUpperCase();
      if (!number || seen.has(code)) return;
      seen.add(code);
      const name = customer.name.trim();
      const accountNo = customer.name2.trim();
      options.push({ key: number, value: number,
        text: `${name || number} (${number}) — ${accountNo || 'No BC account code'}` });
    });
    return options;
  }, [isIptCompany, currentUnitScope, mode, props.canCreate, props.canManage, props.customerService]);

  // Request only assigned branches from SharePoint (not the whole company).
  // Avoid queries entirely while Unit Access is unverified.
  React.useEffect(() => {
    const requestId = ++listRequestId.current;
    setLoadingEntries(true);
    setEntryError('');
    setEntries([]);
    setHasMore(false);
    if (!currentUnitScope) {
      setLoadingEntries(false);
      return () => { listRequestId.current += 1; };
    }
    void service.getEntriesForCompany(props.selectedCompanyId, currentUnitScope.codes)
      .then(result => {
        if (listRequestId.current !== requestId) return;
        const allowed = new Set(currentUnitScope.codes.map(normalizeBranch));
        setEntries(result.entries.filter(entry => allowed.has(
          normalizeBranch(entry.branchId)
        )));
        setHasMore(result.hasMore);
      })
      .catch(loadError => {
        if (listRequestId.current !== requestId) return;
        setEntryError(getUserFriendlyError(loadError));
      })
      .then(() => {
        if (listRequestId.current === requestId) setLoadingEntries(false);
      });
    return () => { listRequestId.current += 1; };
  }, [service, props.selectedCompanyId, currentUnitScope, refreshVersion]);

  React.useEffect(() => {
    openRequestId.current += 1;
    setMode('list');
    setSelectedEntry(undefined);
    setOpenError('');
    setPostingNotice('');
  }, [props.selectedCompanyId]);

  const handleSave = React.useCallback(
    async (entry: IChequeEntryPayload): Promise<void> => {
      if (loadingBranches || branchError || !currentUnitScope ||
          !branches.some(branch => normalizeBranch(branch.id) ===
            normalizeBranch(entry.branchId))) {
        throw new Error('Select an authorized active branch before saving.');
      }
      if (mode === 'edit' && !props.canManage) {
        throw new Error('You do not have permission to edit cheques.');
      }
      if (mode !== 'edit' && !props.canCreate) {
        throw new Error('You do not have permission to create cheques.');
      }
      const freshAllowed = await getFreshAllowedCodes();
      if (!freshAllowed.has(normalizeBranch(entry.branchId)) ||
          (mode === 'edit' && selectedEntry &&
           !freshAllowed.has(normalizeBranch(selectedEntry.branchId)))) {
        throw new Error('You no longer have Unit Access for this cheque branch.');
      }
      // The backend POST targets one fixed company; never post another company's data.
      if (!isIptCompany) {
        throw new Error('Cheque creation and posting are available only for Ideal Publications Trust (IPT).');
      }
      if (mode === 'edit' && !selectedEntry) {
        throw new Error('Selected cheque is unavailable. Reopen it from the list.');
      }
      if (mode === 'edit' && selectedEntry?.bcPostingStatus === 'Posting') {
        throw new Error('A BC submission is in progress or unresolved. Verify its result before saving another update.');
      }
      const customerNo = (entry.customerNo || '').trim();
      const bankAccountNo = (entry.bankAccountNo || '').trim();
      if (!customerNo || !bankAccountNo || !entry.bills.length ||
          !Number.isFinite(entry.amount) || entry.amount <= 0) {
        throw new Error('Complete the cheque details before posting.');
      }
      const invoiceNumbers = new Set<string>();
      for (const bill of entry.bills) {
        const key = bill.billNo.trim().toUpperCase();
        if (!key || invoiceNumbers.has(key) || !Number.isFinite(bill.amount) || bill.amount <= 0) {
          throw new Error('Bill assignments must have unique invoice numbers and positive amounts.');
        }
        invoiceNumbers.add(key);
      }
      // Resolve the actual BC account from name2 before saving. Never use
      // the customer identifier or a partial search match as the BC account.
      const customers = await props.customerService.searchCustomers(customerNo);
      const exactMatches = customers.filter(customer =>
        customer.number.trim().toUpperCase() === customerNo.toUpperCase());
      if (exactMatches.length !== 1) {
        throw new Error('Unable to verify the selected customer number. Reselect the customer before saving.');
      }
      const accountNo = (exactMatches[0].name2 || '').trim();
      if (!/^(15|16)/.test(accountNo)) {
        throw new Error('The selected customer must have a valid 15 or 16 series account code in name2.');
      }
      setPostingNotice('');
      const makeReference = (id: number): string => {
        const idText = String(id);
        return 'BPT-IPT-' + (idText.length < 6 ? ('000000' + idText).slice(-6) : idText);
      };
      let itemId: number;
      let reference: string;
      const updating = mode === 'edit' && Boolean(selectedEntry);
      if (mode === 'edit' && selectedEntry) {
        itemId = selectedEntry.id;
        reference = selectedEntry.refNo || makeReference(itemId);
        // Save the edit and claim posting in one ETag-protected write.
        await service.update(selectedEntry, entry, props.selectedCompanyId, reference);
      } else {
        itemId = await service.save(entry, props.selectedCompanyId);
        reference = makeReference(itemId);
      }

      // From this point on, SharePoint has saved the entry. Do not throw a
      // posting failure back into the create form, which could create another item.
      let claimedItem: IChequeEntryListItem | undefined;
      let requestStarted = false;
      let bcConfirmed = false;
      try {
        const saved = await service.getEntryForCompany(itemId, props.selectedCompanyId);
        if (updating) {
          if (saved.bcPostingStatus !== 'Posting' || saved.refNo !== reference) {
            throw new Error('Unable to verify the posting claim for this update.');
          }
          claimedItem = saved;
        }
        const allowed = await getFreshAllowedCodes();
        if (!allowed.has(normalizeBranch(saved.branchId))) {
          throw new Error('Unit Access changed before posting.');
        }
        if (saved.customerNo.trim().toUpperCase() !== customerNo.toUpperCase()) {
          throw new Error('Saved customer number changed before posting. Verify the entry.');
        }
        const payload: IChequeEntryPostRequest = {
          journalTemplateName: 'BANK RECE',
          journalBatchName: 'ADVT-REC',
          postingDate: saved.entryDate.substring(0, 10),
          documentType: '',
          refNo: reference,
          description: saved.description || 'Bank Receipt Entry',
          accountType: 'Customer',
          accountNo: accountNo,
          amount: saved.amount.toFixed(2),
          balAccountType: 'Bank Account',
          balAccountNo: saved.bankAccountNo,
          chequeNo: saved.chequeNo,
          chequeDate: saved.chequeDate.substring(0, 10),
          bankName: saved.bank,
          voucherDimensions: [
            { dimensionCode: 'BRANCH', dimensionValueCode: saved.branchId },
            { dimensionCode: 'DEPARTMENT', dimensionValueCode: 'ADVT' }
          ],
          appliesToInvoices: saved.bills.map(bill => ({
            docNo: bill.billNo,
            docType: 'Invoice',
            amountToApply: bill.amount.toFixed(2)
          }))
        };
        if (saved.billsReadError || !saved.bills.length) {
          throw new Error('Saved bill data cannot be read safely.');
        }
        if (!updating) {
          await service.beginPosting(saved, reference);
          const current = await service.getEntryForCompany(itemId, props.selectedCompanyId);
          if (current.bcPostingStatus !== 'Posting' || current.refNo !== reference) {
            throw new Error('Unable to verify the posting claim.');
          }
          claimedItem = current;
        }
        if (!claimedItem) {
          throw new Error('No verified posting claim exists.');
        }
        requestStarted = true;
        const result = await postService.postChequeEntry(payload);
        // BC returns an OData Edm.String containing a JSON-encoded result.
        let bcResult: unknown;
        if (result && typeof result === 'object') {
          const value = (result as { value?: unknown }).value;
          if (typeof value === 'string') {
            try {
              bcResult = JSON.parse(value);
            } catch {
              // Malformed responses must never be treated as confirmed success.
              bcResult = undefined;
            }
          }
        }
        bcConfirmed = Boolean(bcResult && typeof bcResult === 'object' &&
          (bcResult as { status?: unknown }).status === 'success');
        if (!bcConfirmed) {
          throw new Error('BC returned an unverified response. Check Business Central before retrying.');
        }
        await service.finishPosting(claimedItem, 'Posted');
        setPostingNotice((updating ? 'Cheque updated' : 'Cheque saved') +
          ' and posted to BC. Reference: ' + reference);
      } catch (error) {
        const message = getUserFriendlyError(error);
        if (claimedItem && !bcConfirmed) {
          try {
            await service.finishPosting(claimedItem,
              requestStarted ? 'Verification Required' : 'Failed', message);
          } catch {
            // Keep the existing Posting claim if the status update fails.
          }
        }
        setPostingNotice('Cheque saved in SharePoint (ID ' + itemId + '). ' +
          (bcConfirmed ? 'BC reported success but the SharePoint posting status could not be updated. ' :
            'BC posting is not confirmed. ') + message + ' Do not create another cheque to retry.');
      }
    }, [service, postService, isIptCompany, props.customerService, props.selectedCompanyId, props.canCreate, props.canManage,
      branches, currentUnitScope, loadingBranches, branchError, mode,
      selectedEntry, getFreshAllowedCodes]
  );

  const handleSaved = React.useCallback((): void => {
    setMode('list');
    setSelectedEntry(undefined);
    setRefreshVersion(previous => previous + 1);
  }, []);

  const openEntry = React.useCallback(async (
    item: IChequeEntryListItem,
    nextMode: 'view' | 'edit'
  ): Promise<void> => {
    if (nextMode === 'edit' && (!isIptCompany || !props.canManage)) {
      setOpenError('You do not have permission to edit cheques.');
      return;
    }
    const requestId = ++openRequestId.current;
    setOpeningEntry(true);
    setOpenError('');
    try {
      const freshAllowed = await getFreshAllowedCodes();
      if (!freshAllowed.has(normalizeBranch(item.branchId))) {
        throw new Error('You do not have Unit Access to this cheque branch.');
      }
      const current = await service.getEntryForCompany(item.id, props.selectedCompanyId);
      if (!freshAllowed.has(normalizeBranch(current.branchId))) {
        throw new Error('You do not have Unit Access to this cheque branch.');
      }
      if (openRequestId.current !== requestId) return;
      if (nextMode === 'edit' && (current.billsReadError || !current.etag || current.etag === '*')) {
        throw new Error('This cheque cannot be edited because bill data or version information is missing.');
      }
      setSelectedEntry(current);
      setMode(nextMode);
    } catch (error) {
      if (openRequestId.current === requestId) {
        setOpenError('Unable to open cheque: ' + getUserFriendlyError(error));
      }
    } finally {
      if (openRequestId.current === requestId) setOpeningEntry(false);
    }
  }, [service, isIptCompany, props.selectedCompanyId, props.canManage, getFreshAllowedCodes]);

  if (loadingBranches) {
    return <AppLoader label="Checking Cheque Entry unit access" />;
  }
  if (branchError || !currentUnitScope) {
    return <ErrorState title="Cheque Entry unit access"
      message={branchError || 'Unit Access is required to open Cheque Entry.'} />;
  }

  if (mode === 'view' && selectedEntry) {
    const editable = isIptCompany && props.canManage && Boolean(currentUnitScope) &&
      !loadingBranches && !branchError &&
      !selectedEntry.billsReadError && Boolean(selectedEntry.etag) &&
      branches.some(branch => branch.id === selectedEntry.branchId);
    return (
      <ChequeEntryDetails
        entry={selectedEntry}
        branches={branches}
        onBack={() => setMode('list')}
        onEdit={editable ? () => setMode('edit') : undefined}
      />
    );
  }

  if (mode === 'create' || mode === 'edit') {
    if (!isIptCompany || (mode === 'create' && !props.canCreate) || (mode === 'edit' && !props.canManage)) {
      return (
        <ErrorState title="Cheque Entry access denied"
          message="You do not have permission to perform this action." />
      );
    }
    if (loadingBranches) {
      return <AppLoader label="Loading branches from Unit Master" />;
    }
    if (branchError) {
      return <ErrorState title="Unable to load branches" message={branchError} />;
    }
    if (branches.length === 0) {
      return (
        <ErrorState title="No active branches"
          message="No active units with a Unit Code were found in Unit Master." />
      );
    }
    return (
      <ChequeEntryForm
        key={`${props.selectedCompanyId}:${mode === 'edit' && selectedEntry ? selectedEntry.id : 'new'}`}
        branches={branches}
        editing={mode === 'edit'}
        lookupBillAmount={lookupBillAmount}
        searchCustomers={searchCustomers}
        initialEntry={mode === 'edit' ? selectedEntry : undefined}
        onSave={handleSave}
        onSaved={handleSaved}
        onBack={() => setMode('list')}
      />
    );
  }

  return (
    <ChequeEntryList
      entries={entries}
      branches={branches}
      loading={loadingEntries || openingEntry}
      error={entryError}
      hasMore={hasMore}
      canAdd={isIptCompany && props.canCreate && Boolean(currentUnitScope) &&
        !loadingBranches && !branchError && branches.length > 0}
      canEdit={isIptCompany && props.canManage}
      branchWarning={postingNotice || openError || branchError || (!loadingBranches && branches.length === 0
        ? 'Unit Master has no active branches. You can still review saved cheques.'
        : undefined)}
      onAdd={() => {
        if (!isIptCompany || !props.canCreate) return;
        setSelectedEntry(undefined);
        setMode('create');
      }}
      onView={item => { void openEntry(item, 'view'); }}
      onEdit={item => { void openEntry(item, 'edit'); }}
      onRefresh={() => {
        setUnitRefreshVersion(previous => previous + 1);
        setRefreshVersion(previous => previous + 1);
      }}
    />
  );
};
