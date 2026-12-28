import { employeeMenu } from './employeeMenu'
import inventory from './menuInventory.json'
import type { Workspace } from './main'

export type MenuItem = { id: string; label: string; route?: string[] }
export type MenuGroup = { id: string; name: string; items: MenuItem[] }

export const menuInventory: MenuGroup[] = inventory

const roleConsole: Record<string, string> = {
  'Company CRM Administrator': 'a02',
  MD: 'a03',
  CEO: 'a04',
  Management: 'a05',
  Manager: 'a05',
  'Team Leader': 'a06',
  Coordinator: 'a07',
  'Team Member': 'a08',
}

const departmentSpace: Record<string, string> = {
  HR: 'b01',
  'Human Resources': 'b01',
  Accounts: 'b02',
  'Finance & Accounts': 'b02',
  Sales: 'b03',
  Presales: 'b03',
  'Business Development': 'b03',
  Support: 'b04',
  'Technical Support': 'b04',
  'Service Operations': 'b04',
  Tender: 'b05',
  Store: 'b06',
  'Warehouse & Inventory': 'b06',
  Purchase: 'b07',
  Procurement: 'b07',
  Operations: 'b08',
  'Project Management': 'b08',
}

const groups = [
  {
    name: 'Overview',
    pages: [
      'Dashboard',
      'Coordination',
      'Menu directory',
      'Notifications',
      'Personal settings',
    ],
  },
  {
    name: 'Sales & tender',
    pages: [
      'Customers',
      'Leads',
      'Opportunities',
      'Quotations',
      'Sales orders',
      'Tenders',
      'Commercial cases',
    ],
  },
  {
    name: 'Projects & service',
    pages: [
      'Projects',
      'Team activity',
      'Tasks',
      'Tickets',
      'Service visits',
      'AMC contracts',
      'FMS contracts',
    ],
  },
  {
    name: 'Purchasing',
    pages: ['Purchase requests', 'Purchase orders', 'Vendors'],
  },
  {
    name: 'Warehouse & assets',
    pages: ['Stock requests', 'Goods receipts', 'Inventory', 'IT assets'],
  },
  { name: 'Product & service catalog', pages: ['Products', 'Services'] },
  { name: 'Finance', pages: ['Invoices', 'Receivables', 'Expenses'] },
  {
    name: 'People',
    pages: [
      'Employees',
      'Holiday calendar',
      'Attendance policy',
      'Designation management',
      'Recruitment',
      'Leave requests',
      'Payroll',
      'Offboarding',
      'Employee app',
      'Employee App Management',
      'Support queue',
    ],
  },
  { name: 'My Assets', pages: ['My Assets'] },
  { name: 'Approvals & reporting', pages: ['Approvals', 'Reports', 'Archive'] },
  {
    name: 'Administration',
    pages: [
      'Company settings',
      'Organization',
      'Role management',
      'Policies',
      'Audit log',
      'Menu management',
      'Organization overview',
      'Approval simulation',
    ],
  },
]

export function workspacePages(data: Workspace) {
  const records = Object.keys(data.stages)
  const admin = data.user.role === 'Company CRM Administrator'
  const assetOnly = data.user.role === 'Asset Manager'
  const has = (page: string, action: string) =>
    data.permissions[page]?.includes(action)
  if (
    data.company &&
    ['Team Leader', 'Team Member'].includes(data.user.role) &&
    has('Tasks', 'View')
  )
    records.push('Team activity')
  if (assetOnly && data.company?.slug === 'layatech' && data.assetWorkspace && records.includes('IT assets'))
    return [...records, ...(data.personalAssets && !records.includes('My Assets') ? ['My Assets'] : [])]
  if (assetOnly) return [...records, 'Menu directory']
  if (data.employeePortalOnly)
    return [
      'Employee app',
      'Holiday calendar',
      'Personal settings',
      'Notifications',
      ...(Object.values(data.permissions).some((actions) =>
        actions.includes('Approve'),
      )
        ? ['Approvals']
        : []),
      ...records.filter((kind) =>
        [
          'Tasks',
          'Team activity',
          'Projects',
          'Tickets',
          'Service visits',
          'Leave requests',
          'Expenses',
        ].includes(kind),
      ),
    ]
  return [
    ...new Set([
      admin ? 'Company settings' : 'Dashboard',
      'Menu directory',
      'Notifications',
      'Personal settings',
      ...(data.company ? ['Holiday calendar'] : []),
      ...(data.attendancePolicy ? ['Attendance policy'] : []),
      ...(data.company && (admin || data.user.role === 'MD')
        ? ['Designation management']
        : []),
      ...(['MD', 'CEO', 'Management', 'Manager'].includes(data.user.role) &&
      records.length
        ? ['Organization overview']
        : []),
      ...(data.company && data.user.role === 'MD'
        ? ['Approval simulation']
        : []),
      ...(data.mobile === 'manage'
        ? ['Employee App Management', 'Support queue']
        : []),
      ...(data.supportAgent ? ['Support queue'] : []),
      ...(data.personalAssets ? ['My Assets'] : []),
      ...(data.mobile === 'employee' || data.selfService
        ? ['Employee app']
        : []),
      ...(!admin && records.length ? ['Coordination', 'Reports'] : []),
      ...(data.manageRoles ? ['Role management'] : []),
      ...(has('Commercial cases', 'View') ? ['Commercial cases'] : []),
      ...(Object.values(data.permissions).some(
        (actions) => actions.includes('Submit') || actions.includes('Approve'),
      )
        ? ['Approvals']
        : []),
      ...records,
      ...(data.company && (admin || data.user.role === 'MD')
        ? ['Menu management']
        : []),
      ...(Object.values(data.permissions).some((actions) =>
        actions.includes('Restore'),
      )
        ? ['Archive']
        : []),
      ...(data.directory ? ['Organization'] : []),
      ...(data.roles
        ? admin
          ? ['Employees']
          : ['Policies', 'Employees', 'Audit log']
        : []),
    ]),
  ]
}

export function sidebarGroups(pages: string[]) {
  const known = new Set(groups.flatMap((group) => group.pages))
  return [
    ...groups.map((group) => ({
      ...group,
      pages: group.pages.filter((page) => pages.includes(page)),
    })),
    {
      name: 'Other registers',
      pages: pages.filter((page) => !known.has(page)),
    },
  ].filter((group) => group.pages.length)
}

export function workspaceMenu(data: Workspace, pages: string[]): MenuGroup[] {
  if (data.employeePortalOnly) return employeeMenu(data, pages)
  const role = data.user.role
  return menuInventory
    .filter(
      (group) =>
        group.id === (roleConsole[role] || 'a08') ||
        group.id === departmentSpace[data.user.department] ||
        ((role === 'MD' || role === 'CEO') && group.id.startsWith('b')) ||
        ['c01', 'c02', 'c03', 'c07'].includes(group.id),
    )
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!item.route) return false
        const [target, view] = item.route
        return (
          pages.includes(target) &&
          (target !== 'Reports' || !view || pages.includes(view)) &&
          (view !== 'new' ||
            data.permissions['IT assets']?.includes('Create')) &&
          (view !== 'payslips' || data.personalPayroll) &&
          (!view?.startsWith('ops:') ||
            (data.permissions[target]?.includes('Edit') &&
              data.permissions[target]?.includes(
                target === 'Inventory' || target === 'Invoices'
                  ? 'Value'
                  : 'Notes',
              )))
        )
      }),
    }))
    .filter((group) => group.items.length)
}
