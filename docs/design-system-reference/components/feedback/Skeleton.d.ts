export interface SkeletonProps {
  width?: number | string;
  height?: number;
  radius?: number | string;
  circle?: boolean;
  lines?: number;
  gap?: number;
}
export function Skeleton(props: SkeletonProps): JSX.Element;
