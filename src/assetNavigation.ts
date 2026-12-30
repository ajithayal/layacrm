import type { Workspace } from './main'
import type { MenuGroup, MenuItem } from './menuRegistry'
import {
  Activity,
  Archive,
  ArrowLeftRight,
  BadgeCheck,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  Cable,
  ClipboardCheck,
  ClipboardList,
  Contact,
  FileSignature,
  FileSpreadsheet,
  Headphones,
  KeyRound,
  LayoutDashboard,
  Map,
  Monitor,
  Network,
  Package,
  Plug,
  QrCode,
  Receipt,
  Server,
  Settings,
  Shield,
  ShoppingCart,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react'

export type AssetCapabilities = {
  servers?: boolean
  columns?: string[]
  listingFields?: Record<string, string>
  customColumns?: string[]
  hardware?: boolean
  fixedGroup?: string
  issue: boolean
  approve: boolean
  settings: boolean
  notes: boolean
  work: Record<string, string[]>
}
export type Work = {
  id: string
  at: string
  kind: string
  state: string
  description: string
  rid: number
  version: number
  peer?: number
  x?: number
  y?: number
  unit?: number
  address?: string
  vlan?: number
  due?: string
}
export const assetMain = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['inventory', 'Asset Inventory', Boxes],
  ['mine', 'My Assets', Monitor],
  ['requests', 'Asset Requests', ClipboardList],
  ['approvals', 'Approvals', BadgeCheck],
  ['issue', 'Issue, Transfer & Return', ArrowLeftRight],
  ['service', 'Service Desk', Headphones],
  ['rma', 'Vendor RMA', Truck],
  ['rental', 'Rental & Standby', Archive],
  ['qr', 'QR & Barcode Studio', QrCode],
  ['warranty', 'Warranty & AMC', Shield],
  ['licenses', 'Software Licenses', KeyRound],
  ['audits', 'Audits', ClipboardCheck],
  ['vendors', 'Vendors', Contact],
  ['purchase', 'Purchase & GRN', ShoppingCart],
  ['contracts', 'Contracts', FileSignature],
  ['consumables', 'Consumables', Package],
  ['stock', 'Stock Rooms', Warehouse],
  ['sites', 'Sites & Locations', Building2],
  ['custody', 'Employees & Custodians', Users],
  ['network', 'Network Topology', Network],
  ['floor', 'Floor Plans', Map],
  ['rack', 'Rack Designer', Server],
  ['servers', 'Server Manager & Power Automation', Server],
  ['ipam', 'IPAM', Cable],
  ['reports', 'Reports', Receipt],
  ['alerts', 'Alerts & Notifications', Bell],
  ['knowledge', 'SOP & Knowledge Base', BookOpen],
  ['integrations', 'Integrations', Plug],
  ['exchange', 'Import & Export Center', FileSpreadsheet],
  ['settings', 'Settings', Settings],
] as const
export const assetIcon = (id: string) =>
  id === 'archive'
    ? Archive
    : assetMain.find(([key]) => key === id)?.[2] || Activity
export const personalSections = [
  'Overview',
  'My Assigned Assets',
  'Asset Details',
  'Request New Asset',
  'Support Tickets',
  'Asset Repair Request',
  'Asset Replacement Request',
  'Asset Return Request',
  'Asset Acknowledgement',
  'Asset Issue History',
]
const it = 'IT assets'
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
export function assetMenu(data: Workspace, pages: string[]): MenuGroup[] {
  const caps = data.assetWorkspace
  if (!caps || !pages.includes(it) || data.employeePortalOnly) return []
  // Preserve the installed Laya Tech sidebar, section order and default tabs.
  const keepSidebar = data.company?.slug === 'layatech'
  const has = (a: string) => data.permissions[it]?.includes(a)
  const group = (
    key: string,
    label: string,
    view: string,
    permitted = true,
    target = it,
  ): MenuItem[] =>
    permitted && pages.includes(target)
      ? [{ label, id: 'it/' + key + '/' + slug(label), route: [target, view] }]
      : []
  const original = assetMain
    .map(([id, name]) => {
      const items: MenuItem[] = []
      const add = (label: string, view: string, ok = true, target = it) =>
        items.push(...group(id, label, view, ok, target))
      const shared = (page: string, label = page) => add(label, '', true, page)
      const work = (label: string, k: string) =>
        add(label, 'work:' + k, !!caps.work[k])
      switch (id) {
        case 'servers':
          add('Server Manager', 'serverConfig', !!caps.servers)
          add('Power Automation', 'serverPower', !!caps.servers)
          break
        case 'dashboard':
          add('Overview', 'Summary')
          add('Asset Summary', 'stats')
          add('Infrastructure Health', 'health', !!caps.work.monitoring)
          break
        case 'inventory':
          add('All Assets', 'Devices')
          add('Available', 'available')
          add('Assigned', 'assigned')
          add('Reserved', 'reserved', !!caps.work.reservation && has('Assign'))
          add('Under Repair', 'repairing')
          add('Retired', 'retired')
          add('Stock faults', 'faults')
          add('All records', 'All records')
          add('Component search', 'parts', !!caps.hardware)
          add('Deleted assets', 'assetArchive', !!has('Restore'))
          break
        case 'mine':
          if (data.personalAssets)
            personalSections
              .filter((_, i) => [0, 1, 2, 4, 8, 9].includes(i))
              .forEach((label) =>
                add(
                  label,
                  'personal:' + personalSections.indexOf(label),
                  true,
                  'My Assets',
                ),
              )
          break
        case 'requests':
          if (data.personalAssets)
            for (const i of [3, 6, 5, 7])
              add(personalSections[i], 'personal:' + i, true, 'My Assets')
          add('Approved requests', 'handover:Requests', caps.issue)
          break
        case 'approvals':
          add('Pending', 'Asset approvals', caps.approve)
          for (const status of ['Approved', 'Rejected', 'Approval History'])
            add(status, 'decisions:' + status, caps.approve)
          break
        case 'issue':
          add('Issue', 'handover:Approved', caps.issue)
          add('Handover', 'handover:Issued', caps.issue)
          add('History', 'handover:Acknowledged', caps.issue)
          add('Transfer & Return', 'transfer', !!has('Assign') && !!has('Edit'))
          break
        case 'service':
          if (keepSidebar) add('Dashboard', 'serviceDashboard', caps.issue && caps.notes)
          if (!keepSidebar)
            add('Internal repairs', 'directRepairs', caps.issue && caps.notes)
          shared('Tickets', 'All Tickets')
          shared('Support queue', 'Support queue')
          shared('Service visits')
          add('Service history', 'serviceHistory', !!has('Notes'))
          if (keepSidebar)
            add('Internal repairs', 'directRepairs', caps.issue && caps.notes)
          break
        case 'rma':
          work('Vendor repairs', 'repair')
          break
        case 'rental':
          work('Rental inventory', 'rental')
          add('Overdue', 'rentalOverdue', !!caps.work.rental)
          break
        case 'qr':
          add('QR Dashboard','qr:dashboard')
          add('QR Code Designer','qr:design',caps.settings)
          add('QR Templates','qr:templates',caps.settings)
          add('Generate QR Code','qr:generate')
          add('Bulk QR Generator','qr:bulk')
          add('QR Scanner','qr:scanner')
          add('QR Print Center','qr:print')
          add('QR Assignment','qr:assign',caps.settings)
          add('QR History','qr:history')
          add('QR Settings','qr:settings',caps.settings)
          break
        case 'warranty':
          add('Warranty', 'warranty')
          add('AMC', 'amc')
          add('Expiring Soon', 'expiring')
          work('Maintenance', 'maintenance')
          break
        case 'licenses':
          add('Licenses', 'Licenses')
          add('Allocations', 'allocations')
          break
        case 'audits':
          work('Physical Verification', 'audit')
          add('Audit History', 'auditHistory', !!has('Notes'))
          break
        case 'vendors':
          shared('Vendors', 'Vendor Directory')
          break
        case 'purchase':
          shared('Purchase requests', 'Purchase Requests')
          shared('Purchase orders', 'Purchase Orders')
          shared('Goods receipts', 'Goods Received')
          shared('Invoices', 'Invoice References')
          break
        case 'contracts':
          shared('AMC contracts')
          shared('FMS contracts')
          break
        case 'consumables':
          shared('Inventory', 'Inventory')
          break
        case 'stock':
          add('Stock Balance', 'Balances')
          shared('Stock requests', 'Stock Requests')
          break
        case 'sites':
          for (const v of ['Sites', 'Buildings', 'Floors', 'Rooms'])
            add(v, 'location:' + v)
          break
        case 'custody':
          add('Assigned Assets', 'custody')
          add('Custody History', 'custodyHistory', !!has('Notes'))
          shared('Employees', 'Employee Directory')
          shared('Offboarding')
          break
        case 'network':
          add('Network Inventory', 'network', caps.notes)
          work('Connections', 'link')
          work('Discovery', 'discovery')
          work('Monitoring', 'monitoring')
          work('CMDB', 'dependency')
          work('Configuration History', 'backup')
          break
        case 'floor':
          work('Device Placement', 'floor')
          break
        case 'rack':
          work('Rack Layout', 'rack')
          break
        case 'ipam':
          work('IP Allocation', 'ip')
          add('MAC Mapping', 'mac', caps.notes)
          add('Subnet Calculator', 'calculator', caps.notes)
          break
        case 'reports':
          add('Asset Reports', 'report')
          add('Hardware reports', 'partReports', !!caps.hardware)
          add('Employee Reports', 'employees')
          add('Stock Reports', 'stock')
          add('Software Reports', 'softwareReport')
          add('Network Reports', 'networkReport', !!caps.work.monitoring)
          break
        case 'alerts':
          add('Expiry', 'expired')
          add('Maintenance', 'dueMaintenance', !!caps.work.maintenance)
          add('Monitoring', 'warnings', !!caps.work.monitoring)
          break
        case 'knowledge':
          work('SOP Library', 'article')
          break
        case 'integrations':
          work('Integration Logs', 'integration')
          add('Printer Connections', 'printers', caps.settings)
          break
        case 'exchange':
          add('Excel templates', 'partBooks', !!caps.hardware)
          add('Import History', 'imported', !!has('Create'))
          add('Exports', 'exports', !!has('Export'))
          break
        case 'settings':
          add('Asset Configuration', 'partSettings', !!caps.hardware)
          add('Categories & Custom Fields', 'custom', caps.settings)
          shared('Role management', 'Roles & Permissions')
          break
      }
      return {
        id,
        name,
        items: items.map((item) =>
          !keepSidebar && item.id === 'it/alerts/monitoring'
            ? { ...item, label: 'Monitoring alerts' }
            : item,
        ),
      }
    })
    .filter((g) => g.items.length)
  if (keepSidebar) return original
  const sections = [
    [
      'Overview',
      'dashboard',
      'sites',
      'network',
      'floor',
      'rack',
      'ipam',
      'alerts',
    ],
    [
      'All Assets',
      'inventory',
      'stock',
      'licenses',
      'warranty',
      'exchange',
      'consumables',
    ],
    ['Server Manager & Power Automation', 'servers'],
    ['Categories & Forms', 'settings'],
    ['Requests & Approvals', 'requests', 'approvals', 'mine'],
    ['Repairs', 'service', 'rma', 'knowledge'],
    ['Issue & Return', 'issue', 'rental', 'custody'],
    ['Labels', 'qr', 'integrations'],
    ['Reports', 'reports', 'audits', 'vendors', 'purchase', 'contracts'],
    ['Deleted Assets', 'archive'],
  ]
  // Keep stable leaf routes. Only regroup their parent links.
  return sections
    .map(([name, id, ...others]) => {
      const items =
        id === 'archive'
          ? original
              .flatMap((g) => g.items)
              .filter((i) => i.route?.[1] === 'assetArchive')
          : [id, ...others]
              .flatMap((k) => original.find((g) => g.id === k)?.items || [])
              .filter((i) => i.route?.[1] !== 'assetArchive')
      return { id, name, items }
    })
    .filter((g) => g.items.length)
}
export function resolveAsset(
  groups: MenuGroup[],
  key: string,
  legacy?: MenuItem,
) {
  const routes = groups.flatMap((g) => g.items)
  key=({'it/qr/generate-bulk-print':'it/qr/bulk-qr-generator','it/qr/label-designer':'it/qr/qr-code-designer','it/qr/print-history':'it/qr/qr-history'} as Record<string,string>)[key]||key
  if (key.startsWith('it/')) return routes.find((i) => i.id === key)
  const v = legacy?.route?.[0] === it ? legacy.route[1] : undefined
  const name =
    key === 'stickers' || v === 'stickers'
      ? 'qr:generate'
      : v === 'Licenses'
        ? 'Licenses'
        : key.startsWith('asset/') || key === 'asset-new' || v === 'new'
          ? 'Devices'
          : 'Summary'
  return routes.find((i) => i.route?.[1] === name)
}
