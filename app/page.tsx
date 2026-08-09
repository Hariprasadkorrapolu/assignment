'use client';

import React, { useState, useEffect } from 'react';
import { SEED_DATA } from '@/lib/db';

interface UserContext {
  id: string;
  name: string;
  orgId: string;
  orgName: string;
  role: 'owner' | 'editor' | 'viewer';
}

const USERS: UserContext[] = [
  { id: SEED_DATA.USER_ORG_A_OWNER, name: 'Alex (Org A Owner)', orgId: SEED_DATA.ORG_A_ID, orgName: 'Organization A', role: 'owner' },
  { id: SEED_DATA.USER_ORG_A_EDITOR, name: 'Elena (Org A Editor)', orgId: SEED_DATA.ORG_A_ID, orgName: 'Organization A', role: 'editor' },
  { id: SEED_DATA.USER_ORG_A_VIEWER, name: 'Victor (Org A Viewer)', orgId: SEED_DATA.ORG_A_ID, orgName: 'Organization A', role: 'viewer' },
  { id: SEED_DATA.USER_ORG_B_OWNER, name: 'Blake (Org B Owner)', orgId: SEED_DATA.ORG_B_ID, orgName: 'Organization B', role: 'owner' },
];

export default function WorkflowDashboard() {
  const [currentUser, setCurrentUser] = useState<UserContext>(USERS[0]);
  const [organization, setOrganization] = useState<any>(null);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>(SEED_DATA.WORKFLOW_A1_ID);
  const [selectedWorkflow, setSelectedWorkflow] = useState<any>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [liveRunData, setLiveRunData] = useState<{ workflow_run: any; step_runs: any[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testSuiteResults, setTestSuiteResults] = useState<any>(null);
  const [runningTests, setRunningTests] = useState(false);

  // New Workflow modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfDesc, setNewWfDesc] = useState('');
  const [newWfSteps, setNewWfSteps] = useState([
    { name: 'LLM Sentiment Call', type: 'llm_call', config: { prompt: 'Analyze sentiment for customer input' } },
    { name: 'Fetch System Context', type: 'http_request', config: { url: 'https://jsonplaceholder.typicode.com/todos/1' } },
    { name: 'Evaluate Branch', type: 'conditional_branch', config: { condition: 'contains_review' } },
    { name: 'Human Approval Gate', type: 'approval_gate', config: {} },
    { name: 'Save Result DB Write', type: 'db_write', config: { table: 'workflow_results' } },
  ]);

  // Fetch Organization & Workflows via GraphQL
  const fetchData = async (targetId?: string) => {
    setErrorMsg(null);
    try {
      // 1. Fetch Org
      const orgRes = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `query GetOrg($id: String!) { organization(id: $id) { id name quota_allowed quota_used current_user_role } }`,
          variables: { id: currentUser.orgId },
        }),
      });
      const orgJson = await orgRes.json();
      setOrganization(orgJson.data?.organization || null);

      // 2. Fetch Workflows
      const wfRes = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `
            query GetWorkflows($orgId: String!) {
              workflows(orgId: $orgId) {
                id name description created_by created_at
                steps { id position name type config }
                triggers { id type enabled }
                most_recent_run { id status started_at }
              }
            }
          `,
          variables: { orgId: currentUser.orgId },
        }),
      });
      const wfJson = await wfRes.json();
      const list = wfJson.data?.workflows || [];
      setWorkflows(list);

      const activeId = targetId || selectedWorkflowId;
      if (list.length > 0) {
        const found = list.find((w: any) => w.id === activeId) || list[0];
        setSelectedWorkflowId(found.id);
        setSelectedWorkflow(found);
      } else {
        setSelectedWorkflow(null);
      }
    } catch (e: any) {
      setErrorMsg(e.message || String(e));
    }
  };

  useEffect(() => {
    fetchData();
  }, [currentUser]);

  // Fetch detail when selectedWorkflowId changes
  useEffect(() => {
    if (!selectedWorkflowId) return;
    const fetchSingleWorkflow = async () => {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `
            query GetSingle($id: String!) {
              workflow(id: $id) {
                id name description created_by created_at
                steps { id position name type config }
                triggers { id type enabled }
                most_recent_run { id status started_at }
              }
            }
          `,
          variables: { id: selectedWorkflowId },
        }),
      });
      const json = await res.json();
      setSelectedWorkflow(json.data?.workflow || null);
    };
    fetchSingleWorkflow();
  }, [selectedWorkflowId, currentUser]);

  // Live Subscription for active run
  useEffect(() => {
    if (!activeRunId) return;

    const eventSource = new EventSource(`/api/subscriptions?workflow_run_id=${activeRunId}`);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        setLiveRunData(data);
      } catch (e) {
        console.error('SSE JSON error', e);
      }
    };

    eventSource.onerror = () => {
      console.warn('SSE disconnected');
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [activeRunId]);

  // Handle Trigger Workflow Run Hasura Action
  const handleTriggerRun = async () => {
    if (!selectedWorkflowId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `mutation TriggerRun($workflow_id: String!) { triggerWorkflowRun(workflow_id: $workflow_id) { id status } }`,
          variables: { workflow_id: selectedWorkflowId },
        }),
      });
      const json = await res.json();
      if (json.errors && json.errors.length > 0) {
        throw new Error(json.errors[0].message);
      }
      const runId = json.data?.triggerWorkflowRun?.id;
      if (runId) {
        setActiveRunId(runId);
      }
      await fetchData();
    } catch (e: any) {
      setErrorMsg(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  // Handle Approve Step Hasura Action
  const handleApproveStep = async (stepRunId: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `mutation Approve($step_run_id: String!) { approveStep(step_run_id: $step_run_id) { id status } }`,
          variables: { step_run_id: stepRunId },
        }),
      });
      const json = await res.json();
      if (json.errors && json.errors.length > 0) {
        throw new Error(json.errors[0].message);
      }
      await fetchData();
    } catch (e: any) {
      setErrorMsg(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  // Handle Webhook Trigger
  const handleWebhookTrigger = async () => {
    if (!selectedWorkflowId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/webhook/${selectedWorkflowId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'external_webhook_call', timestamp: new Date().toISOString() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Webhook failed');
      if (json.workflow_run_id) {
        setActiveRunId(json.workflow_run_id);
      }
      await fetchData();
    } catch (e: any) {
      setErrorMsg(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  // Create New Workflow
  const handleCreateWorkflow = async () => {
    if (!newWfName) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-user-id': currentUser.id,
        },
        body: JSON.stringify({
          query: `
            mutation CreateWf($orgId: String!, $name: String!, $description: String!, $steps: [StepInput!]!) {
              createWorkflow(orgId: $orgId, name: $name, description: $description, steps: $steps) {
                id name
              }
            }
          `,
          variables: {
            orgId: currentUser.orgId,
            name: newWfName,
            description: newWfDesc,
            steps: newWfSteps,
          },
        }),
      });
      const json = await res.json();
      if (json.errors && json.errors.length > 0) {
        throw new Error(json.errors[0].message);
      }
      const createdWfId = json.data?.createWorkflow?.id;
      setShowCreateModal(false);
      setNewWfName('');
      setNewWfDesc('');
      if (createdWfId) {
        setSelectedWorkflowId(createdWfId);
      }
      await fetchData(createdWfId);
    } catch (e: any) {
      setErrorMsg(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  // Run 16 Automated Acceptance Tests
  const handleRunTestSuite = async () => {
    setRunningTests(true);
    try {
      const res = await fetch('/api/test-suite');
      const json = await res.json();
      setTestSuiteResults(json);
    } catch (e: any) {
      console.error('Test suite error', e);
    } finally {
      setRunningTests(false);
    }
  };

  const currentRole = organization?.current_user_role || currentUser.role;
  const canRun = currentRole === 'owner' || currentRole === 'editor';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      {/* Header & User Switcher */}
      <header className="glass-panel rounded-2xl p-6 mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-3">
            <span className="text-3xl">⚡</span>
            <h1 className="text-2xl font-bold bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              AI Agent Workflow Builder
            </h1>
          </div>
          <p className="text-slate-400 text-sm mt-1">
            Nhost Hasura Architecture • Live Subscriptions • Layered Multi-Tenant Security
          </p>
        </div>

        {/* User Context Dropdown */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
          <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2">
            <span className="text-xs text-slate-400">Authenticated User:</span>
            <select
              value={currentUser.id}
              onChange={(e) => {
                const u = USERS.find((usr) => usr.id === e.target.value);
                if (u) setCurrentUser(u);
              }}
              className="bg-slate-900 text-emerald-400 text-sm font-semibold rounded-lg px-2 py-1 outline-none border border-slate-700 cursor-pointer"
            >
              {USERS.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={handleRunTestSuite}
            disabled={runningTests}
            className="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-medium px-4 py-2.5 rounded-xl text-sm transition-all shadow-lg shadow-purple-900/30 flex items-center justify-center gap-2"
          >
            {runningTests ? 'Running Suite...' : '🧪 Run 16 Security Tests'}
          </button>
        </div>
      </header>

      {/* Organization Status & Quota Bar */}
      {organization && (
        <div className="glass-panel rounded-xl p-5 mb-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-950/80 border border-emerald-500/30 flex items-center justify-center text-2xl font-bold text-emerald-400">
              {organization.name[0]}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-white">{organization.name}</h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full font-medium uppercase tracking-wider bg-slate-800 text-emerald-400 border border-emerald-500/20">
                  Role: {currentRole}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">Org ID: {organization.id}</p>
            </div>
          </div>

          {/* Quota Bar */}
          <div className="w-full md:w-64 glass-card p-3 rounded-lg">
            <div className="flex justify-between text-xs font-medium mb-1.5">
              <span className="text-slate-300">Execution Quota</span>
              <span className="text-emerald-400 font-mono">
                {organization.quota_used} / {organization.quota_allowed}
              </span>
            </div>
            <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden border border-slate-700">
              <div
                className="bg-gradient-to-r from-emerald-500 to-teal-400 h-2 rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(100, (organization.quota_used / organization.quota_allowed) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {errorMsg && (
        <div className="mb-6 p-4 rounded-xl bg-red-950/80 border border-red-500/50 text-red-200 text-sm flex items-start justify-between">
          <div className="flex items-start gap-2">
            <span>⚠️</span>
            <div>
              <p className="font-semibold">Execution / Security Error</p>
              <p className="text-red-300 mt-0.5">{errorMsg}</p>
            </div>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Automated Test Suite Results Drawer */}
      {testSuiteResults && (
        <div className="glass-panel rounded-2xl p-6 mb-8 border border-purple-500/30">
          <div className="flex justify-between items-center mb-4">
            <div>
              <h3 className="text-lg font-bold text-purple-300 flex items-center gap-2">
                <span>🧪</span> Automated Acceptance Test Suite Results
              </h3>
              <p className="text-xs text-slate-400">
                {testSuiteResults.passed} / {testSuiteResults.total} Tests Passed
              </p>
            </div>
            <button
              onClick={() => setTestSuiteResults(null)}
              className="text-xs px-3 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              Dismiss
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-2">
            {testSuiteResults.results?.map((res: any, i: number) => (
              <div
                key={i}
                className={`p-3 rounded-xl text-xs flex items-center justify-between border ${res.status === 'PASS'
                  ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                  : 'bg-red-950/30 border-red-500/30 text-red-200'
                  }`}
              >
                <span className="font-medium truncate mr-2">{res.test}</span>
                <span
                  className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${res.status === 'PASS' ? 'bg-emerald-800/80 text-emerald-100' : 'bg-red-800/80 text-red-100'
                    }`}
                >
                  {res.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid: Workflows List & Workflow Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Workflows Selection */}
        <div className="lg:col-span-4 space-y-4">
          <div className="glass-panel rounded-2xl p-5">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-base font-semibold text-slate-200">Workflows ({workflows.length})</h2>
              {currentRole !== 'viewer' && (
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-all"
                >
                  + New Workflow
                </button>
              )}
            </div>

            <div className="space-y-3">
              {workflows.length === 0 ? (
                <p className="text-xs text-slate-500 italic p-4 text-center">No workflows found for this Organization.</p>
              ) : (
                workflows.map((wf) => (
                  <div
                    key={wf.id}
                    onClick={() => setSelectedWorkflowId(wf.id)}
                    className={`p-4 rounded-xl cursor-pointer transition-all border ${selectedWorkflowId === wf.id
                      ? 'bg-emerald-950/40 border-emerald-500/50 shadow-lg shadow-emerald-950/40'
                      : 'glass-card border-slate-800 hover:border-slate-700'
                      }`}
                  >
                    <div className="flex justify-between items-start">
                      <h3 className="font-semibold text-sm text-slate-100">{wf.name}</h3>
                      {wf.most_recent_run && (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${wf.most_recent_run.status === 'completed'
                            ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/30'
                            : wf.most_recent_run.status === 'paused'
                              ? 'bg-amber-950 text-amber-400 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-400'
                            }`}
                        >
                          {wf.most_recent_run.status}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1 line-clamp-2">{wf.description}</p>
                    <div className="flex items-center gap-3 mt-3 text-[11px] text-slate-500">
                      <span>{wf.steps?.length || 0} Steps</span>
                      <span>•</span>
                      <span>Trigger: {wf.triggers?.[0]?.type || 'manual'}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Workflow Canvas & Live Execution */}
        <div className="lg:col-span-8 space-y-6">
          {selectedWorkflow ? (
            <>
              {/* Active Workflow Header */}
              <div className="glass-panel rounded-2xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                      <span>🤖</span> {selectedWorkflow.name}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">{selectedWorkflow.description}</p>
                  </div>

                  {/* Actions Bar */}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleWebhookTrigger}
                      disabled={loading}
                      className="bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold px-3 py-2.5 rounded-xl border border-slate-700 transition-all flex items-center gap-1.5"
                      title="Trigger via Webhook API"
                    >
                      <span>🌐</span> Webhook Trigger
                    </button>

                    <button
                      onClick={handleTriggerRun}
                      disabled={!canRun || loading}
                      className={`text-xs font-semibold px-5 py-2.5 rounded-xl transition-all shadow-lg flex items-center gap-2 ${canRun
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold shadow-emerald-950/50'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                        }`}
                    >
                      <span>▶</span> {loading ? 'Running...' : 'Run Workflow'}
                    </button>
                  </div>
                </div>

                {!canRun && (
                  <p className="text-[11px] text-amber-400/80 mt-3 flex items-center gap-1">
                    <span>🔒</span> Viewer role is restricted from triggering workflow runs.
                  </p>
                )}
              </div>

              {/* Workflow Ordered Steps Studio */}
              <div className="glass-panel rounded-2xl p-6">
                <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                  <span>⚙️</span> Configured Step Sequence ({selectedWorkflow.steps?.length} steps)
                </h3>

                <div className="space-y-3">
                  {selectedWorkflow.steps?.map((step: any, idx: number) => (
                    <div
                      key={step.id}
                      className="glass-card p-4 rounded-xl flex items-center justify-between border border-slate-800"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 font-mono text-xs font-bold flex items-center justify-center border border-slate-700">
                          {step.position}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold text-white">{step.name}</h4>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-900 text-emerald-400 font-mono border border-slate-800">
                              {step.type}
                            </span>
                          </div>
                          {step.config && Object.keys(step.config).length > 0 && (
                            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                              config: {JSON.stringify(step.config).slice(0, 70)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Subscription Execution Tracker */}
              {activeRunId && (
                <div className="glass-panel rounded-2xl p-6 border border-emerald-500/30">
                  <div className="flex justify-between items-center mb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse-subtle" />
                        <h3 className="text-base font-bold text-white">Live Execution Monitor</h3>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        GraphQL Subscription stream active for Run: <span className="font-mono text-slate-300">{activeRunId}</span>
                      </p>
                    </div>

                    {liveRunData?.workflow_run && (
                      <span
                        className={`text-xs font-bold px-3 py-1 rounded-full uppercase ${liveRunData.workflow_run.status === 'completed'
                          ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/40'
                          : liveRunData.workflow_run.status === 'paused'
                            ? 'bg-amber-950 text-amber-400 border border-amber-500/40 animate-pulse-subtle'
                            : 'bg-slate-800 text-slate-300'
                          }`}
                      >
                        {liveRunData.workflow_run.status}
                      </span>
                    )}
                  </div>

                  {/* Paused Approval Banner */}
                  {liveRunData?.workflow_run?.status === 'paused' && (
                    <div className="mb-6 p-4 rounded-xl bg-amber-950/70 border border-amber-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">🔐</span>
                        <div>
                          <p className="font-bold text-amber-200 text-sm">Workflow Paused — Human Approval Required</p>
                          <p className="text-xs text-amber-300/80">
                            Execution paused at Manager Approval Gate. Authorizing owner/editor role required to resume.
                          </p>
                        </div>
                      </div>

                      {canRun ? (
                        <button
                          onClick={() => {
                            const pausedStep = liveRunData.step_runs?.find((sr: any) => sr.status === 'paused');
                            if (pausedStep) handleApproveStep(pausedStep.id);
                          }}
                          disabled={loading}
                          className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-xl transition-all shadow-lg shadow-amber-950/50 whitespace-nowrap"
                        >
                          [ Approve & Resume ]
                        </button>
                      ) : (
                        <span className="text-xs text-amber-400 italic">Viewer cannot approve</span>
                      )}
                    </div>
                  )}

                  {/* Step Runs Live Status List */}
                  <div className="space-y-3">
                    {liveRunData?.step_runs?.map((sr: any) => (
                      <div
                        key={sr.id}
                        className={`p-4 rounded-xl border transition-all ${sr.status === 'completed'
                          ? 'bg-emerald-950/20 border-emerald-500/30'
                          : sr.status === 'paused'
                            ? 'bg-amber-950/30 border-amber-500/40'
                            : sr.status === 'running'
                              ? 'bg-slate-900 border-slate-700 animate-pulse-subtle'
                              : 'bg-slate-900/50 border-slate-800 text-slate-500'
                          }`}
                      >
                        <div className="flex justify-between items-start">
                          <div className="flex items-center gap-3">
                            <span className="text-base">
                              {sr.step_type === 'llm_call'
                                ? '🤖'
                                : sr.step_type === 'http_request'
                                  ? '🌐'
                                  : sr.step_type === 'conditional_branch'
                                    ? '🔀'
                                    : sr.step_type === 'approval_gate'
                                      ? '🔐'
                                      : '💾'}
                            </span>
                            <div>
                              <h4 className="text-sm font-semibold text-white">{sr.step_name}</h4>
                              <p className="text-[11px] text-slate-400 font-mono">
                                attempts: {sr.attempt_count || 1}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`text-xs font-semibold px-2.5 py-1 rounded-lg ${sr.status === 'completed'
                              ? 'bg-emerald-900/60 text-emerald-300'
                              : sr.status === 'paused'
                                ? 'bg-amber-900/60 text-amber-300'
                                : sr.status === 'running'
                                  ? 'bg-cyan-900/60 text-cyan-300'
                                  : 'bg-slate-800 text-slate-500'
                              }`}
                          >
                            {sr.status === 'completed'
                              ? '✓ Completed'
                              : sr.status === 'paused'
                                ? '⏸ Awaiting Approval'
                                : sr.status}
                          </span>
                        </div>

                        {/* Step Output Preview */}
                        {sr.output && (
                          <div className="mt-3 p-2.5 bg-slate-950/80 rounded-lg text-xs font-mono text-emerald-300 border border-slate-800 overflow-x-auto max-h-32">
                            <pre>{JSON.stringify(sr.output, null, 2)}</pre>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="glass-panel rounded-2xl p-12 text-center text-slate-400">
              Select a workflow to inspect or run.
            </div>
          )}
        </div>
      </div>

      {/* Create Workflow Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="glass-panel rounded-2xl p-6 w-full max-w-lg border border-slate-700">
            <h3 className="text-lg font-bold text-white mb-4">Create New Workflow</h3>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Workflow Name</label>
                <input
                  type="text"
                  value={newWfName}
                  onChange={(e) => setNewWfName(e.target.value)}
                  placeholder="e.g. Lead Enrichment Pipeline"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Description</label>
                <textarea
                  value={newWfDesc}
                  onChange={(e) => setNewWfDesc(e.target.value)}
                  placeholder="Describe workflow purpose..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-2">Workflow Steps Sequence</label>
                <div className="space-y-2">
                  {newWfSteps.map((s, idx) => (
                    <div key={idx} className="glass-card p-2.5 rounded-lg flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">{idx + 1}. {s.name}</span>
                      <span className="font-mono text-emerald-400">{s.type}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateWorkflow}
                disabled={loading || !newWfName}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-all disabled:opacity-50"
              >
                {loading ? 'Creating Workflow...' : 'Create Workflow'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
