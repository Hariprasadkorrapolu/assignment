import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { executeWorkflow } from '@/lib/workflowRunner';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ workflow_id: string }> }
) {
  try {
    const { workflow_id } = await params;
    const body = await req.json().catch(() => ({}));

    // Verify workflow exists
    const workflow = db.getWorkflowById(workflow_id);
    if (!workflow) {
      return NextResponse.json({ error: 'Workflow not found' }, { status: 404 });
    }

    // Verify webhook trigger enabled for workflow
    const triggers = db.getWorkflowTriggers(workflow_id);
    const webhookTrig = triggers.find(t => t.type === 'webhook' && t.enabled);
    if (!webhookTrig) {
      return NextResponse.json(
        { error: 'Webhook trigger is not enabled for this workflow' },
        { status: 403 }
      );
    }

    // Find organization owner or editor to execute under
    const members = db.getUserOrgMember(workflow.created_by, workflow.org_id);
    const execUserId = members ? members.user_id : workflow.created_by;

    // Trigger workflow run via execution engine
    const result = await executeWorkflow(workflow_id, {
      userId: execUserId,
      triggerType: 'webhook',
    });

    return NextResponse.json({
      message: 'Workflow triggered via Webhook successfully',
      workflow_id,
      workflow_run_id: result.runId,
      status: result.status,
      received_payload: body,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || String(error) }, { status: 400 });
  }
}
