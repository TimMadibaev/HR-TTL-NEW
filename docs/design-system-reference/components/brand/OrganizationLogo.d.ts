export interface OrganizationLogoProps {
  /** Название из профиля организации */
  name: string;
  /** Короткое имя для fallback-знака, напр. «ТТЛ» */
  shortName?: string;
  subtitle?: string;
  /** Загруженный файл логотипа. Без фильтров, затемнения, теней, искажения пропорций. */
  logoSrc?: string;
  /** На тёмной панели входа (#06275b) */
  onDark?: boolean;
  size?: number;
}
export function OrganizationLogo(props: OrganizationLogoProps): JSX.Element;
