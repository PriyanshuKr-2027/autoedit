import React, { useState, useEffect } from 'react';
import { EditPlan, EditStep } from '../store/agentStore';
import { Wand2, CheckCircle2, XCircle, Play, Check } from 'lucide-react';
import { useMediaStore } from '../store/mediaStore';
import { useProjectStore } from '../store/projectStore';
import { useLayoutStore } from '../store/layoutStore';
import { toast } from 'sonner';

interface PlanReviewCardProps {
  plan: EditPlan;
}

export const PlanReviewCard: React.FC<PlanReviewCardProps> = ({ plan }) => {
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<'pending' | 'approved' | 'discarded'>('pending');
  const [executionProgress, setExecutionProgress] = useState<string>('');
  const [mcpAgent, setMcpAgent] = useState<any>(null);

  const addToast = useLayoutStore((s) => s.addToast);

  useEffect(() => {
    if (!window.api) return;
    window.api.mcpGetConnectionStatus().then(setMcpAgent);
    return window.api.onMcpConnectionChange(setMcpAgent);
  }, []);

  useEffect(() => {
    if (plan?.steps) {
      const initial: Record<string, boolean> = {};
      plan.steps.forEach((step) => {
        initial[step.id] = true;
      });
      setCheckedSteps(initial);
    }
    setStatus('pending');
    setExecutionProgress('');
  }, [plan]);

  const handleToggle = (stepId: string) => {
    if (status !== 'pending') return;
    setCheckedSteps((prev) => ({
      ...prev,
      [stepId]: !prev[stepId],
    }));
  };

  const handleApprove = async () => {
    if (status !== 'pending') return;
    
    const assets = useMediaStore.getState().assets;
    const activeVideoAsset = assets.find((a) => a.mediaType === 'video');
    const videoPath = activeVideoAsset?.path;
    if (!videoPath) {
      console.error('No active video asset found to run plan on.');
      return;
    }
    
    const manifest = useProjectStore.getState().buildManifest();

    // Map checked states back to actions
    const selectedActions = plan.steps.map((step) => ({
      ...step.actionData,
      enabled: !!checkedSteps[step.id]
    }));

    const planToExecute = {
      actions: selectedActions,
      generatedAt: new Date(),
      context: plan.rawPlan?.context || {}
    };

    setStatus('approved');
    setExecutionProgress('Initializing execution...');

    const cleanupProgress = window.api.onJobProgress((data) => {
      if (data.jobId === 'director-execute') {
        setExecutionProgress(`${data.stage} (${data.percent}%)`);
      }
    });

    try {
      if (window.api && typeof window.api.directorExecutePlan === 'function') {
        await window.api.directorExecutePlan({
          plan: planToExecute,
          videoPath,
          manifest
        });
      } else {
        console.warn('window.api.directorExecutePlan is not available. Plan:', planToExecute);
      }
      setExecutionProgress('Done');
    } catch (error: any) {
      console.error('Failed to execute plan:', error);
      setExecutionProgress(`Error: ${error.message || String(error)}`);
      toast.error(`Plan execution failed: ${error.message || String(error)}`);
    } finally {
      cleanupProgress();
    }
  };

  const handleDiscard = () => {
    if (status !== 'pending') return;
    setStatus('discarded');
  };

  const getBadgeStyle = (type: string) => {
    switch (type) {
      case 'CUT':
        return 'bg-red-900 text-red-200';
      case 'ADD_BROLL':
        return 'bg-indigo-900 text-indigo-200';
      case 'ADD_CAPTION':
        return 'bg-emerald-900 text-emerald-200';
      case 'ADD_ZOOM':
        return 'bg-amber-900 text-amber-200';
      case 'ADD_MUSIC':
        return 'bg-purple-900 text-purple-200';
      case 'ADD_SFX':
        return 'bg-cyan-900 text-cyan-200';
      case 'DENOISE':
        return 'bg-zinc-700 text-zinc-200';
      case 'REMOVE_SILENCE':
        return 'bg-orange-900 text-orange-200';
      case 'ADD_TRANSITION':
        return 'bg-pink-900 text-pink-200';
      case 'ADD_VOICEOVER':
        return 'bg-blue-900 text-blue-200';
      default:
        return 'bg-zinc-800 text-zinc-300';
    }
  };

  const isAntigravity = mcpAgent && mcpAgent.name?.toLowerCase().includes('antigravity');

  return (
    <div className="border border-zinc-700 bg-zinc-900/40 rounded-xl p-3.5 my-3 flex flex-col gap-3 backdrop-blur-sm shadow-lg max-w-full">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
        <div className="flex items-center gap-2">
          <Wand2 size={16} className="text-blue-500 animate-pulse" />
          <span className="text-xs font-bold text-zinc-200 tracking-wide uppercase">
            Proposed Edit Plan
          </span>
          <span className="text-[10px] bg-zinc-800 text-zinc-300 px-1.5 py-0.5 rounded font-mono font-bold">
            {plan.steps?.length || 0} steps
          </span>
        </div>
        {isAntigravity ? (
          <span className="bg-green-950/50 border border-green-800 text-green-300 px-2 py-0.5 rounded text-[10px] font-bold">
            Claude Sonnet 4.6 Thinking
          </span>
        ) : (
          <span className="bg-zinc-800 border border-zinc-700 text-zinc-400 px-2 py-0.5 rounded text-[10px] font-bold">
            Groq llama
          </span>
        )}
      </div>

      {/* Steps List */}
      <div className="flex flex-col gap-2.5 max-h-60 overflow-y-auto scrollbar-thin">
        {plan.steps.map((step) => (
          <div
            key={step.id}
            onClick={() => handleToggle(step.id)}
            className={`flex items-start gap-2.5 p-2 rounded-lg transition-all duration-150 cursor-pointer ${
              status !== 'pending'
                ? 'opacity-65 cursor-default'
                : checkedSteps[step.id]
                ? 'bg-zinc-800/40 border border-zinc-700/50 hover:bg-zinc-800/60'
                : 'bg-transparent border border-transparent hover:bg-zinc-800/20'
            }`}
          >
            <input
              type="checkbox"
              checked={!!checkedSteps[step.id]}
              disabled={status !== 'pending'}
              onChange={() => {}} // Click is handled by parent div
              className="mt-0.5 rounded border-zinc-700 bg-zinc-800 text-blue-600 focus:ring-blue-500/50 focus:ring-offset-zinc-900 h-3.5 w-3.5"
            />
            <div className="flex flex-col gap-1 flex-1 min-w-0 font-sans">
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md tracking-wider ${getBadgeStyle(step.type)}`}>
                  {step.type}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    addToast('preview coming soon', 'info');
                  }}
                  className="text-[9px] text-blue-450 hover:text-blue-300 font-semibold"
                >
                  ▶ Preview
                </button>
              </div>
              <span className="text-xs text-zinc-300 leading-normal font-sans font-medium break-words">
                {step.description}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Action Footer */}
      <div className="flex items-center justify-between border-t border-zinc-800 pt-2.5 mt-1">
        {status === 'pending' ? (
          <>
            <button
              onClick={handleDiscard}
              className="text-[11px] font-semibold text-zinc-400 hover:text-white px-3 py-1.5 rounded-lg hover:bg-zinc-800/60 transition-colors"
            >
              Discard
            </button>
            <button
              onClick={handleApprove}
              className="flex items-center gap-1.5 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-500 px-3.5 py-1.5 rounded-lg transition-all shadow-md shadow-blue-900/20 active:scale-95"
            >
              <Play size={10} fill="currentColor" />
              Approve & Run
            </button>
          </>
        ) : status === 'approved' ? (
          <div className="flex flex-col gap-1 w-full py-2 px-3 text-emerald-400 bg-emerald-500/5 border border-emerald-500/20 rounded-lg text-xs font-semibold">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={14} className="text-emerald-400" />
              <span>Plan approved & executing...</span>
            </div>
            {executionProgress && (
              <div className="text-[10px] text-zinc-450 font-mono mt-1 pl-5">
                Progress: {executionProgress}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 w-full py-1 text-zinc-400 bg-zinc-800/40 border border-zinc-700/50 rounded-lg text-xs font-semibold">
            <XCircle size={14} />
            Plan discarded
          </div>
        )}
      </div>
    </div>
  );
};
