# AI Agent Workflow Builder (Mini-n8n Architecture)

An enterprise-grade, multi-tenant **AI Agent Workflow Builder** built with **Next.js, TypeScript, React, Tailwind CSS, GraphQL, and Hasura/Nhost Architecture**.

---

## ⚡ Quick Start & Running the Project

### 1. Installation & Environment

Clone the repository and install dependencies:

```bash
npm install
```

Set up environment variables in `.env.local` (optional for Groq LLM API key):

```env
GROQ_API_KEY=your_groq_api_key_here
NEXT_PUBLIC_GRAPHQL_URL=/api/graphql
```

*Note: If `GROQ_API_KEY` is not supplied, the LLM step runner automatically uses a documented fallback response (`AI Analysis Result: Prompt evaluated. Classification: review required.`) so that the application executes end-to-end reliably without external key dependencies.*

### 2. Start the Application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🔒 Architecture & Security Deep Dive

### 1. Database Schema & Multi-Tenancy

The PostgreSQL schema is located in `/hasura/migrations/1700000000000_init/up.sql` and includes the following core tables:

- **`organizations`**: Stores tenant metadata, quotas (`quota_allowed`, `quota_used`), and quota period tracking.
- **`org_members`**: Maps users to organizations with strict roles (`owner`, `editor`, `viewer`).
- **`workflows`**: Workflow definitions scoped strictly to an `org_id`.
- **`workflow_steps`**: Ordered workflow steps (`position`, `type`, `config`).
- **`workflow_triggers`**: Trigger configurations (`manual`, `webhook`, `scheduled`, `database_event`).
- **`workflow_runs`**: Execution instances (`pending`, `running`, `paused`, `completed`, `failed`).
- **`step_runs`**: Step-level state tracking (`input`, `output`, `status`, `attempt_count`, `approved_by`, `approved_at`).
- **`workflow_results`**: Final persisted results written by `db_write` steps.

### 2. Layer 1 — Organization & Multi-Tenant Security

Multi-tenancy isolation is enforced at the server level on every GraphQL operation and Action:

```
Current User -> org_members -> organization -> workflow
```

- **Cross-Org Isolation**: Users in Organization B can NEVER see, query, trigger, or approve workflows belonging to Organization A—even if they directly guess the workflow UUID. If an unauthorized user attempts to query a workflow by ID, the API returns `null` or rejects the operation.

### 3. Layer 2 — Step-Level Role Gating

Roles dictate capabilities within an organization:

- **OWNER**: Full control. Can create/edit workflows, manage members, trigger runs, approve gates, and add restricted steps (`db_write`, `notify`, `webhook`).
- **EDITOR**: Can create standard steps (`llm_call`, `http_request`, `conditional_branch`, `approval_gate`), trigger runs, and approve gates. Cannot add restricted steps or manage members.
- **VIEWER**: Read-only access. Cannot trigger runs or approve gates.

### 4. Why Approval Authorization Must Be Enforced Server-Side

Frontend security can easily be tampered with. Therefore, `approveStep` is implemented as a Hasura Action handler that performs a 9-step server-side security validation before modifying any data:

1. Authenticate caller identity (`x-hasura-user-id` header).
2. Fetch `step_run` from the database.
3. Traverse back to `workflow_run` -> `workflow` -> `organization`.
4. Verify caller's record in `org_members`.
5. Verify caller holds `owner` or `editor` role in the organization.
6. Verify the targeted step is actually of type `approval_gate`.
7. Verify both `workflow_run` and `step_run` are in a `paused` state.
8. Set `step_run.status = 'completed'` and record `approved_by` & `approved_at`.
9. Resume workflow execution from the step immediately following the approval gate (`db_write`).

### 5. Pause / Resume Engine Mechanism

1. **Start**: `triggerWorkflowRun(workflow_id)` checks quota (`quota_used < quota_allowed`) and creates `workflow_run` (`status: running`).
2. **Execution**:
   - `llm_call`: Executes real Groq API call (or fallback) with retry mechanism (`attempt_count`).
   - `http_request`: Fetches `https://jsonplaceholder.typicode.com/todos/1` with retry mechanism.
   - `conditional_branch`: Evaluates LLM output for key phrase "review" and records branch decision.
   - `approval_gate`: Sets `workflow_run.status = 'paused'` and `step_run.status = 'paused'`, halting execution.
3. **Approval**: An authorized Owner or Editor invokes `approveStep(step_run_id)`.
4. **Resume**: Execution resumes at step 5 (`db_write`), inserting final output into `workflow_results`, updating `workflow_run.status = 'completed'`, and atomically incrementing `quota_used`.

---

## 📡 Webhook Trigger Execution

Webhooks allow external services to trigger workflow runs via `POST`:

```bash
curl -X POST http://localhost:3000/api/webhook/33333333-3333-4333-c333-333333333333 \
  -H "Content-Type: application/json" \
  -d '{"event": "customer_review_received", "score": 9.5}'
```

---

## 🧪 Verification & Acceptance Testing

The application includes an automated test runner verifying all 16 acceptance criteria tests.

Click the **"🧪 Run 16 Security Tests"** button in the top right of the dashboard, or call the endpoint directly:

```bash
curl http://localhost:3000/api/test-suite
```

### Verified Test Cases:
1. Org A owner can create workflow.
2. Workflow contains sequence: `LLM -> HTTP -> Conditional -> Approval -> DB Write`.
3. Manual Run works.
4. LLM call works (Groq API or fallback).
5. HTTP call works.
6. Conditional branch evaluates LLM output.
7. Approval gate pauses execution (`workflow_run.status = paused`).
8. Frontend receives paused state via GraphQL subscription without page refresh.
9. Authorized owner/editor can approve.
10. Workflow resumes and completes (`db_write`).
11. Webhook endpoint triggers workflow execution.
12. Organization quota is checked before execution.
13. Retry logic records `attempt_count`.
14. Org B user cannot query Org A workflow by UUID.
15. Org B user cannot trigger Org A workflow.
16. Org B user cannot approve Org A approval step.

---

## 📂 Hasura Metadata & Migration Directory Structure

- `/hasura/migrations/1700000000000_init/up.sql`: PostgreSQL DDL
- `/hasura/metadata/actions.yaml`: Hasura Action definitions for `triggerWorkflowRun` and `approveStep`
- `/hasura/metadata/tables.yaml`: Hasura table tracking and object/array relationship configurations
