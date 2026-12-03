import type { IModuleConfig } from '../../../../shared/models/IModuleConfig';

/**
 * Periodical Statements module for customer-wise
 * and salesperson-wise statement reports.
 */
export const periodicalStatementsModuleConfig: IModuleConfig<{ id: string }> = {
  key: 'periodicalStatements',
  title: 'Periodical Statements',
  route: 'periodicalStatements',
  icon: 'PaymentCard',
  description: 'View customer-wise and salesperson-wise periodical statements.',
  createEnabled: false,
  detailEnabled: false,
  order: 90,
  visible: true,
  tableColumns: [],
  filters: []
};