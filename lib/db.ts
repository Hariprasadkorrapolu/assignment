export interface Organization {
  id: string;
  name: string;
  quota_allowed: number;
  quota_used: number;
  quota_period_start: string;
  created_at: string;
}

export interface OrgMember {
  id: string;
  org_id: string;
  user_id: string;
  role: 'owner' | 'editor' | 'viewer';
  created_at: string;
}

export interface Workflow {
  id: string;
  org_id: string;
  name: string;
  description: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WorkflowStep {
  id: string;
  workflow_id: string;
  position: number;
  name: string;
  type: 'llm_call' | 'http_request' | 'db_write' | 'notify' | 'conditional_branch' | 'approval_gate';
  config: any;
  created_at: string;
}

export interface WorkflowTrigger {
  id: string;
  workflow_id: string;
  type: 'manual' | 'webhook' | 'scheduled' | 'database_event';
  config: any;
  enabled: boolean;
  created_at: string;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed';
  trigger_type: string;
  started_at: string;
  completed_at?: string;
  error?: string;
}

export interface StepRun {
  id: string;
  workflow_run_id: string;
  workflow_step_id: string;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed';
  input?: any;
  output?: any;
  error?: string;
  attempt_count: number;
  approved_by?: string;
  approved_at?: string;
  started_at: string;
  completed_at?: string;
}

export interface WorkflowResult {
  id: string;
  workflow_run_id: string;
  workflow_id: string;
  result: any;
  created_at: string;
}

// Pure TypeScript Memory DB Store
interface StoreSchema {
  organizations: Organization[];
  org_members: OrgMember[];
  workflows: Workflow[];
  workflow_steps: WorkflowStep[];
  workflow_triggers: WorkflowTrigger[];
  workflow_runs: WorkflowRun[];
  step_runs: StepRun[];
  workflow_results: WorkflowResult[];
}

const memoryStore: StoreSchema = {
  organizations: [],
  org_members: [],
  workflows: [],
  workflow_steps: [],
  workflow_triggers: [],
  workflow_runs: [],
  step_runs: [],
  workflow_results: [],
};

// Fixed seed UUIDs for predictable testing & demonstration
export const SEED_DATA = {
  ORG_A_ID: '11111111-1111-4111-a111-111111111111',
  ORG_B_ID: '22222222-2222-4222-b222-222222222222',
  USER_ORG_A_OWNER: 'user-orgA-owner',
  USER_ORG_A_EDITOR: 'user-orgA-editor',
  USER_ORG_A_VIEWER: 'user-orgA-viewer',
  USER_ORG_B_OWNER: 'user-orgB-owner',
  WORKFLOW_A1_ID: '33333333-3333-4333-c333-333333333333',
  WORKFLOW_B1_ID: '44444444-4444-4444-d444-444444444444',
};

function seedDatabaseMemory() {
  const now = new Date().toISOString();
  memoryStore.organizations = [
    { id: SEED_DATA.ORG_A_ID, name: 'Organization A', quota_allowed: 100, quota_used: 23, quota_period_start: now, created_at: now },
    { id: SEED_DATA.ORG_B_ID, name: 'Organization B', quota_allowed: 50, quota_used: 5, quota_period_start: now, created_at: now }
  ];
  memoryStore.org_members = [
    { id: 'm1', org_id: SEED_DATA.ORG_A_ID, user_id: SEED_DATA.USER_ORG_A_OWNER, role: 'owner', created_at: now },
    { id: 'm2', org_id: SEED_DATA.ORG_A_ID, user_id: SEED_DATA.USER_ORG_A_EDITOR, role: 'editor', created_at: now },
    { id: 'm3', org_id: SEED_DATA.ORG_A_ID, user_id: SEED_DATA.USER_ORG_A_VIEWER, role: 'viewer', created_at: now },
    { id: 'm4', org_id: SEED_DATA.ORG_B_ID, user_id: SEED_DATA.USER_ORG_B_OWNER, role: 'owner', created_at: now },
  ];
  memoryStore.workflows = [
    { id: SEED_DATA.WORKFLOW_A1_ID, org_id: SEED_DATA.ORG_A_ID, name: 'Customer Sentiment & Approval Pipeline', description: 'Analyzes sentiment via LLM, fetches user data, evaluates branch, pauses for manager approval, saves result.', created_by: SEED_DATA.USER_ORG_A_OWNER, created_at: now, updated_at: now },
    { id: SEED_DATA.WORKFLOW_B1_ID, org_id: SEED_DATA.ORG_B_ID, name: 'Org B Isolated Workflow', description: 'Workflow belonging strictly to Organization B.', created_by: SEED_DATA.USER_ORG_B_OWNER, created_at: now, updated_at: now }
  ];
  memoryStore.workflow_steps = [
    { id: 'step-a1-1', workflow_id: SEED_DATA.WORKFLOW_A1_ID, position: 1, name: 'AI Sentiment Analysis', type: 'llm_call', config: { prompt: 'Analyze sentiment for customer input: "I am delighted with the quick turnaround and great support review!"' }, created_at: now },
    { id: 'step-a1-2', workflow_id: SEED_DATA.WORKFLOW_A1_ID, position: 2, name: 'Fetch Customer Details', type: 'http_request', config: { url: 'https://jsonplaceholder.typicode.com/todos/1', method: 'GET' }, created_at: now },
    { id: 'step-a1-3', workflow_id: SEED_DATA.WORKFLOW_A1_ID, position: 3, name: 'Evaluate Sentiment Decision', type: 'conditional_branch', config: { condition: 'contains_review' }, created_at: now },
    { id: 'step-a1-4', workflow_id: SEED_DATA.WORKFLOW_A1_ID, position: 4, name: 'Manager Approval Gate', type: 'approval_gate', config: { message: 'Approval required before saving workflow result.' }, created_at: now },
    { id: 'step-a1-5', workflow_id: SEED_DATA.WORKFLOW_A1_ID, position: 5, name: 'Persist Final Result', type: 'db_write', config: { table: 'workflow_results' }, created_at: now }
  ];
  memoryStore.workflow_triggers = [
    { id: 'trig-a1-1', workflow_id: SEED_DATA.WORKFLOW_A1_ID, type: 'manual', config: {}, enabled: true, created_at: now },
    { id: 'trig-a1-2', workflow_id: SEED_DATA.WORKFLOW_A1_ID, type: 'webhook', config: {}, enabled: true, created_at: now }
  ];
}

seedDatabaseMemory();

// DB API Interface
export const db = {
  getOrganization(id: string): Organization | undefined {
    return memoryStore.organizations.find(o => o.id === id);
  },

  getUserOrgMember(userId: string, orgId: string): OrgMember | undefined {
    return memoryStore.org_members.find(m => m.user_id === userId && m.org_id === orgId);
  },

  getUserOrgMembers(userId: string): OrgMember[] {
    return memoryStore.org_members.filter(m => m.user_id === userId);
  },

  incrementQuotaUsed(orgId: string): boolean {
    const org = memoryStore.organizations.find(o => o.id === orgId);
    if (org && org.quota_used < org.quota_allowed) {
      org.quota_used += 1;
      return true;
    }
    return false;
  },

  getWorkflowsForOrg(orgId: string): Workflow[] {
    return memoryStore.workflows.filter(w => w.org_id === orgId);
  },

  getWorkflowById(workflowId: string): Workflow | undefined {
    return memoryStore.workflows.find(w => w.id === workflowId);
  },

  createWorkflow(workflow: Workflow): Workflow {
    memoryStore.workflows.push(workflow);
    return workflow;
  },

  getWorkflowSteps(workflowId: string): WorkflowStep[] {
    return memoryStore.workflow_steps
      .filter(s => s.workflow_id === workflowId)
      .sort((a, b) => a.position - b.position);
  },

  saveWorkflowSteps(workflowId: string, steps: WorkflowStep[]): void {
    memoryStore.workflow_steps = memoryStore.workflow_steps.filter(s => s.workflow_id !== workflowId);
    memoryStore.workflow_steps.push(...steps);
  },

  getWorkflowTriggers(workflowId: string): WorkflowTrigger[] {
    return memoryStore.workflow_triggers.filter(t => t.workflow_id === workflowId);
  },

  createWorkflowRun(run: WorkflowRun): WorkflowRun {
    memoryStore.workflow_runs.push(run);
    return run;
  },

  updateWorkflowRunStatus(runId: string, status: WorkflowRun['status'], error?: string): void {
    const run = memoryStore.workflow_runs.find(r => r.id === runId);
    if (run) {
      run.status = status;
      if (status === 'completed' || status === 'failed') {
        run.completed_at = new Date().toISOString();
      }
      if (error) run.error = error;
    }
  },

  getWorkflowRun(runId: string): WorkflowRun | undefined {
    return memoryStore.workflow_runs.find(r => r.id === runId);
  },

  getRecentWorkflowRun(workflowId: string): WorkflowRun | undefined {
    return memoryStore.workflow_runs
      .filter(r => r.workflow_id === workflowId)
      .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())[0];
  },

  createStepRun(stepRun: StepRun): StepRun {
    memoryStore.step_runs.push(stepRun);
    return stepRun;
  },

  updateStepRun(stepRun: Partial<StepRun> & { id: string }): StepRun | undefined {
    const idx = memoryStore.step_runs.findIndex(sr => sr.id === stepRun.id);
    if (idx !== -1) {
      memoryStore.step_runs[idx] = { ...memoryStore.step_runs[idx], ...stepRun };
      return memoryStore.step_runs[idx];
    }
    return undefined;
  },

  getStepRun(id: string): StepRun | undefined {
    return memoryStore.step_runs.find(sr => sr.id === id);
  },

  getStepRunsForRun(workflowRunId: string): StepRun[] {
    return memoryStore.step_runs
      .filter(sr => sr.workflow_run_id === workflowRunId)
      .sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());
  },

  createWorkflowResult(result: WorkflowResult): WorkflowResult {
    memoryStore.workflow_results.push(result);
    return result;
  },

  getWorkflowResults(workflowId: string): WorkflowResult[] {
    return memoryStore.workflow_results.filter(r => r.workflow_id === workflowId);
  }
};
