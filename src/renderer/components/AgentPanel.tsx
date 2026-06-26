import React, { useState, useRef, useEffect } from 'react';
import { useAgentStore, Message, EditPlan, EditStep } from '../store/agentStore';
import { ChatMessage } from './ChatMessage';
import { MentionPopup } from './MentionPopup';
import { useMediaStore, MediaAsset } from '../store/mediaStore';
import { useProjectStore } from '../store/projectStore';
import {
  Send,
  Plus,
  Trash2,
  History,
  Sparkles,
  MessageSquare,
  Scissors,
  Captions,
  Film,
  VolumeX,
  Music,
  Wand2,
  Clock,
  Loader2,
  AlertCircle,
  XCircle,
  X,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';

export const AgentPanel: React.FC = () => {
  const {
    mode,
    sessions,
    activeSessionId,
    isStreaming,
    setMode,
    addMessage,
    createSession,
    selectSession,
    setStreaming,
    deleteSession,
    updateActiveSessionLastMessage,
    clearMessages,
  } = useAgentStore();

  const [inputValue, setInputValue] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mcpAgent, setMcpAgent] = useState<any>(null);
  const [isCheckingKeys, setIsCheckingKeys] = useState(true);
  const [hasKeys, setHasKeys] = useState(false);
  const [lastPipelineError, setLastPipelineError] = useState<string | null>(null);

  useEffect(() => {
    if (!window.api) return;
    
    // Check initial connection status
    window.api.mcpGetConnectionStatus().then(setMcpAgent);
    
    // Subscribe to changes
    const cleanup = window.api.onMcpConnectionChange(setMcpAgent);

    // Check API keys in settings & backend environment variables
    const checkKeys = async () => {
      try {
        const hasAnyKey = await window.api.llmHasKeysConfigured();
        setHasKeys(hasAnyKey);
      } catch (err) {
        console.error('Error checking LLM keys:', err);
      } finally {
        setIsCheckingKeys(false);
      }
    };
    checkKeys();

    return cleanup;
  }, []);

  const [thinkingStage, setThinkingStage] = useState('Analyzing timeline...');

  useEffect(() => {
    if (!isStreaming) return;
    const stages = ['Analyzing timeline...', 'Reading transcript...', 'Planning edits...'];
    let idx = 0;
    const interval = setInterval(() => {
      idx = (idx + 1) % stages.length;
      setThinkingStage(stages[idx]);
    }, 1500);

    const cleanupProgress = window.api ? window.api.onJobProgress((data) => {
      if (data.stage) {
        setThinkingStage(data.stage);
      }
    }) : () => {};

    return () => {
      clearInterval(interval);
      cleanupProgress();
    };
  }, [isStreaming]);
  
  // Mention system state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIdx, setMentionStartIdx] = useState(-1);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const messages = activeSession ? activeSession.messages : [];

  // Scroll to bottom when messages or streaming status changes
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  // Autogrow textarea height
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
    }
  }, [inputValue]);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setInputValue(value);

    const selectionStart = e.target.selectionStart;
    const textBeforeCursor = value.substring(0, selectionStart);
    const lastAtIdx = textBeforeCursor.lastIndexOf('@');

    if (lastAtIdx !== -1) {
      const textBetween = textBeforeCursor.substring(lastAtIdx + 1);
      if (!textBetween.includes(' ') && !textBetween.includes('\n')) {
        setMentionQuery(textBetween);
        setMentionStartIdx(lastAtIdx);
        return;
      }
    }

    setMentionQuery(null);
  };

  const handleSelectAsset = (asset: MediaAsset) => {
    if (mentionStartIdx === -1) return;
    const textarea = textareaRef.current;
    if (!textarea) return;

    const value = inputValue;
    const beforeMention = value.substring(0, mentionStartIdx);
    const afterMention = value.substring(textarea.selectionStart);
    const insertText = `[${asset.id}:${asset.name}] `;
    const newValue = beforeMention + insertText + afterMention;

    setInputValue(newValue);
    setMentionQuery(null);
    setMentionStartIdx(-1);

    setTimeout(() => {
      textarea.focus();
      const newCursorPos = mentionStartIdx + insertText.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 10);
  };

  const runDirectorPipeline = async (userPrompt: string) => {
    // Check if agent is connected or keys are set.
    if (!mcpAgent && !hasKeys) {
      setStreaming(true);
      addMessage({
        role: 'assistant',
        content: '❌ **Connection Error**: No external agent (Antigravity IDE) is connected to ClipAI\'s MCP server, and no LLM API keys are configured. Please connect Antigravity IDE or configure your API keys in Settings to execute commands.',
      });
      setStreaming(false);
      setLastPipelineError('Agent is disconnected and no LLM API keys are configured. Please open Antigravity IDE or add keys in settings.');
      toast.error('Agent is disconnected and no LLM API keys are configured.');
      return;
    }

    const assets = useMediaStore.getState().assets;
    const activeVideoAsset = assets.find((a) => a.mediaType === 'video');
    const videoPath = activeVideoAsset?.path;

    if (!videoPath) {
      setStreaming(true);
      addMessage({
        role: 'assistant',
        content: 'No active video asset found. Please import a video first in the library tab to use the Director.',
      });
      setStreaming(false);
      return;
    }

    setLastPipelineError(null); // Clear previous errors
    setStreaming(true);
    addMessage({
      role: 'assistant',
      content: 'Initializing AI Director...',
    });

    let progressText = 'Collecting signals... (5%)';
    updateActiveSessionLastMessage(progressText);

    // Listen to job progress
    const cleanupProgress = window.api.onJobProgress((data) => {
      if (data.stage) {
        progressText = `${data.stage} (${data.percent}%)`;
        updateActiveSessionLastMessage(progressText);
      }
    });

    try {
      if (mode === 'plan') {
        // Plan Mode: Generate Plan
        const result = await window.api.directorGeneratePlan({
          videoPath,
          instruction: userPrompt,
          mode: 'full'
        });

        cleanupProgress();

        const planSteps = (result.actions || []).map((act: any, idx: number) => ({
          id: `step-${idx}-${Date.now()}`,
          type: act.action,
          description: act.rationale || `${act.action} at ${act.startTime}s`,
          enabled: true,
          actionData: act
        }));

        const finalPlan: EditPlan = {
          id: `plan-${Date.now()}`,
          steps: planSteps,
          rawPlan: result
        };

        const responseText = `I've analyzed the video timeline using 7 parallel analysis signals.\n\nHere is the proposed editing plan based on your instruction: "${userPrompt}"`;
        updateActiveSessionLastMessage(responseText, finalPlan);
      } else {
        // Edit Mode: Parse Prompt & Execute Immediately
        progressText = 'Parsing prompt...';
        updateActiveSessionLastMessage(progressText);

        const actions = await window.api.directorParsePrompt({
          promptText: userPrompt,
          videoPath
        });

        progressText = `Parsed ${actions.length} actions. Executing edit actions directly...`;
        updateActiveSessionLastMessage(progressText);

        const manifest = useProjectStore.getState().buildManifest();

        const planToExecute = {
          actions: actions,
          generatedAt: new Date(),
          context: {} as any
        };

        await window.api.directorExecutePlan({
          plan: planToExecute,
          videoPath,
          manifest
        });

        cleanupProgress();

        const responseText = `Executed ${actions.length} edit actions directly on the video timeline:
${actions.map((act: any) => `- **${act.action}**: ${act.rationale || 'No rationale'}`).join('\n')}`;
        updateActiveSessionLastMessage(responseText);
      }
    } catch (err: any) {
      console.error(err);
      cleanupProgress();
      
      const isAborted = err.message === 'Aborted' || err.message?.includes('abort') || err.message?.includes('cancel');
      if (isAborted) {
        updateActiveSessionLastMessage('Command execution cancelled by user.');
        toast.info('Command cancelled.');
      } else {
        updateActiveSessionLastMessage(`Failed to run Director pipeline: ${err.message || String(err)}`);
        setLastPipelineError(err.message || String(err));
        toast.error(`Director pipeline failed: ${err.message || String(err)}`);
      }
    } finally {
      setStreaming(false);
    }
  };

  const handleSend = () => {
    if (!inputValue.trim() || isStreaming) return;

    const textToSend = inputValue;
    setInputValue('');
    setMentionQuery(null);
    setMentionStartIdx(-1);

    addMessage({
      role: 'user',
      content: textToSend,
    });

    runDirectorPipeline(textToSend);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null) return; // Let MentionPopup handle keys if popup is open
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const quickActions = [
    { label: '+ B-Roll', text: 'Find and add relevant B-roll for the current scene' },
    { label: '+ Music', text: 'Add background music that matches the mood of this video' },
    { label: '+ SFX', text: 'Add a sound effect for the transition or action in this scene' },
    { label: '+ Caption', text: 'Sync and generate captions for the audio in this clip' },
    { label: '+ Motion Graphic', text: 'Insert a motion graphic lower third template' },
    { label: '+ Voiceover', text: 'Generate a voiceover narrating the current visual context' },
  ];

  const handleQuickActionClick = (text: string) => {
    setInputValue(text);
    textareaRef.current?.focus();
  };

  const handleStarterPromptClick = (prompt: string) => {
    setInputValue(prompt);
    textareaRef.current?.focus();
  };  const handleCancel = async () => {
    try {
      if (window.api && window.api.agentCancelCommand) {
        await window.api.agentCancelCommand();
        toast.success("Command execution cancelled");
      }
    } catch (e: any) {
      console.error("Cancel failed:", e);
      toast.error("Failed to cancel command");
    }
  };

  const isAntigravity = mcpAgent && mcpAgent.name?.toLowerCase().includes('antigravity');

  const getStarterIcon = (prompt: string) => {
    const p = prompt.toLowerCase();
    if (p.includes('auto-edit')) return <Scissors size={14} className="text-rose-400" />;
    if (p.includes('caption') || p.includes('captions')) return <Captions size={14} className="text-emerald-400" />;
    if (p.includes('b-roll')) return <Film size={14} className="text-sky-400" />;
    if (p.includes('motion')) return <Sparkles size={14} className="text-purple-400" />;
    if (p.includes('cinematic')) return <Sparkles size={14} className="text-amber-400" />;
    if (p.includes('music') || p.includes('track') || p.includes('background')) return <Music size={14} className="text-indigo-400" />;
    if (p.includes('silence') || p.includes('silences')) return <VolumeX size={14} className="text-zinc-400" />;
    if (p.includes('transition') || p.includes('transitions')) return <Wand2 size={14} className="text-pink-400" />;
    if (p.includes('speed') || p.includes('ramp')) return <Clock size={14} className="text-cyan-400" />;
    return <Sparkles size={14} className="text-blue-400" />;
  };

  const starterPrompts = isAntigravity
    ? [
        'Auto-edit this video',
        'Generate B-roll for this scene',
        'Add a motion graphic lower third',
        'Sync captions with effects',
        'Make this cinematic',
        'Generate a background track',
      ]
    : [
        'Auto-edit this video',
        'Add captions',
        'Find B-roll for this scene',
        'Remove silences',
        'Add transitions',
        'Speed ramp this clip',
      ];

  return (
    <div className="flex flex-col h-full bg-zinc-900 border-l border-zinc-800 text-zinc-100 relative select-none">
      
      {/* Top Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-zinc-950 border-b border-zinc-850 h-10 shrink-0">
        <div className="flex items-center gap-1.5">
          <Sparkles size={14} className="text-blue-500" />
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            ClipAI Agent
          </span>
        </div>
        <div className="flex items-center gap-2">
          {mcpAgent ? (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[9px] font-bold leading-none select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
              <span>Antigravity (Claude)</span>
            </div>
          ) : hasKeys ? (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[9px] font-bold leading-none select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              <span>Built-in (LLM API)</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-500/10 text-rose-455 border border-rose-500/20 text-[9px] font-bold leading-none select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
              <span>Disconnected</span>
            </div>
          )}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className={`p-1 rounded hover:bg-zinc-800 transition-colors ${
              sidebarOpen ? 'text-blue-400' : 'text-zinc-500'
            }`}
            title="Toggle Sessions History"
          >
            <History size={14} />
          </button>
        </div>
      </div>

      {/* Mode Toggle (Plan/Edit Switcher) */}
      <div className="bg-zinc-950 px-3 py-2 border-b border-zinc-850 flex flex-col gap-1.5 shrink-0">
        <div className="flex bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
          <button
            onClick={() => setMode('plan')}
            className={`flex-1 text-center py-1.5 text-xs font-bold rounded-md transition-all duration-150 ${
              mode === 'plan'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Plan Mode
          </button>
          <button
            onClick={() => setMode('edit')}
            className={`flex-1 text-center py-1.5 text-xs font-bold rounded-md transition-all duration-150 ${
              mode === 'edit'
                ? 'bg-emerald-600 text-white shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Edit Mode
          </button>
        </div>
        <span className="text-[10px] text-zinc-500 text-center font-medium leading-tight">
          {mode === 'plan'
            ? '🤖 Agent proposes edit plans. You review, edit steps, and execute.'
            : '⚡ Agent parses commands and directly updates the timeline.'}
        </span>
      </div>

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        
        {/* Collapsible Session Sidebar */}
        <div
          className={`border-r border-zinc-850 bg-zinc-950/20 flex flex-col shrink-0 overflow-hidden transition-all duration-350 ${
            sidebarOpen ? 'w-[160px]' : 'w-0'
          }`}
        >
          <div className="p-2 border-b border-zinc-850 flex items-center justify-between shrink-0">
            <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
              Sessions
            </span>
            <button
              onClick={() => createSession()}
              className="p-1 text-zinc-400 hover:text-white rounded hover:bg-zinc-800 transition-colors"
              title="New Session"
            >
              <Plus size={12} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1 scrollbar-thin select-none">
            {sessions.map((session) => (
              <div
                key={session.id}
                onClick={() => selectSession(session.id)}
                className={`group flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-all duration-150 ${
                  session.id === activeSession.id
                    ? 'bg-zinc-800 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
                }`}
              >
                <span className="truncate flex-1 pr-1 font-sans">{session.name}</span>
                {sessions.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(session.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 text-zinc-500 hover:text-rose-400 hover:bg-zinc-700/50 rounded transition-all"
                    title="Delete Session"
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Messaging Area */}
        <div className="flex-1 flex flex-col overflow-hidden min-h-0 bg-zinc-900/30">
          
          {/* Connection Error Banner */}
          {!mcpAgent && !hasKeys && !isCheckingKeys && (
            <div className="m-3 p-3 rounded-xl bg-rose-950/20 border border-rose-900/45 text-rose-200 text-xs flex flex-col gap-2 font-sans shadow-md shrink-0">
              <div className="flex items-center gap-2 font-bold text-rose-300">
                <AlertTriangle size={15} className="text-rose-455" />
                <span>Agent Panel Offline</span>
              </div>
              <p className="text-[10px] text-rose-350/95 leading-normal">
                No external agent (Antigravity IDE) is connected to ClipAI's MCP server, and no LLM API keys are configured. Open your IDE or add keys in settings to use the agent.
              </p>
            </div>
          )}

          {/* Thinking & Progress Status with Cancel button */}
          {isStreaming && (
            <div className="m-3 bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-2 shadow-lg animate-fade-in font-sans shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                  <span className="text-xs font-bold text-zinc-200">
                    {mcpAgent ? 'Antigravity' : 'Built-in Agent'} thinking...
                  </span>
                </div>
                <button
                  onClick={handleCancel}
                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded text-[10px] font-bold transition-all flex items-center gap-1 shadow-md shadow-rose-900/20"
                >
                  <XCircle size={11} />
                  Cancel Command
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="text-[10px] text-zinc-400 font-medium">
                  Current stage: <code className="text-blue-400 font-mono bg-blue-950/30 px-1 py-0.5 rounded border border-blue-900/20">{thinkingStage}</code>
                </div>
                <div className="w-full bg-zinc-900 rounded-full h-1 overflow-hidden">
                  <div className="bg-blue-600 h-full rounded-full animate-[shimmer_1.5s_infinite_linear] bg-gradient-to-r from-blue-600 via-sky-400 to-blue-600 bg-[length:200%_auto] w-full" />
                </div>
              </div>
            </div>
          )}

          {/* Pipeline Error Banner */}
          {lastPipelineError && (
            <div className="m-3 bg-rose-950/20 border border-rose-900/40 rounded-xl p-3 flex flex-col gap-2 shadow-md text-left font-sans shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-rose-300 text-xs">
                  <AlertCircle size={14} className="text-rose-455" />
                  <span>Command Failed</span>
                </div>
                <button
                  onClick={() => setLastPipelineError(null)}
                  className="text-zinc-500 hover:text-white transition-colors"
                >
                  <X size={13} />
                </button>
              </div>
              <p className="text-[10px] text-rose-350/90 leading-normal font-sans">
                {lastPipelineError}
              </p>
              <div className="flex gap-2 mt-1">
                <button
                  onClick={() => {
                    const prevMessages = activeSession?.messages || [];
                    const lastUserMsg = [...prevMessages].reverse().find(m => m.role === 'user');
                    if (lastUserMsg) {
                      setInputValue(lastUserMsg.content);
                      setLastPipelineError(null);
                      textareaRef.current?.focus();
                    }
                  }}
                  className="px-2.5 py-1 bg-rose-900/20 hover:bg-rose-900/45 text-rose-350 hover:text-rose-200 border border-rose-805/40 rounded text-[9px] font-bold transition-all"
                >
                  Retry Command
                </button>
                <button
                  onClick={() => setLastPipelineError(null)}
                  className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-350 hover:text-white rounded text-[9px] font-bold transition-all"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          
          {/* Scrollable Message History */}
          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-4 scrollbar-thin">
            {messages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none">
                <div className="h-10 w-10 bg-zinc-800/80 rounded-xl border border-zinc-700/50 flex items-center justify-center mb-3">
                  <MessageSquare size={18} className="text-blue-500 animate-pulse" />
                </div>
                <h3 className="text-xs font-bold text-zinc-300">Start an AI Editing Session</h3>
                <p className="text-[10px] text-zinc-500 max-w-xs mt-1 leading-normal font-medium">
                  Ask ClipAI to transcribe, trim audio silence, or insert stock clips automatically.
                </p>

                {/* Starter Prompts Grid */}
                <div className="grid grid-cols-2 gap-2 mt-6 w-full max-w-xs">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => handleStarterPromptClick(prompt)}
                      className="flex flex-col items-start gap-1.5 p-2.5 rounded-xl bg-zinc-950/40 border border-zinc-800 hover:border-zinc-700/80 hover:bg-zinc-800/40 text-left transition-all duration-200 group active:scale-[0.98]"
                    >
                      {getStarterIcon(prompt)}
                      <span className="text-[10px] font-bold text-zinc-400 group-hover:text-zinc-200 leading-snug">
                        {prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  mode={mode}
                  isLatestAssistant={!msg.plan && idx === messages.length - 1 && msg.role === 'assistant'}
                  isStreaming={isStreaming}
                />
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Autocomplete & Input Field Container */}
          <div className="p-3 bg-zinc-950/60 border-t border-zinc-850 shrink-0 relative flex flex-col">
            
            {/* Mention Autocomplete Popup */}
            {mentionQuery !== null && (
              <MentionPopup
                query={mentionQuery}
                onSelect={handleSelectAsset}
                onClose={() => setMentionQuery(null)}
              />
            )}

            {/* Input Wrapper */}
            <div className="relative flex items-end bg-zinc-900 border border-zinc-750 rounded-xl focus-within:border-blue-500/80 focus-within:ring-1 focus-within:ring-blue-500/20 transition-all duration-150">
              <textarea
                ref={textareaRef}
                value={inputValue}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                placeholder="Message ClipAI or type '@' to reference a clip..."
                rows={1}
                disabled={isStreaming}
                className="w-full bg-transparent border-0 rounded-xl pl-3.5 pr-10 py-3 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-0 resize-none max-h-32 min-h-[40px] scrollbar-thin font-sans"
              />
              <button
                onClick={handleSend}
                disabled={!inputValue.trim() || isStreaming}
                className="absolute right-2 bottom-2 p-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition disabled:opacity-50 disabled:bg-zinc-800 disabled:text-zinc-600 select-none shadow-md shadow-blue-900/10 active:scale-95"
                title="Send Message"
              >
                <Send size={12} />
              </button>
            </div>
            
            {/* Quick Action Chips */}
            <div className="flex gap-1.5 overflow-x-auto scrollbar-none py-1 mt-1.5 select-none whitespace-nowrap">
              {quickActions.map((act) => (
                <button
                  key={act.label}
                  onClick={() => handleQuickActionClick(act.text)}
                  className="bg-zinc-800 hover:bg-zinc-750 text-zinc-300 rounded-full px-3 py-1 text-[10px] font-semibold transition-colors shrink-0 cursor-pointer"
                >
                  {act.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between mt-1 px-1">
              <span className="text-[9px] text-zinc-500 font-medium">
                Use <code className="font-semibold text-zinc-400 font-mono">@</code> to mention files
              </span>
              {messages.length > 0 && (
                <button
                  onClick={clearMessages}
                  className="text-[9px] text-zinc-500 hover:text-rose-400 font-semibold transition-colors"
                >
                  Clear Chat
                </button>
              )}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};
