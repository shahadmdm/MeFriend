import type { ApiClient } from '../../../../shared/api/apiClient';
import { apiRoutes } from '../../config/apiConfig';

export interface IVoucherDimension {
  dimensionCode: string;
  dimensionValueCode: string;
}

export interface IAppliesToInvoice {
  docNo: string;
  docType: string;
  amountToApply: string;
}

export interface IChequeEntryPostRequest {
  journalTemplateName: string;
  journalBatchName: string;
  postingDate: string;
  documentType: string;
  refNo: string;
  description: string;
  accountType: string;
  accountNo: string;
  amount: string;
  balAccountType: string;
  balAccountNo: string;
  chequeNo: string;
  chequeDate: string;
  bankName: string;
  voucherDimensions: IVoucherDimension[];
  appliesToInvoices: IAppliesToInvoice[];
}

export class ChequeEntryPostApiService {
  public constructor(
    private readonly apiClient: ApiClient
  ) {}

  public async postChequeEntry(
    payload: IChequeEntryPostRequest
  ): Promise<unknown> {
    const response = await this.apiClient.post<
      IChequeEntryPostRequest,
      unknown
    >(
      apiRoutes.chequeEntryPost,
      payload
    );

    return response.data;
  }
}
