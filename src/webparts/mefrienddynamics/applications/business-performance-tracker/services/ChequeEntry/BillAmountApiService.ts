import type { ApiClient } from '../../../../shared/api/apiClient';
import { apiRoutes } from '../../config/apiConfig';

export interface IBillAmountResponse {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  customerNo: string;
  customerName: string;
  invoiceAmountIncludingGST: number;
  branchCode: string;
  salespersonCode: string;
  collectionAmountLCY: number;
  outstandingAmountLCY: number;
}

export interface IBillAmountResult {
  billNo: string;
  billAmount: number;
  balance: number;
}

export class BillAmountApiService {
  public constructor(
    private readonly apiClient: ApiClient
  ) {}

  public async getBillAmount(
    companyId: string,
    invoiceNo: string
  ): Promise<IBillAmountResult> {

    const normalizedCompanyId = companyId.trim();
    const normalizedInvoiceNo = invoiceNo.trim();

    if (!normalizedCompanyId) {
      throw new Error('Company ID is required.');
    }

    if (!normalizedInvoiceNo) {
      throw new Error('Invoice number is required.');
    }

    const response = await this.apiClient.get<
      IBillAmountResponse[]
    >(apiRoutes.billAmount, {
      companyId: normalizedCompanyId,
      invoiceNo: normalizedInvoiceNo
    });

    if (!Array.isArray(response.data)) {
      throw new Error('Invalid Bill Amount API response.');
    }

    const invoice = response.data.find(item =>
      item &&
      typeof item.invoiceNo === 'string' &&
      item.invoiceNo.trim().toUpperCase() ===
        normalizedInvoiceNo.toUpperCase()
    );

    if (!invoice) {
      throw new Error('Invoice not found.');
    }

    if (
      typeof invoice.invoiceAmountIncludingGST !== 'number' ||
      !Number.isFinite(invoice.invoiceAmountIncludingGST) ||
      typeof invoice.collectionAmountLCY !== 'number' ||
      !Number.isFinite(invoice.collectionAmountLCY)
    ) {
      throw new Error('Invalid invoice amounts received.');
    }

    const billAmount = invoice.invoiceAmountIncludingGST;

    const balance = Math.round(
      (billAmount - invoice.collectionAmountLCY) * 100
    ) / 100;

    return {
      billNo: invoice.invoiceNo,
      billAmount,
      balance
    };
  }
}
