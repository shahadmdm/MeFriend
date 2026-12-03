import { ApiClient } from '../../../../shared/api/apiClient';

export interface IPeriodicalStatement {
  id: string;
  invoiceNo: string;
  postingDate: string;
  customerNo: string;
  customerName: string;
  salespersonCode: string;
  salespersonName: string;
  clientName: string;
  releaseOrderNo: string;
  releaseOrderDate: string;
  billAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  gstAmount: number;
  totalAmount: number;
  currencyCode: string;
}

export interface IPeriodicalStatementRequest {
  companyId: string;
  fromDate: string;
  toDate: string;
  customerNo?: string;
  salespersonCode?: string;
}

export class PeriodicalStatementsApiService {

  public constructor(
    private readonly apiClient: ApiClient
  ) {}

  public async getStatements(
    request: IPeriodicalStatementRequest
  ): Promise<IPeriodicalStatement[]> {

    if (!request.companyId.trim()) {
      throw new Error('Company is required.');
    }

    if (!request.fromDate || !request.toDate) {
      throw new Error('From date and to date are required.');
    }

    if (request.fromDate > request.toDate) {
      throw new Error(
        'From date cannot be greater than to date.'
      );
    }

    const customerNo = request.customerNo?.trim();
    const salespersonCode = request.salespersonCode?.trim();

    if (!customerNo && !salespersonCode) {
      throw new Error(
        'Customer number or salesperson code is required.'
      );
    }

    const response = await this.apiClient
      .get<IPeriodicalStatement[]>(
        '/api/PeriodicalStatements',
        {
          companyId: request.companyId,
          fromDate: request.fromDate,
          toDate: request.toDate,
          customerNo: customerNo || undefined,
          salespersonCode: salespersonCode || undefined
        }
      );

    if (!response.success) {
      throw new Error(
        'Unable to retrieve periodical statements.'
      );
    }

    return response.data ?? [];
  }
}