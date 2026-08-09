import { NextRequest } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const workflowRunId = searchParams.get('workflow_run_id');

  if (!workflowRunId) {
    return new Response('Missing workflow_run_id parameter', { status: 400 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let lastHash = '';

      const sendUpdate = () => {
        const run = db.getWorkflowRun(workflowRunId);
        if (!run) return;

        const workflow = db.getWorkflowById(run.workflow_id);
        const steps = workflow ? db.getWorkflowSteps(workflow.id) : [];
        const rawStepRuns = db.getStepRunsForRun(workflowRunId);

        const enrichedStepRuns = rawStepRuns.map(sr => {
          const step = steps.find(s => s.id === sr.workflow_step_id);
          return {
            ...sr,
            step_name: step?.name || 'Step',
            step_type: step?.type || 'unknown',
            position: step?.position || 0,
          };
        });

        const payload = {
          workflow_run: run,
          step_runs: enrichedStepRuns,
        };

        const currentHash = JSON.stringify(payload);
        if (currentHash !== lastHash) {
          lastHash = currentHash;
          const data = `data: ${currentHash}\n\n`;
          controller.enqueue(encoder.encode(data));
        }
      };

      // Initial push
      sendUpdate();

      // Poll interval to send live updates every 500ms while stream is active
      const interval = setInterval(sendUpdate, 500);

      req.signal.addEventListener('abort', () => {
        clearInterval(interval);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
