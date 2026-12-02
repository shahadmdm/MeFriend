import type { ApiClient } from '../../../../shared/api/apiClient';
import type { IBcPagedResult } from '../../../../shared/models/IServerPagination';

export interface IChequeCustomerLookupItem {
  number: string;
  name: string;
  name2: string;
}

export class ChequeCustomerLookupService {
  public constructor(
    private readonly apiClient: ApiClient
  ) {}

  public async searchCustomers(
    searchText: string
  ): Promise<readonly IChequeCustomerLookupItem[]> {
    const search = searchText.trim();

    if (search.length < 3) {
      return [];
    }

    const response = await this.apiClient.get<
      IBcPagedResult<IChequeCustomerLookupItem>
    >('/api/Customers', {
      PageSize: 30,
      Search: search
    });

    return (response.data?.items || [])
      .map(item => ({
        number: (item.number || '').trim(),
        name: (item.name || '').trim(),
        name2: (item.name2 || '').trim()
      }))
      .filter(item => item.number);
  }
}
