# Laya CRM V2 • Access-control release • 14 December 2026

**Local evaluation only.** Phase 1 data protection and a working portion of phase 2 are in place. No full enterprise release has been accepted. This report supersedes the first-time setup statements in [the earlier report](IMPLEMENTATION.md).

## Use the release

Refresh http://127.0.0.1:8010 and sign in with the existing MD account. Open **Role management** in the sidebar. Use **Departments** for a new department and **Organization** for its branches and teams. Built-in departments and six business roles are preserved. Newly added departments start with Tasks and Leave requests. A custom profile can grant other registers.

Use **Role designer** to select scope, branch and department eligibility, dates, action grants and register fields. Dates use inclusive UTC calendar days. A role code is stable. Clone to create a different code. Reconfirm the current password to save. Select all includes delegation, archive and export where available. Review the selection carefully.

In **Assignments**, select an employee and add one or more roles. The preview reflects saved access. Custom profiles replace default register grants, with scope capped by the employee's business role. Multiple active grants are combined per action. Branch and department restrict who qualifies for the profile. Scope limits which owners qualify. A profile granting no actions leaves the employee with the dashboard shell. An expired profile gives no grants. Restoring defaults is explicit. Profile updates and assignments revoke affected sessions. Separate technical-directory rights and MD governance remain independent.

To delegate definition creation, grant Configure on Role management and specify the actual register grants available to delegate. CEO, Management and Manager can create subordinate profiles for their own branch and department within their own grants. Only the MD can assign or revise saved profiles. Approve still requires a named independent reviewer in the applicable workflow. Deletion archives eligible records. Pending approvals and references used by commercial cases block archiving. CSV export is per register and includes all eligible records regardless of current screen filters.

## Audit and verification

Before the update, the UI derived menus from fixed stage lists. API access relied on six role names, department mappings and record ownership. Existing technical administration and finance approval checks had separate paths. There was no role designer, dated assignment model, field omission, register export or archive. The new access service adds access_profiles, profile_assignments, access_changes, archived_records and custom_departments. Existing data remains in the original tables. There are no demo accounts or profile assignments in the live database.

A PostgreSQL custom-format backup was retained in the ignored local .local/backups directory. A temporary restore matched 13 tables, two employees, one business record and seven audit entries. The disposable restore database was removed. The running service preserved the MD, Manager, business record and audit count. The backup contains sensitive account data. It is not independently encrypted by the backup script. Restrict access and adopt managed encryption and retention before rollout.

- [Test log](v2-tests.txt) covers nine tests using temporary SQLite and isolated PostgreSQL databases. Cases include scoped delegation, stale versions, session invalidation, field redaction in API and CSV, expiration, team assignment, archive and restore, plus the existing commercial and approval regressions.
- Playwright created a Ticket reader profile with one View grant, assigned it to a synthetic Support employee, verified the effective scope, signed in as that employee and observed Dashboard and Tickets only with no Create action. The browser fixture used an isolated temporary database. The 259-employee fixture tests account counts, not concurrent throughput.
- Production TypeScript and Vite compilation passed. The Docker image layacrm:v2-access built and exposed the access OpenAPI path in isolation. The local server returned 401 for unauthenticated access administration. No AWS deployment took place.
- [V2 tracking](V2-traceability.csv) includes 392 lines of functional requirements, context and acceptance criteria. Filter ID by V2-AT to see the 20 acceptance checks. Ten are verified for the specific tested cases. Other mappings are partial. Not Started indicates no mapped V2 delivery for that row. [SRS baseline](traceability.csv) remains separate. Counts do not measure percentage complete.

Reproduce in a fresh PowerShell process in D:\LayaCRM with Docker Desktop running.

```powershell
npm.cmd ci
npm.cmd run build
docker compose up -d --wait database
$env:TEST_PG='1'
.\.venv\Scripts\python.exe -m unittest -v backend.test_crm backend.test_enterprise backend.test_commercial backend.test_access
docker build -t layacrm:v2-access .
```

Use start.ps1 when the local application is stopped. The current process is already running. Startup creates missing tables. Formal versioned migrations and rollback rehearsal are still required.

## Product research and design rationale

This desk review used vendor documentation, public product pages, demo descriptions and guided learning material. It did not include authenticated vendor trials or a hands-on evaluation of every vendor.

| Public reference | Design implication |
|---|---|
| [Dynamics 365 and Power Platform roles](https://learn.microsoft.com/en-us/power-platform/admin/assign-security-roles) | Bound delegation by the privileges and scope held by the grantor. |
| [Zoho CRM roles and profiles](https://help.zoho.com/portal/en/kb/crm/faqs/roles-and-profiles/articles/faqs-roles-and-profiles) and [Zoho One](https://www.zoho.com/one/) | Separate reporting hierarchy, data visibility and application capabilities. |
| [Salesforce guided permission exercises](https://trailhead.salesforce.com/content/learn/modules/data_security/data_security_objects) and [demo catalog](https://www.salesforce.com/products/demos/) | Combine permission sets and preview effective access for an employee. |
| [Odoo access rights and record rules](https://www.odoo.com/documentation/19.0/developer/reference/backend/security.html) | Check action and record ownership at the API boundary. |
| [SAP Business One ownership authorizations](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/44d655273b3247d6a1ec6029a5841db7.html?locale=en-us) | Consider record relationships and responsibility during transfers. |
| [ServiceNow form controls](https://www.servicenow.com/docs/r/zurich/application-development/form-builder-glide-family-release/ui-policy-fields.html) and [guided tours](https://www.servicenow.com/docs/r/yokohama/it-service-management/play-guided-tour-sow.html?contentId=kb8130VErhQ4_I_KYuHaog) | Keep UI visibility separate from server decisions and retain change evidence. |
| [Jira Service Management roles](https://support.atlassian.com/jira-service-management-cloud/docs/what-are-app-roles-in-jira-service-management) and [Freshservice workspace permissions](https://support.freshservice.com/support/solutions/articles/50000008929-how-do-roles-and-permissions-work-in-single-and-multiple-workspace-setups-) | Separate configuration rights from operational and customer-facing work. |
| [ERPNext role permissions](https://docs.frappe.io/erpnext/permissions) | Gate document actions, data access and exports separately. |
| [Power Automate approvals](https://learn.microsoft.com/en-us/power-automate/get-started-approvals) | Keep routing order and reviewer decisions independent from module access. |

## Remaining risks and delivery order

- The fixed business hierarchy, commercial routing departments and default mappings remain in code. There is no parent-role editor, selected-branch scope, record sharing, comprehensive organization master or complete onboarding wizard. Portal identities have not been enabled.
- Register Value and Notes can be omitted. This does not implement arbitrary field policies, masking, document controls or comprehensive protection for commercial evidence. Approval and commercial visibility have additional rules. Preview shows profile grants, not every record-specific exception. Existing forms can still present an action that later fails an API check.
- Password reconfirmation covers new access-panel changes. Existing employee administration requires additional verification work. MFA, Entra SSO, distributed throttling, immutable audit retention, independent security testing, encrypted backups and capacity qualification remain open.
- Phase 3 still requires metadata-based module generation and a visual workflow designer. Later phases cover complete departmental and accounting operations, assets, real-time events, reporting, isolated portals, governed AI, native apps, measured AWS sizing and production deployment. No external communications, financial postings or integrations were enabled.

