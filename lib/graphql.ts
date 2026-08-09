import { db, SEED_DATA } from './db';
import { executeWorkflow, approveStepAndResume } from './workflowRunner';
import crypto from 'crypto';

export interface GraphQLContext {
  userId: string;
}

export async function handleGraphQLQuery(
  query: string,
  variables: Record<string, any> = {},
  ctx: GraphQLContext
) {
  const normalized = query.trim().replace(/\s+/g, ' ');

  const getArg = (name: string) => {
    if (variables && variables[name] !== undefined && variables[name] !== null && String(variables[name]).trim() !== '') {
      return variables[name];
    }
    const match = query.match(new RegExp(`${name}:\\s*"(.*?)"`));
    return match ? match[1] : undefined;
  };

  // ----------------------------------------------------
  // MUTATION: triggerWorkflowRun (Hasura Action)
  // ----------------------------------------------------
  if (normalized.includes('triggerWorkflowRun')) {
    const workflowId = getArg('workflow_id') || getArg('workflowId');
    if (!workflowId) throw new Error('workflow_id is required');

    const result = await executeWorkflow(workflowId, {
      userId: ctx.userId,
      triggerType: 'manual',
    });

    return {
      data: {
        triggerWorkflowRun: {
          id: result.runId,
          status: result.status,
        },
      },
    };
  }

  // ----------------------------------------------------
  // MUTATION: approveStep (Hasura Action)
  // ----------------------------------------------------
  if (normalized.includes('approveStep')) {
    const stepRunId = getArg('step_run_id') || getArg('stepRunId');
    if (!stepRunId) throw new Error('step_run_id is required');

    const result = await approveStepAndResume(stepRunId, ctx.userId);

    return {
      data: {
        approveStep: {
          id: result.workflowRunId,
          status: result.status,
        },
      },
    };
  }

  // ----------------------------------------------------
  // MUTATION: createWorkflow
  // ----------------------------------------------------
  if (normalized.includes('createWorkflow')) {
    const orgId = getArg('orgId') || getArg('org_id');
    const name = getArg('name') || variables.name;
    const description = getArg('description') || variables.description;
    const steps = variables.steps || [
      { name: 'Default Step', type: 'llm_call', config: {} }
    ];
    if (!orgId || !name) throw new Error('orgId and name are required');

    // Layer 1 Org Security Check
    const member = db.getUserOrgMember(ctx.userId, orgId);
    if (!member) {
      throw new Error('Unauthorized: You are not a member of this organization');
    }
    if (member.role === 'viewer') {
      throw new Error('Forbidden: Viewers cannot create workflows');
    }

    // Layer 2 Step-Level Gating Check
    const restrictedTypes = ['db_write', 'notify'];
    for (const step of steps) {
      if (restrictedTypes.includes(step.type) && member.role !== 'owner') {
        throw new Error(`Forbidden: Only Organization OWNER can add restricted step type "${step.type}"`);
      }
    }

    const workflowId = crypto.randomUUID();
    const newWorkflow = db.createWorkflow({
      id: workflowId,
      org_id: orgId,
      name,
      description: description || '',
      created_by: ctx.userId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const workflowSteps = steps.map((s: any, idx: number) => ({
      id: crypto.randomUUID(),
      workflow_id: workflowId,
      position: idx + 1,
      name: s.name,
      type: s.type,
      config: s.config || {},
      created_at: new Date().toISOString(),
    }));

    db.saveWorkflowSteps(workflowId, workflowSteps);

    return {
      data: {
        createWorkflow: {
          id: newWorkflow.id,
          name: newWorkflow.name,
          description: newWorkflow.description,
          steps: db.getWorkflowSteps(newWorkflow.id),
        },
      },
    };
  }

  // ----------------------------------------------------
  // QUERY: getWorkflows (with Layer 1 Security)
  // ----------------------------------------------------
  if (normalized.includes('getWorkflows') || normalized.includes('workflows')) {
    const orgId = getArg('orgId') || getArg('org_id');

    if (orgId) {
      // Layer 1 Security Check: verify caller belongs to orgId
      const member = db.getUserOrgMember(ctx.userId, orgId);
      if (!member) {
        // Return empty list if user is not in org (prevent leakage)
        return { data: { workflows: [] } };
      }
      const rawWorkflows = db.getWorkflowsForOrg(orgId);
      const workflows = rawWorkflows.map(w => enrichWorkflow(w));
      return { data: { workflows } };
    }
  }

  // ----------------------------------------------------
  // QUERY: getWorkflow (single by ID with Layer 1 Security)
  // ----------------------------------------------------
  if (normalized.includes('getWorkflow') || normalized.includes('workflowByPk')) {
    const workflowId = getArg('id') || getArg('workflowId');
    if (workflowId) {
      const workflow = db.getWorkflowById(workflowId);
      if (!workflow) return { data: { workflow: null } };

      // Layer 1 Security Check: verify user is in workflow's organization
      const member = db.getUserOrgMember(ctx.userId, workflow.org_id);
      if (!member) {
        // Hide workflow completely from users outside the organization!
        return { data: { workflow: null } };
      }

      return { data: { workflow: enrichWorkflow(workflow) } };
    }
  }

  // ----------------------------------------------------
  // QUERY: getOrganization
  // ----------------------------------------------------
  if (normalized.includes('getOrganization') || normalized.includes('organization')) {
    const orgId = getArg('id') || getArg('orgId');
    if (orgId) {
      const member = db.getUserOrgMember(ctx.userId, orgId);
      if (!member) {
        return { data: { organization: null } };
      }
      const org = db.getOrganization(orgId);
      return {
        data: {
          organization: org ? { ...org, current_user_role: member.role } : null,
        },
      };
    }
  }

  // ----------------------------------------------------
  // QUERY: getWorkflowRun
  // ----------------------------------------------------
  if (normalized.includes('getWorkflowRun') || normalized.includes('workflowRun')) {
    const runId = getArg('id') || getArg('runId');
    if (runId) {
      const run = db.getWorkflowRun(runId);
      if (!run) return { data: { workflowRun: null } };

      const workflow = db.getWorkflowById(run.workflow_id);
      if (!workflow) return { data: { workflowRun: null } };

      // Layer 1 Security
      const member = db.getUserOrgMember(ctx.userId, workflow.org_id);
      if (!member) return { data: { workflowRun: null } };

      const stepRuns = db.getStepRunsForRun(run.id);
      const steps = db.getWorkflowSteps(workflow.id);

      const enrichedStepRuns = stepRuns.map(sr => {
        const step = steps.find(s => s.id === sr.workflow_step_id);
        return {
          ...sr,
          step_name: step?.name || 'Unknown Step',
          step_type: step?.type || 'unknown',
          position: step?.position || 0,
        };
      });

      return {
        data: {
          workflowRun: {
            ...run,
            step_runs: enrichedStepRuns,
          },
        },
      };
    }
  }

  // Fallback default response
  return {
    data: {
      workflows: db.getUserOrgMembers(ctx.userId).flatMap(m =>
        db.getWorkflowsForOrg(m.org_id).map(w => enrichWorkflow(w))
      ),
    },
  };
}

function enrichWorkflow(w: any) {
  const steps = db.getWorkflowSteps(w.id);
  const triggers = db.getWorkflowTriggers(w.id);
  const recentRun = db.getRecentWorkflowRun(w.id);
  return {
    ...w,
    steps,
    triggers,
    most_recent_run: recentRun ? { id: recentRun.id, status: recentRun.status, started_at: recentRun.started_at } : null,
  };
}
