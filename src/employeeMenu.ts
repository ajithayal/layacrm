import type { Workspace } from './main'
import type { MenuGroup, MenuItem } from './menuRegistry'

// Each shortcut has its own bookmark even when it opens a shared register.
export function employeeMenu(data: Workspace, pages: string[]): MenuGroup[] {
  const labelAllowed = (label: string, data: Workspace) =>
    !label.startsWith('Asset Assignment') || data.personalAssets
  const has = (key: string) => data.employeeFeatures?.includes(key)
  const route = (
    label: string,
    view = 'desk:unavailable',
    target = 'Employee app',
  ): MenuItem => ({ id: '', label, route: [target, view] })
  const group = (id: string, name: string, items: (MenuItem | string)[]) => ({
    id: 'ess-' + id,
    name,
    items: items.map((value) => {
      const item = typeof value === 'string' ? route(value, 'space') : value
      const [target, view] = item.route!
      const slug = item.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/-$/, '')
      const enabled =
        labelAllowed(item.label, data) &&
        pages.includes(target) &&
        (!view.startsWith('requests/') ||
          has(
            view === 'requests/Expense'
              ? 'Expense'
              : view === 'requests/Daily report'
                ? 'Daily report'
                : 'Attendance',
          )) &&
        (![
          'calendar',
          'attendance',
          'punches',
          'desk:hours',
          'desk:extra',
        ].includes(view) ||
          has('Attendance')) &&
        (!view.startsWith('leave') || has('Leave')) &&
        (view !== 'payslips' || data.personalPayroll) &&
        (view !== 'requests/Hourly Permission' || data.employeeHourlyPermission)
      return {
        ...(enabled ? item : route(item.label)),
        id: 'ess-' + id + '-' + slug,
      }
    }),
  })
  const desk = (label: string, key: string) => route(label, 'desk:' + key)
  const reg = (label: string, target: string) => route(label, '', target)
  const request = (label: string, kind: string) =>
    route(label, 'requests/' + kind)
  const service = (label: string) => desk(label, 'service')
  const pay = (label: string) => route(label, 'payslips')
  const holiday = reg('Holiday Calendar', 'Holiday calendar')
  const tasks = (label: string) => reg(label, 'Tasks')
  const settings = reg('Account Settings', 'Personal settings')
  const create = (label: string, kind: string) =>
    data.permissions[kind]?.includes('Create')
      ? route(label, 'create', kind)
      : route(label)
  const projects = route('My Projects', 'projectBoard')
  const support = (label: string) => desk(label, 'tickets')
  const notifications = 'All Notifications'
  const groups = [
    group('dashboard-menu', 'Dashboard', [
      route('Employee Dashboard', ''),
      route('Punch In / Punch Out', 'attendance'),
      route('Live Working Hours', 'attendance'),
      route('Attendance Summary', 'calendar'),
      route('Leave Balance', 'leave'),
      tasks('My Tasks'),
      projects,
      route('Notifications & Announcements', 'space'),
    ]),
    group('projects', 'Projects', [
      projects,
      route('Assigned Projects', 'projectBoard'),
      desk('Project Tasks', 'projectTasks'),
      'Project Milestones',
      'Project Timesheets',
      route('Work Progress', 'projectBoard'),
      'Project Documents',
      'Project Activity History',
      request('Daily Work Report', 'Daily report'),
    ]),
    group('todos', 'Todo & Task Management', [
      tasks('My Todo List'),
      ...(pages.includes('Team activity')
        ? [reg('Team activity', 'Team activity')]
        : []),
      create('Create Todo', 'Tasks'),
      desk('Assigned Tasks', 'allTasks'),
      desk('Pending Tasks', 'Open'),
      desk('In Progress', 'In progress'),
      desk('Completed Tasks', 'Done'),
      desk('Task Calendar', 'dates'),
      desk('Task Reminders', 'reminders'),
    ]),
    group('assets', 'My Assets', [
      desk('Overview', 'assets'),
      desk('My Assigned Assets', 'assets'),
      desk('Support Tickets', 'assetTickets'),
      desk('Asset Details', 'assets'),
      ...[
        'Asset Acknowledgement',
        'Request New Asset',
        'Asset Replacement Request',
        'Asset Repair Request',
        'Asset Return Request',
      ].map(service),
      desk('Asset Issue History', 'assetHistory'),
    ]),
    group('support', 'Help & Support', [
      support('Support Dashboard'),
      data.permissions.Tickets?.includes('Create')
        ? create('Create Support Ticket', 'Tickets')
        : service('Create Support Ticket'),
      support('My Tickets'),
      ...['IT Support', 'HR Support', 'Accounts Support'].map(service),
      support('Ticket Status'),
      support('Ticket History'),
      'Knowledge Base',
      ...(pages.includes('Service visits')
        ? [reg('Customer Site Visits', 'Service visits')]
        : []),
    ]),
    group('chat', 'Chat & Communication', [
      'My Chats',
      'Team Chat',
      'Project Group Chat',
      'Direct Messages',
      'File Sharing',
      'Announcements',
      'Meeting Invitations',
    ]),
    group('hr', 'HRD – Human Resource Department', [
      route('HR Dashboard', 'calendar'),
      route('My Attendance', 'calendar'),
      request('Attendance Regularization', 'Attendance correction'),
      route('Leave Management', 'leave'),
      route('Apply Leave', 'leave/apply'),
      desk('Leave History', 'leaveHistory'),
      data.employeeHourlyPermission
        ? request('Permission Request', 'Hourly Permission')
        : service('Permission Request'),
      request('Work From Home Request', 'Work From Home'),
      request('On-Duty Request', 'Customer Site'),
      holiday,
      route('Shift & Work Schedule', 'attendance'),
      request('Overtime Request', 'Overtime'),
      pay('My Payslips'),
      'Employee Documents',
      'HR Policies',
      'Performance Appraisal',
      service('Training & Development'),
      service('Employee Grievance'),
      service('Resignation & Exit Request'),
      route('Employee Check-In History', 'punches'),
      reg('Leave Register', 'Leave requests'),
    ]),
    group('finance', 'Accounts & Finance', [
      desk('Accounts Dashboard', 'expenses'),
      pay('My Salary Details'),
      pay('Payslip Download'),
      pay('Salary History'),
      ...[
        'Reimbursement Request',
        'Travel Expense Claim',
        'Local Conveyance Claim',
      ].map((label) => request(label, 'Expense')),
      service('Advance Salary Request'),
      service('Employee Loan Request'),
      desk('Expense Claim History', 'expenses'),
      reg('Payment Status', 'Expenses'),
      'Tax Declaration',
      'Form 16',
      'Bank Account Details',
      request('Travel Request', 'Business Travel'),
    ]),
    group('reports', 'Reports', [
      route('My Attendance Report', 'calendar'),
      desk('Daily Working Hours Report', 'hours'),
      desk('Monthly Attendance Report', 'hours'),
      desk('Leave Report', 'leaveHistory'),
      desk('Overtime Report', 'extra'),
      'Project Timesheet Report',
      desk('Task Completion Report', 'Done'),
      desk('Asset Assignment Report', 'assets'),
      support('Support Ticket Report'),
      desk('Expense Claim Report', 'expenses'),
      pay('Payroll Report'),
      'Performance Report',
      desk('Export Excel / PDF', 'export'),
    ]),
    group('profile', 'My Profile', [
      route('Personal Information', 'account'),
      route('Employment Information', 'account'),
      reg('Contact Details', 'Personal settings'),
      'Emergency Contacts',
      'Education Details',
      'Experience Details',
      'Bank Details',
      'KYC Documents',
      desk('Employee ID Card', 'card'),
      'My Documents',
      'Profile Photo',
      'Birthday',
      desk('Change Password', 'password'),
      settings,
    ]),
    group('meetings', 'Calendar & Meetings', [
      'My Calendar',
      'Team Meetings',
      'Project Meetings',
      'Meeting Schedule',
      holiday,
      'Upcoming Events',
      'Meeting History',
    ]),
    group('notifications', 'Notifications', [
      notifications,
      route('Attendance Alerts', 'punches'),
      desk('Leave Approval Alerts', 'leaveHistory'),
      desk('Task Notifications', 'reminders'),
      'Project Updates',
      support('Support Ticket Updates'),
      pay('Payroll Notifications'),
      'Company Announcements',
    ]),
    group('requests', 'Requests & Approvals', [
      route('My Requests', 'reports'),
      route('New Request', 'requests'),
      ...['Pending', 'Approved', 'Rejected'].map((s) =>
        route(s + ' Requests', 'reports/' + s),
      ),
      route('Request History', 'reports'),
      ...(pages.includes('Approvals')
        ? [reg('Manager Approvals', 'Approvals')]
        : []),
    ]),
    group('services', 'Employee Services', [
      desk('Employee Directory', 'directory'),
      'Company Policies',
      'Company Documents',
      ...[
        'IT Access Request',
        'Software Access Request',
        'Training Requests',
        'Employee Feedback',
        'Suggestions & Complaints',
      ].map(service),
    ]),
    group('settings', 'Settings', [
      settings,
      'Notification Preferences',
      'Language Preferences',
      reg('Security Settings', 'Personal settings'),
      desk('Login Sessions', 'sessions'),
      desk('Logout', 'logout'),
    ]),
  ]
  const services = groups.find((g) => g.id === 'ess-services')!
  groups
    .find((g) => g.id === 'ess-requests')!
    .items.push(...services.items.slice(3))
  groups
    .find((g) => g.id === 'ess-hr')!
    .items.push(...services.items.slice(0, 3))
  const names: Record<string, string> = {
    'dashboard-menu': 'Dashboard',
    projects: 'Projects',
    todos: 'Todo',
    assets: 'My Assets',
    support: 'Support',
    chat: 'Chat',
    hr: 'HRD',
    finance: 'Accounts',
    reports: 'Reports',
    meetings: 'Calendar',
    notifications: 'Notifications',
    requests: 'Requests',
    profile: 'Profile',
    settings: 'Settings',
  }
  return Object.entries(names)
    .filter(([id]) => id !== 'assets' || data.personalAssets)
    .map(([id, name]) => ({
      ...groups.find((g) => g.id === 'ess-' + id)!,
      items: groups
        .find((g) => g.id === 'ess-' + id)!
        .items.filter((i) => i.route?.[1] !== 'desk:unavailable'),
      name,
    }))
    .filter((g) => g.items.length)
}

export function employeeTabKey(item: MenuItem) {
  const [page, view] = item.route || []
  // Some screens dispatch by label. Other aliases share one canonical route.
  if (view === 'space' || view === 'desk:service' || view === 'desk:assets')
    return item.id
  return page + '|' + view
}
