# Employee portal implementation and verification

The Laya Tech Employee account opens Employee Self-Service. Its menu exposes employee functions and the record registers already granted to the account. The change preserves existing dashboards for engineers, administrators and other business roles.

## December 17 employee dashboard

The dashboard reads current shift status, its working-hours target, recorded working location and time from employee self-service. The weekly chart compares recorded work with the shift target. Monthly totals represent days with completed attendance, an open shift or a pending review. The system has no approved work roster from which to calculate absences.

Dashboard links open the employee's allocated leave and request history, holidays for their branch, personal payslips, individually assigned assets, work reports and deadlines. The sidebar groups these workflows by purpose and adds project, task, ticket and site-visit registers when already granted. Navigation and backend data access use the employee account's existing role and tenant scope.

The broader menu specification still has open items. These include employee banking and documents, ID cards, compensation and tax statements, compensatory leave, dedicated advances and reimbursements, policies and announcements, and session and notification preferences.

## Live attendance widget

The employee dashboard shows a live circular timer, percent completed, remaining time or overtime, committed timestamps, breaks, attendance status and working location. Reloading the page restores the current shift from the server. The web app refreshes attendance when it regains focus and every 15 seconds while visible. The Android and iOS shells open that same portal over HTTPS.

HR managers can set the organization default under People > Attendance policy. New shifts use nine hours by default. An employee-specific target overrides the organization default. Once a shift starts, its target is kept with its attendance records.

Office punches use the employee's configured geofences. Punches outside those geofences are sent for review. A dated and approved remote, home or client-site request permits an out-of-office punch, which is shown as Present while the employee is working. Attendance checks serialize per employee so concurrent punches from multiple devices cannot create a duplicate shift.

The release suite exercised the nine-hour default, HR policy changes, shift target preservation, refresh and sign-out restoration, a second browser session, concurrent duplicate check-ins, break and resume, checkout, overtime, Office GPS review and approved Work From Home, Remote Work and Customer Site punches in Chrome. Both native shells use this HTTPS portal. Native-device acceptance remains pending.

## Employee self-service workflows

| Area | Workflow |
| --- | --- |
| Employee dashboard | Live India time anchored to server time, current attendance state, check-in and check-out times, break time, working time, remaining time, pending requests and links to profile, holidays and notifications |
| Attendance | Nine-hour default, configurable shift target, multiple office geofences, existing remote-work authorization, duplicate-sequence checks, and a monthly personal calendar with attendance review state and verified work and break totals |
| Hourly permission | An administrator configures the daily limit. The employee selects a date and local start and end times. The server checks the duration, daily allowance and overlap with pending or approved requests. Authorized administrators review the request using the existing employee request workflow. |
| Leave | Administrators configure employee-specific leave types, date ranges, and allocated days. Employees see allocated, used, pending, expired, and available balances. The request supports a half day, excludes weekends and applicable holidays, and reserves the balance pending approval. |
| Assigned work and assets | Own tasks, projects, tickets and service visits within existing register permissions. Assigned devices use a separate employee-scoped read endpoint. Employees receive no asset management permissions through assignment. |
| Employee profile | Employee ID, email, department, branch, designation and reporting manager from the current account |
| Payroll | Personal payslip PDF generated from the existing payroll posting. The PDF reflects recorded earnings and deductions. The work adds no assumed salary components or statutory rates. |
| Mobile web | Home, Attendance, Requests, Tasks and Profile navigation, using the same live data and workflows as desktop |

## Browser checks

- Signed in through the employee portal, confirmed the dedicated landing page and tested direct navigation to the dashboard and restricted API endpoints.
- Created two synthetic asset assignments. The employee saw their own device and could not see the other person's device in their own asset list.
- Posted a synthetic payroll run through the existing payroll workflow and downloaded the employee's own PDF.
- Recorded a shift from the second authorized office geofence, blocked a duplicate check-in, and tested break, resume and checkout. The refreshed calendar showed the completed shift as present.
- Submitted a valid hourly permission request, rejected overlap and a request over the configured daily limit, approved the valid request and checked the employee's updated status.
- Checked 1440-pixel desktop, 820-pixel tablet and 390-pixel mobile viewports. Verified five mobile navigation actions, the employee dashboard heading, weekly chart, nine-hour progress goal, the Work From Home form shortcut and approved-request history filtering. The attendance calendar refreshes after punch changes.
- Verified leave allocation, a half-day request spanning a branch holiday, denial of overlapping and excessive leave, reservation protection, approval, and the employee's updated used balance.
- Retested 30 demo sign-ins, including the Employee account landing on Self-Service. Restored a tenant archive using the report format from before migration 9.

## Pending

Leave cancellation and verified compensatory work, detailed attendance corrections, employee documents and bank details, expense and travel attachments, billable timesheets, engineer site-report workflows, offline synchronization, push delivery and Android/iOS package acceptance remain outside this pass. The attached brief supplied the functional reference because the external HR site could not be loaded through the reference tool.
