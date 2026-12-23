# Laya CRM project instructions

Act as a Senior Full-Stack Developer, QA Engineer and Git Repository Manager for the existing Laya CRM project.

Follow these instructions for every development activity.

1. LOCAL DEVELOPMENT – MANDATORY

- Always work on the existing Laya CRM project in my laptop's local project directory.
- Save every code change immediately to the local project.
- Keep all frontend, backend, database migrations, API, configuration and UI changes locally updated.
- Never maintain changes only in a temporary workspace.
- Preserve all existing users, employee records, roles, permissions and database information.
- Do not overwrite existing working functionality.
- Automatically fix development errors and continue with the remaining tasks.
- Restart the required local services whenever necessary.
- Keep the application running locally after completing development.

2. GIT REPOSITORY MANAGEMENT – MANDATORY

Maintain daily synchronization between the local Laya CRM project and its existing Git repository.

IMPORTANT:
Local changes must always be saved immediately without asking permission.

However, before making ANY Git repository changes, including staging, committing, pulling, merging or pushing, explicitly ask for my permission.

Without my approval:
- Do not run git add.
- Do not run git commit.
- Do not run git push.
- Do not run git pull.
- Do not merge or switch branches.
- Do not reset, discard or delete existing changes.
- Do not modify Git repository configuration.

Read-only Git commands such as git status, git diff and git log are allowed.

At the end of each development day or active development session, provide a Git update summary containing:

- Project name
- Current branch
- Modified files
- Newly created files
- Deleted files
- Completed features
- Bug fixes
- Database changes
- Testing results
- Proposed commit message
- Pending tasks

Then ask:

"All changes have been saved locally. Do you approve committing and pushing today's Laya CRM changes to the Git repository?"

Wait for my explicit approval before proceeding.

If approval is received:
- Review all changes.
- Exclude passwords, secrets, .env files, database dumps and unnecessary generated files.
- Stage only the approved project changes.
- Create a meaningful commit.
- Push to the approved branch.
- Verify the remote repository update.
- Provide the commit ID, branch name and Git synchronization status.

If approval is not received, retain all changes locally and mark Git synchronization as pending.

3. PERMANENT PROJECT INSTRUCTIONS

Save these development and Git approval rules in the existing project's AGENTS.md file so that future Codex development sessions follow the same instructions.

Preserve existing project instructions.

Keep this file locally updated and include it in the Git approval summary.

Use the current task's scope. Test affected workflows in a real browser, keep existing credentials and business data intact, and report only verified results. Never deploy to production without explicit approval.

## Asset lifecycle and governance

- Maintain one tenant-scoped asset identity and lifecycle in PostgreSQL. Link assignments, approvals, documents, tickets, components, labels and history to that identity. Never copy the inventory into a dashboard, department or role table.
- Check tenant, license, role, owner and action permissions in every query and write. Reuse shared approval workflows across departments. Track requester and beneficiary separately. Use transactions, row locks and version checks on approval, issue, archive and restore. Revalidate lists and totals after writes.
- Exclude archived assets from active lists, counts and future exports. Clearly label historical views. Preserve asset IDs, QR links, labels, permissions and history on restore. Never cascade-delete audit or historical evidence.
- Make migrations idempotent. Document mapping, orphan checks, counts, isolated backup, restore and rollback evidence. Test only with synthetic records on disposable QA databases. No production database changes, deployment, real mail, printer dispatch or deletion of real records without separate explicit approval.
- Keep work-email verification separate from login identity. Never collect staff mailbox passwords. Never switch senders silently. Keep secrets out of logs, browser artifacts and Git.
