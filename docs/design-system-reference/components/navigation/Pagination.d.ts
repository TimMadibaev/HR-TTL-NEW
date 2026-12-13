export interface PaginationProps {
  page: number;
  pageCount: number;
  onChange?: (page: number) => void;
  total?: number;
  pageSize?: number;
}
export function Pagination(props: PaginationProps): JSX.Element;
