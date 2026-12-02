import * as React from 'react';

import type { ILookupOption } from '../../../../../shared/models/ILookupOption';
import { Dropdown } from '../../../../../shared/components/dropdowns/Dropdown';
import { InputField } from '../../../../../shared/components/inputs/InputField';
import { Button } from '../../../../../shared/components/buttons/Button';
import { FormSection } from '../../../../../shared/components/forms/FormSection';
import { FormFooter } from '../../../../../shared/components/forms/FormFooter';
import { PageContainer } from '../../../../../shared/components/pageContainer/PageContainer';
import { useToast } from '../../../../../shared/components/toast/useToast';
import { getUserFriendlyError } from '../../../../../shared/api/apiErrorHandler';
import formStyles from '../../../../../shared/components/forms/Forms.module.scss';

import styles from './ChequeEntryForm.module.scss';

// Existing callers remain compatible while new fields are integrated.
export interface IBranchOption {
  id: string; // Unit Code from global Unit Master
  name: string;
}

export interface IChequeBill {
  billNo: string;
  billAmount: number;
  balance: number;
  amount: number;
}

export interface IChequeEntryPayload {
  branchId: string;
  customerNo?: string;
  bankAccountNo?: string;
  description?: string;
  entryDate: string; // YYYY-MM-DD
  chequeNo: string;
  chequeDate: string; // YYYY-MM-DD
  bank: string;
  amount: number;
  bills: IChequeBill[];
}

export interface IChequeEntryInitialValues {
  branchId: string;
  customerNo?: string;
  bankAccountNo?: string;
  description?: string;
  entryDate: string;
  chequeNo: string;
  chequeDate: string;
  bank: string;
  amount: number;
  bills: readonly IChequeBill[];
}

export interface IChequeEntryFormProps {
  branches: IBranchOption[];
  searchCustomers: (query: string) => Promise<readonly ILookupOption[]>;
  /** Bound to the selected company by ChequeEntryPage. */
  lookupBillAmount?: (invoiceNo: string) => Promise<{
    billNo: string;
    billAmount: number;
    balance: number;
  }>;
  /** Existing SharePoint item for editing; omitted when creating. */
  initialEntry?: IChequeEntryInitialValues;
  editing?: boolean;
  onSave: (entry: IChequeEntryPayload) => Promise<void> | void;
  /** Called after SharePoint confirms the save and the success toast is shown. */
  onSaved?: () => void;
  /** Return to the saved Cheque Entries table. */
  onBack?: () => void;
}

interface IBillRow {
  id: number;
  billNo: string;
  billAmount: string;
  balance: string;
  amount: string;
  lookupError?: string;
  loading?: boolean;
}

type BillField = 'billNo' | 'amount';

const bankAccountOptions: readonly ILookupOption[] = [
  { key: '1020', text: '1020-Federal Bank Calicut', value: '1020' },
  { key: '1021', text: '1021-Federal Bank Kannur', value: '1021' },
  { key: '1022', text: '1022-Federal Bank Perithalmanna', value: '1022' },
  { key: '1023', text: '1023-Federal Bank  THRISSUR', value: '1023' },
  { key: '1024', text: '1024-Federal Bank KOTTAYAM', value: '1024' },
  { key: '1025', text: '1025-Fedearal Bank TRIVANDRAM', value: '1025' },
  { key: '1026', text: '1026-Federal Bank KOCHI', value: '1026' },
  { key: '1027', text: '1027-Federal Bank BANGALORE', value: '1027' },
  { key: '1028', text: '1028-SBI Vellimadumkunnu', value: '1028' },
  { key: '1029', text: '1029-Federal Bank Nadakkvu IPT', value: '1029' },
  { key: '1030', text: '1030-Federal Bank Nadakkvu MDM', value: '1030' },
];

const createBillRow = (id: number): IBillRow => ({
  id,
  billNo: '',
  billAmount: '',
  balance: '',
  amount: ''
});

const localToday = (): string => {
  const today = new Date();
  const year = today.getFullYear();
  const month = ('0' + (today.getMonth() + 1)).slice(-2);
  const day = ('0' + today.getDate()).slice(-2);
  return `${year}-${month}-${day}`;
};

const numericValue = (value: string): number =>
  value.trim() === '' ? NaN : Number(value);

const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const formatMoney = (value: number): string =>
  value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

const isValidMoney = (value: string, allowZero: boolean = false): boolean => {
  const number = numericValue(value);
  return Number.isFinite(number) &&
    (allowZero ? number >= 0 : number > 0) &&
    /^\d+(?:\.\d{1,2})?$/.test(value.trim());
};

export const ChequeEntryForm: React.FC<IChequeEntryFormProps> = ({
  branches,
  searchCustomers,
  lookupBillAmount,
  onSave,
  onSaved,
  onBack,
  initialEntry,
  editing = false
}) => {
  const toast = useToast();
  // ChequeEntryPage remounts this form for a different SharePoint item.
  // Preserve all saved bill rows and their amounts when entering Edit mode.
  const [branchId, setBranchId] = React.useState<string>(initialEntry?.branchId || '');
  const [entryDate, setEntryDate] = React.useState<string>(
    initialEntry ? initialEntry.entryDate.substring(0, 10) : localToday()
  );
  const [chequeNo, setChequeNo] = React.useState<string>(initialEntry?.chequeNo || '');
  const [chequeDate, setChequeDate] = React.useState<string>(
    initialEntry ? initialEntry.chequeDate.substring(0, 10) : ''
  );
  const [customerNo, setCustomerNo] = React.useState<string>((initialEntry?.customerNo || '').trim());
  const [selectedCustomer, setSelectedCustomer] = React.useState<ILookupOption | undefined>(() => {
    const code = (initialEntry?.customerNo || '').trim();
    return code ? { key: code, value: code, text: code } : undefined;
  });
  const [customerResults, setCustomerResults] = React.useState<readonly ILookupOption[]>([]);
  const [customerSearching, setCustomerSearching] = React.useState(false);
  const [customerSearchError, setCustomerSearchError] = React.useState('');
  const customerRequestId = React.useRef(0);
  const [customerDropdownVersion, setCustomerDropdownVersion] = React.useState(0);
  React.useEffect(() => () => { customerRequestId.current += 1; }, []);
  const customerOptions = React.useMemo<readonly ILookupOption[]>(() => {
    if (!selectedCustomer || customerResults.some(option => option.value === selectedCustomer.value)) {
      return customerResults;
    }
    return [selectedCustomer, ...customerResults];
  }, [selectedCustomer, customerResults]);
  const handleCustomerSearch = React.useCallback((query: string): void => {
    const requestId = ++customerRequestId.current;
    setCustomerResults([]);
    setCustomerSearchError('');
    setCustomerSearching(false);
    if (query.trim().length < 3) return;
    setCustomerSearching(true);
    void searchCustomers(query.trim()).then(options => {
      if (customerRequestId.current !== requestId) return;
      setCustomerResults(options);
      setSelectedCustomer(previous => previous
        ? options.find(option => option.value === previous.value) || previous
        : previous);
    }).catch(error => {
      if (customerRequestId.current === requestId) {
        setCustomerSearchError(getUserFriendlyError(error) || 'Unable to search customers.');
      }
    }).then(() => {
      if (customerRequestId.current === requestId) setCustomerSearching(false);
    });
  }, [searchCustomers]);
  const [bankAccountNo, setBankAccountNo] = React.useState<string>(initialEntry?.bankAccountNo || '');
  const [description, setDescription] = React.useState<string>(initialEntry?.description ?? 'Bank Receipt Entry');
  const [bank, setBank] = React.useState<string>(initialEntry?.bank || '');
  const [amount, setAmount] = React.useState<string>(
    initialEntry ? String(initialEntry.amount) : ''
  );
  const [bills, setBills] = React.useState<IBillRow[]>(() =>
    initialEntry && initialEntry.bills.length > 0
      ? initialEntry.bills.map((bill, index) => ({
          id: index + 1,
          billNo: bill.billNo,
          billAmount: String(bill.billAmount),
          balance: String(bill.balance),
          amount: String(bill.amount)
        }))
      : [createBillRow(1)]
  );
  const nextBillId = React.useRef<number>(
    initialEntry && initialEntry.bills.length > 0
      ? initialEntry.bills.length + 1 : 2
  );
  const pendingLookups = React.useRef(new Map<number, number>());
  const lookupSequence = React.useRef(0);
  React.useEffect(() => () => { pendingLookups.current.clear(); }, []);
  const savingRef = React.useRef<boolean>(false);
  const [saving, setSaving] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string>('');
  const [success, setSuccess] = React.useState<string>('');

  const branchOptions = React.useMemo<readonly ILookupOption[]>(
    () => branches.map(branch => ({
      key: branch.id,
      text: branch.name,
      value: branch.id
    })),
    [branches]
  );

  const totalAllocated = React.useMemo(() =>
    roundMoney(bills.reduce((total, bill) => {
      const value = numericValue(bill.amount);
      return total + (Number.isFinite(value) ? value : 0);
    }, 0)),
    [bills]
  );

  const chequeAmount = isValidMoney(amount) ? numericValue(amount) : 0;
  const unallocated = roundMoney(chequeAmount - totalAllocated);

  const clearFeedback = (): void => {
    setError('');
    setSuccess('');
  };

  const updateBill = (id: number, field: BillField, value: string): void => {
    if (savingRef.current) return;
    if (field === 'billNo') pendingLookups.current.delete(id);
    setBills(previous => previous.map(bill => {
      if (bill.id !== id) return bill;
      return field === 'billNo'
        ? { ...bill, billNo: value, billAmount: '', balance: '', amount: '',
            loading: false, lookupError: undefined }
        : { ...bill, amount: value };
    }));
    clearFeedback();
  };

  const loadBillAmount = async (bill: IBillRow): Promise<void> => {
    const invoiceNo = bill.billNo.trim();
    if (savingRef.current || !invoiceNo || pendingLookups.current.has(bill.id)) return;
    // Preserve saved snapshots in Edit mode until the invoice number is changed.
    if (bill.billAmount !== '' && bill.balance !== '' && !bill.lookupError) return;
    if (!lookupBillAmount) {
      setBills(previous => previous.map(row => row.id === bill.id
        ? { ...row, lookupError: 'Bill Amount API is not connected.' } : row));
      return;
    }
    const token = ++lookupSequence.current;
    pendingLookups.current.set(bill.id, token);
    setBills(previous => previous.map(row => row.id === bill.id
      ? { ...row, loading: true, lookupError: undefined } : row));
    try {
      const result = await lookupBillAmount(invoiceNo);
      if (result.billNo.trim().toUpperCase() !== invoiceNo.toUpperCase() ||
          !Number.isFinite(result.billAmount) || !Number.isFinite(result.balance)) {
        throw new Error('Invalid invoice details received.');
      }
      if (pendingLookups.current.get(bill.id) !== token) return;
      setBills(previous => previous.map(row => row.id === bill.id
        ? { ...row, billAmount: roundMoney(result.billAmount).toFixed(2),
            balance: roundMoney(result.balance).toFixed(2), loading: false,
            lookupError: undefined } : row));
    } catch (lookupError) {
      if (pendingLookups.current.get(bill.id) !== token) return;
      setBills(previous => previous.map(row => row.id === bill.id
        ? { ...row, billAmount: '', balance: '', amount: '', loading: false,
            lookupError: getUserFriendlyError(lookupError) || 'Unable to retrieve bill amount.' } : row));
    } finally {
      if (pendingLookups.current.get(bill.id) === token) {
        pendingLookups.current.delete(bill.id);
      }
    }
  };

  const addBill = (): void => {
    const id = nextBillId.current;
    nextBillId.current += 1;
    setBills(previous => [...previous, createBillRow(id)]);
    clearFeedback();
  };

  const deleteBill = (id: number): void => {
    pendingLookups.current.delete(id);
    setBills(previous => previous.length > 1
      ? previous.filter(bill => bill.id !== id)
      : [createBillRow(id)]);
    clearFeedback();
  };

  const resetForm = (): void => {
    pendingLookups.current.clear();
    setBranchId('');
    setEntryDate(localToday());
    setChequeNo('');
    setChequeDate('');
    setCustomerNo('');
    customerRequestId.current += 1;
    setSelectedCustomer(undefined);
    setCustomerResults([]);
    setCustomerSearching(false);
    setCustomerSearchError('');
    setCustomerDropdownVersion(previous => previous + 1);
    setBankAccountNo('');
    setDescription('Bank Receipt Entry');
    setBank('');
    setAmount('');
    setBills([createBillRow(1)]);
    nextBillId.current = 2;
  };

  const fail = (message: string): void => {
    setError(message);
    toast.error(message, { title: 'Cheque Entry' });
  };

  const finishSaving = (): void => {
    savingRef.current = false;
    setSaving(false);
  };

  const submit = async (): Promise<void> => {
    if (savingRef.current) return;
    setError('');
    setSuccess('');

    if (!branchId || !branches.some(branch => branch.id === branchId)) {
      fail('Select a branch from Unit Master.');
      return;
    }
    if (!entryDate || !chequeNo.trim() || !chequeDate || !bank.trim()) {
      fail('Complete Entry Date, Cheque No, Cheque Date and Bank.');
      return;
    }
    if (!customerNo.trim() || selectedCustomer?.value !== customerNo) {
      fail('Select a valid customer from the customer list.');
      return;
    }
    if (!bankAccountOptions.some(option => option.value === bankAccountNo)) {
      fail('Select a valid Bank Account.');
      return;
    }
    if (!isValidMoney(amount)) {
      fail('Enter a valid cheque amount greater than zero (maximum 2 decimal places).');
      return;
    }

    if (pendingLookups.current.size > 0 || bills.some(bill => bill.loading)) {
      fail('Wait for bill amount lookup to finish.');
      return;
    }

    for (let index = 0; index < bills.length; index++) {
      const bill = bills[index];
      if (bill.lookupError) {
        fail(`Bill ${index + 1}: ${bill.lookupError}`);
        return;
      }
      if (bill.billNo.trim() && bill.balance !== '' && numericValue(bill.balance) <= 0) {
        fail(`Bill ${index + 1}: No positive balance is available for allocation.`);
        return;
      }
      if (!bill.billNo.trim() || !isValidMoney(bill.billAmount) ||
          !isValidMoney(bill.balance, true) || !isValidMoney(bill.amount)) {
        fail(`Complete all fields in Bill ${index + 1} with valid amounts.`);
        return;
      }
      if (roundMoney(numericValue(bill.balance)) >
          roundMoney(numericValue(bill.billAmount))) {
        fail(`Bill ${index + 1}: Balance cannot exceed Bill Amount.`);
        return;
      }
      if (roundMoney(numericValue(bill.amount)) >
          roundMoney(numericValue(bill.balance))) {
        fail(`Bill ${index + 1}: Assigned Amount cannot exceed the bill's Balance.`);
        return;
      }
    }
    if (unallocated !== 0) {
      fail('The full cheque amount must be allocated to bills. Unallocated amount must be zero.');
      return;
    }

    const payload: IChequeEntryPayload = {
      branchId,
      customerNo: customerNo.trim(),
      bankAccountNo: bankAccountNo.trim(),
      description: description.trim(),
      entryDate,
      chequeNo: chequeNo.trim(),
      chequeDate,
      bank: bank.trim(),
      amount: roundMoney(chequeAmount),
      bills: bills.map(bill => ({
        billNo: bill.billNo.trim(),
        billAmount: roundMoney(numericValue(bill.billAmount)),
        balance: roundMoney(numericValue(bill.balance)),
        amount: roundMoney(numericValue(bill.amount))
      }))
    };

    savingRef.current = true;
    setSaving(true);
    try {
      await onSave(payload);
      if (!editing) resetForm();
      const message = editing
        ? 'Cheque entry updated successfully.'
        : 'Cheque entry saved successfully.';
      setSuccess(message);
      toast.success(message, { title: 'Cheque Entry' });
      if (onSaved) {
        onSaved();
      }
    } catch (saveError) {
      fail(getUserFriendlyError(saveError));
    } finally {
      finishSaving();
    }
  };

  return (
    <PageContainer
      title={editing ? 'Edit Cheque Entry' : 'Cheque Entry'}
      description={editing
        ? 'Update cheque details and bill assignments in SharePoint.'
        : 'Enter cheque details and assign the amount to bills.'}
    >
      {onBack ? (
        <div className={styles.pageActions}>
          <Button
            label="Back to Cheque Entries"
            onClick={onBack}
            disabled={saving}
          />
        </div>
      ) : null}
      <form
        className={formStyles.entityForm}
        noValidate
        onSubmit={event => {
          event.preventDefault();
          submit().catch(() => undefined);
        }}
      >
        <div className={formStyles.formBody}>
          <FormSection title="Cheque Details">
            <Dropdown
              label="Branch"
              value={branchId}
              options={branchOptions}
              required
              searchable
              placeholder="Select branch"
              onChange={value => {
                setBranchId(typeof value === 'string' ? value : '');
                clearFeedback();
              }}
            />
            <div className={styles.dateControl}>
              <label className={styles.dateLabel} htmlFor="cheque-entry-date">
                Entry Date <span aria-hidden="true">*</span>
              </label>
              <input
                id="cheque-entry-date"
                className={styles.dateInput}
                type="date"
                required
                value={entryDate}
                onChange={event => {
                  setEntryDate(event.currentTarget.value);
                  clearFeedback();
                }}
              />
            </div>
            <div>
              <Dropdown
                key={customerDropdownVersion}
                label="Customer"
                required
                searchable
                remoteSearch
                disabled={saving}
                value={customerNo}
                options={customerOptions}
                placeholder="Search customer"
                onSearch={handleCustomerSearch}
                errorMessage={customerSearchError || undefined}
                onChange={value => {
                  const option = customerOptions.find(item => item.value === value);
                  setSelectedCustomer(option);
                  setCustomerNo(option ? String(option.value) : '');
                  clearFeedback();
                }}
              />
              <small role="status">{customerSearching ? 'Searching customers...' : 'Enter at least 3 characters to search.'}</small>
            </div>
            <Dropdown
              label="Bank Account"
              required
              searchable
              disabled={saving}
              value={bankAccountNo}
              options={bankAccountOptions}
              placeholder="Select bank account"
              onChange={value => {
                setBankAccountNo(typeof value === 'string' ? value : '');
                clearFeedback();
              }}
            />
            <InputField
              label="Cheque No"
              required
              value={chequeNo}
              placeholder="Enter cheque number"
              onChange={value => {
                setChequeNo(value);
                clearFeedback();
              }}
            />
            <div className={styles.dateControl}>
              <label className={styles.dateLabel} htmlFor="cheque-date">
                Cheque Date <span aria-hidden="true">*</span>
              </label>
              <input
                id="cheque-date"
                className={styles.dateInput}
                type="date"
                required
                value={chequeDate}
                onChange={event => {
                  setChequeDate(event.currentTarget.value);
                  clearFeedback();
                }}
              />
            </div>
            <InputField
              label="Bank"
              required
              value={bank}
              placeholder="Enter bank name"
              onChange={value => {
                setBank(value);
                clearFeedback();
              }}
            />
            <InputField
              label="Amount (INR)"
              type="number"
              min={0}
              required
              value={amount}
              placeholder="Enter cheque amount"
              onChange={value => {
                setAmount(value);
                clearFeedback();
              }}
            />
            <InputField
              label="Description"
              value={description}
              placeholder="Enter description"
              onChange={value => {
                setDescription(value);
                clearFeedback();
              }}
            />
          </FormSection>

          <FormSection title="Bill Assign">
            {/* FormSection lays out direct children in a grid.
                Keep the complete bill editor in one full-width grid item. */}
            <div className={styles.billArea}>
              <div className={styles.billSummary}>
                <span>Cheque: <strong>₹{formatMoney(chequeAmount)}</strong></span>
                <span>Allocated: <strong>₹{formatMoney(totalAllocated)}</strong></span>
                <span>Remaining: <strong className={unallocated !== 0 ? styles.negative : ''}>₹{formatMoney(unallocated)}</strong></span>
              </div>

              <div className={styles.tableScroll}>
                <table className={styles.billTable}>
                  <thead>
                    <tr>
                      <th scope="col">Bill No</th>
                      <th scope="col">Bill Amount (₹)</th>
                      <th scope="col">Balance (₹)</th>
                      <th scope="col">Assign Amount (₹)</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bills.map((bill, index) => (
                      <tr key={bill.id}>
                        <td>
                          <input
                            type="text"
                            value={bill.billNo}
                            aria-label={`Bill ${index + 1} number`}
                            disabled={saving}
                            onChange={event => updateBill(bill.id, 'billNo', event.target.value)}
                            onBlur={() => { void loadBillAmount(bill); }}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                event.currentTarget.blur();
                              }
                            }}
                          />
                          {bill.loading ? <small role="status">Loading...</small> : null}
                          {bill.lookupError ? <small role="alert">{bill.lookupError}</small> : null}
                        </td>
                        <td>
                          <input
                            type="number" min="0.01" step="0.01"
                            value={bill.billAmount}
                            aria-label={`Bill ${index + 1} amount`}
                            readOnly
                          />
                        </td>
                        <td>
                          <input
                            type="number" min="0" step="0.01"
                            value={bill.balance}
                            aria-label={`Bill ${index + 1} balance`}
                            readOnly
                          />
                        </td>
                        <td>
                          <input
                            type="number" min="0.01" step="0.01"
                            value={bill.amount}
                            aria-label={`Bill ${index + 1} assigned amount`}
                            disabled={saving || !!bill.loading || !!bill.lookupError ||
                              !bill.balance || numericValue(bill.balance) <= 0}
                            onChange={event => updateBill(bill.id, 'amount', event.target.value)}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.deleteButton}
                            disabled={saving}
                            onClick={() => deleteBill(bill.id)}
                            aria-label={`Delete Bill ${index + 1}`}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={styles.billActions}>
                <Button
                  label="+ Next Bill"
                  onClick={addBill}
                  disabled={saving}
                />
              </div>
            </div>
          </FormSection>

          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {success ? <p className={styles.success} role="status">{success}</p> : null}
        </div>

        <FormFooter
          submitLabel={editing ? 'Update Cheque' : 'Save Cheque'}
          cancelLabel={editing ? 'Cancel' : 'Clear'}
          loading={saving}
          disabled={saving}
          onCancel={() => {
            if (!savingRef.current) {
              if (editing && onBack) {
                onBack();
              } else {
                resetForm();
                clearFeedback();
              }
            }
          }}
          onSubmit={() => { submit().catch(() => undefined); }}
        />
      </form>
    </PageContainer>
  );
};

export default ChequeEntryForm;
