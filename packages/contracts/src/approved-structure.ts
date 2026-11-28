import { organizationTreeSchema, type OrganizationNode, type OrganizationTree } from './index';
import { initialPositionCatalog } from './initial-position-catalog';

const position = (id: string, name: string, children: OrganizationNode[] = []): OrganizationNode =>
  ({ id, name, kind: 'position', status: 'active', effectiveStatus: 'active', children });
const unit = (id: string, name: string, children: OrganizationNode[] = []): OrganizationNode =>
  ({ id, name, kind: 'unit', status: 'active', effectiveStatus: 'active', children });

function attachInitialPositions(nodes: OrganizationNode[]): OrganizationNode[] {
  return nodes.map((node) => ({ ...node, children: [
    ...attachInitialPositions(node.children),
    ...initialPositionCatalog.filter((entry) => entry.targetParentId === node.id)
      .map((entry) => position(entry.targetPositionId, entry.targetPositionName)),
  ] }));
}

// Approved PDF snapshot, 19.05.2026. These are structure labels, not employee records.
export const approvedStructure: OrganizationTree = organizationTreeSchema.parse({
  snapshotVersion: '2026-05-19', source: 'approved-company-structure', roots: attachInitialPositions([
    position('ceo', 'Генеральный директор', [
      position('first-deputy', 'Первый заместитель генерального директора', [
        unit('regions', 'Регионы', [
          unit('sughd', 'Представительство по Согдийской области'),
          unit('khatlon', 'Представительство по Хатлонской области'),
          unit('tursunzade', 'Отделение по городу Турсунзаде'),
        ]),
        position('quality-engineer', 'Инженер по техническому контролю качества'),
        position('technical-docs-engineer', 'Инженер по технической документации'),
        position('government-relations', 'Специалист по взаимодействию с госорганами'),
      ]),
      position('technical-director', 'Технический директор', [
        unit('billing', 'Отдел биллинга'), unit('it', 'Отдел ИТ'),
        unit('otu-internet', 'Отдел ОТУ и интернет-сервиса'), unit('energy', 'Отдел энергетики'),
        unit('new-technologies', 'Отдел новых технологий (NGN/SIP, IPTV)'),
        unit('development-design', 'Отдел развития и проектирования'),
      ]),
      unit('navo', 'Медиа-группа «NAVO»', [
        unit('navo-agency', 'Информационное агентство «Наво»'), unit('navo-radio', 'Радио «Наво»'),
        unit('navo-tv', 'Телевидение «Наво»'), unit('navo-studio', 'Студия «Наво»'),
      ]),
      position('ceo-assistant', 'Помощник генерального директора'), unit('legal', 'Юридическая служба'),
      unit('hr', 'Отдел кадров'), unit('accounting', 'Бухгалтерия'), unit('security', 'Служба безопасности'),
      unit('safety', 'ОТ, ТБ и ГО'),
      unit('marketing', 'Департамент маркетинга', [
        unit('marketing-research', 'Отдел исследований и аналитики'),
        unit('marketing-ads', 'Отдел рекламы и продвижения'),
        unit('marketing-products', 'Сектор разработки и продвижения новых продуктов'),
      ]),
      position('deputy', 'Заместитель генерального директора', [
        unit('client-service', 'Департамент клиентского обслуживания'), unit('sales', 'Департамент продаж'),
        unit('connections-service', 'Отдел подключений и технического обслуживания'),
        unit('admin-household', 'Административно-хозяйственный отдел'), unit('general', 'Общий отдел'),
      ]),
    ]),
  ]),
});
