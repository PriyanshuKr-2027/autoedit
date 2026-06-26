import React, { useState, useEffect, useRef } from 'react';
import { Cpu, Copy, Check, X, Shield, Zap, Sparkles, ChevronDown } from 'lucide-react';
import { useLayoutStore } from '../store/layoutStore';
import { toast } from 'sonner';

interface ConnectedAgentInfo {
  name: string;
  version: string;
  connectedAt: number;
  lastToolCalled?: string;
  lastToolCalledAt?: number;
}

export default function AgentConnections() {
  const [agent, setAgent] = useState<ConnectedAgentInfo | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [timeStr, setTimeStr] = useState('');
  const [toolTimeStr, setToolTimeStr] = useState('');
  
  const addToast = useLayoutStore((s) => s.addToast);
  const prevAgentRef = useRef<ConnectedAgentInfo | null>(null);
  const isInitialMount = useRef(true);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Initial fetch and subscription
  useEffect(() => {
    if (!window.api) return;
    window.api.mcpGetConnectionStatus().then((currentAgent) => {
      setAgent(currentAgent);
      prevAgentRef.current = currentAgent;
      isInitialMount.current = false;
    });

    const cleanup = window.api.onMcpConnectionChange((updatedAgent) => {
      const prev = prevAgentRef.current;
      setAgent(updatedAgent);
      prevAgentRef.current = updatedAgent;

      if (isInitialMount.current) {
        isInitialMount.current = false;
        return;
      }

      // Check transitions
      if (!prev && updatedAgent && updatedAgent.name.toLowerCase().includes('antigravity')) {
        addToast('Antigravity connected ✓ — Claude Sonnet 4.6 Thinking active', 'success');
      } else if (prev && !updatedAgent) {
        addToast('Antigravity disconnected — using built-in Groq model', 'info');
      }
    });

    return cleanup;
  }, [addToast]);

  // Click outside to close popover
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    }
    if (popoverOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [popoverOpen]);

  // Live timer for connection age and tool age
  useEffect(() => {
    if (!agent) return;

    const updateTimers = () => {
      // Connection duration
      const connSecs = Math.max(0, Math.floor((Date.now() - agent.connectedAt) / 1000));
      if (connSecs < 60) {
        setTimeStr('just now');
      } else {
        const mins = Math.floor(connSecs / 60);
        setTimeStr(`${mins} min ago`);
      }

      // Last tool called duration
      if (agent.lastToolCalled && agent.lastToolCalledAt) {
        const toolSecs = Math.max(0, Math.floor((Date.now() - agent.lastToolCalledAt) / 1000));
        if (toolSecs < 60) {
          setToolTimeStr(`${toolSecs}s ago`);
        } else {
          const toolMins = Math.floor(toolSecs / 60);
          setToolTimeStr(`${toolMins}m ago`);
        }
      }
    };

    updateTimers();
    const interval = setInterval(updateTimers, 2000);
    return () => clearInterval(interval);
  }, [agent]);

  const handleCopyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText('http://127.0.0.1:19790/mcp');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  const handleDisconnect = async () => {
    try {
      await window.api.mcpDisconnectAgent();
      setPopoverOpen(false);
    } catch (err: any) {
      console.error('Failed to disconnect agent: ', err);
      toast.error(`Failed to disconnect agent: ${err.message || err}`);
    }
  };

  const isConnected = !!agent;

  return (
    <div className="relative font-sans text-zinc-300" ref={popoverRef}>
      {/* Collapsed state trigger */}
      <button
        onClick={() => setPopoverOpen(!popoverOpen)}
        title={isConnected ? 'Antigravity connected' : 'No agent connected'}
        className={`flex items-center gap-1.5 px-3 py-1 rounded-full border transition-all duration-150 cursor-pointer ${
          isConnected
            ? 'bg-green-950/40 border-green-800 text-green-300 hover:bg-green-900/40'
            : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-750'
        }`}
      >
        <span className="relative flex h-1.5 w-1.5">
          {isConnected && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          )}
          <span
            className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
              isConnected ? 'bg-emerald-500 shadow-[0_0_4px_#10b981]' : 'bg-zinc-500'
            }`}
          />
        </span>
        <span className="text-[11px] font-semibold tracking-wide">
          {isConnected ? 'Antigravity' : 'No Agent'}
        </span>
        <ChevronDown className={`w-3 h-3 ${isConnected ? 'text-green-400' : 'text-zinc-500'}`} />
      </button>

      {/* Expanded popover */}
      {popoverOpen && (
        <div className="absolute right-0 mt-2 w-64 bg-zinc-900/95 backdrop-blur border border-zinc-800 rounded-lg p-3.5 z-50 shadow-[0_12px_32px_rgba(0,0,0,0.45)] text-left animate-in fade-in slide-in-from-top-1.5 duration-150">
          {isConnected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <span className="text-xs font-bold text-zinc-100 font-sans tracking-wide">Antigravity</span>
                </div>
                <button
                  onClick={handleDisconnect}
                  title="Disconnect Antigravity"
                  className="text-zinc-500 hover:text-rose-400 transition-colors p-1 rounded hover:bg-zinc-800/40"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1 py-1 px-2 rounded bg-zinc-950/40 border border-zinc-800/50">
                <div className="text-[10px] text-zinc-400">
                  <span className="font-semibold text-zinc-500 font-sans">Model:</span> Claude Sonnet 4.6 Thinking
                </div>
                <div className="text-[10px] text-zinc-400">
                  <span className="font-semibold text-zinc-500 font-sans">Connected:</span> {timeStr}
                </div>
                {agent.lastToolCalled && (
                  <div className="text-[10px] text-zinc-400 truncate">
                    <span className="font-semibold text-zinc-500 font-sans">Last:</span> {agent.lastToolCalled}{' '}
                    <span className="text-zinc-500 text-[9px] font-mono">({toolTimeStr})</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1 text-[10px] font-sans">
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-400" />
                    Generation:
                  </span>
                  <span className="text-emerald-400 font-bold">✓ Nano Banana Pro</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-purple-400" />
                    Reasoning:
                  </span>
                  <span className="text-emerald-400 font-bold">✓ Extended Thinking</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Shield className="w-3 h-3 text-blue-400" />
                    Code gen:
                  </span>
                  <span className="text-emerald-400 font-bold">✓ Active</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 font-sans">
              <div className="text-xs font-semibold text-zinc-400">No agent connected</div>

              <div className="space-y-2">
                <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wide">Connect Antigravity:</div>
                <div className="space-y-1 bg-zinc-950/60 p-2 rounded border border-zinc-800/80">
                  <div className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">MCP endpoint:</div>
                  <div className="text-[10px] font-mono text-zinc-300 break-all select-all">
                    http://127.0.0.1:19790/mcp
                  </div>
                </div>
                <button
                  onClick={handleCopyEndpoint}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-blue-600 hover:bg-blue-500 text-[10px] text-white font-bold transition-all cursor-pointer border-none"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy endpoint
                    </>
                  )}
                </button>
              </div>

              <div className="text-[10px] text-zinc-500 leading-normal border-t border-zinc-800 pt-2">
                In Antigravity settings:<br />
                <span className="text-zinc-400 font-medium">Add MCP server</span> → paste endpoint URL.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
