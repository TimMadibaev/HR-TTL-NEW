import * as React from 'react';
export interface Column<Row = any> {
  key: string;
  label: React.ReactNode;
  /** right — числа; center — «Вакантно» */
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  /** Не переносить: код штатной единицы, даты */
  nowrap?: boolean;
  /** Колонка действий строки (узкая, справа) */
  actions?: boolean;
  width?: number | string;
  render?: (row: Row) => React.ReactNode;
}
/**
 * Таблица-реестр.
 * @startingPoint section="Данные" subtitle="Реестр с сортировкой и статусами" viewport="700x360"
 */
export interface DataTableProps<Row = any> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey?: string;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (sort: { key: string; dir: 'asc' | 'desc' }) => void;
  loading?: boolean;
  empty?: React.ReactNode;
  /** Название таблицы для скринридера и региона прокрутки */
  caption?: string;
  selectedKey?: string | number;
  onRowClick?: (row: Row) => void;
  /** Минимальная ширина таблицы; при меньшем контейнере — локальная прокрутка */
  minWidth?: number;
}
export function DataTable(props: DataTableProps): JSX.Element;
