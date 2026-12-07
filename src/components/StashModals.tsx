import { AlertTriangle, Archive, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";

export function CreateStashModal() {
  const {
    snapshot,
    createStashModalOpen,
    closeCreateStashModal,
    createStashAction,
  } = useRepoStore();

  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (createStashModalOpen) {
      setMessage("");
      setIncludeUntracked(true);
    }
  }, [createStashModalOpen]);

  if (!createStashModalOpen || !snapshot) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    await createStashAction(message.trim() || null, includeUntracked);
    setSubmitting(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Archive className="w-4 h-4 text-cyan-400" />
            <span>贮藏工作区改动 (Git Stash)</span>
          </h3>
          <button
            type="button"
            onClick={closeCreateStashModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="text-slate-300 font-medium block">
              贮藏备注（可选，当前分支{" "}
              <code className="font-mono-code text-cyan-300">
                {snapshot.currentBranch}
              </code>
              ）
            </label>
            <input
              type="text"
              autoFocus
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="例如：临时保存未完成的表单校验"
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeUntracked}
              onChange={(e) => setIncludeUntracked(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>包含未追踪的新增文件 (--include-untracked)</span>
          </label>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={closeCreateStashModal}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
          >
            {submitting ? "贮藏中..." : "立即贮藏"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function CheckoutStashPromptModal() {
  const {
    checkoutStashPrompt,
    dismissCheckoutStashPrompt,
    stashAndCheckoutAction,
  } = useRepoStore();

  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (checkoutStashPrompt) {
      setMessage(`切换至 ${checkoutStashPrompt.targetBranch} 前自动贮藏`);
      setIncludeUntracked(true);
      setRunning(false);
    }
  }, [checkoutStashPrompt]);

  if (!checkoutStashPrompt) return null;

  const handleConfirm = async () => {
    if (running) return;
    setRunning(true);
    await stashAndCheckoutAction(message, includeUntracked);
    setRunning(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#2B3750] bg-[#121721] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <h4 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <span>工作区存在未提交改动，无法直接切换分支</span>
          </h4>
          <button
            type="button"
            onClick={dismissCheckoutStashPrompt}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-300 leading-relaxed">
          <p>
            目标分支{" "}
            <code className="font-mono-code text-cyan-300">
              {checkoutStashPrompt.targetBranch}
            </code>{" "}
            会覆盖当前工作区的本地改动。是否先将当前改动存入{" "}
            <strong className="text-slate-100">Stash 贮藏区</strong>，再自动切换分支？
          </p>

          <pre className="max-h-24 overflow-auto p-2.5 rounded-lg bg-[#0B0E14] border border-[#1E2636] font-mono-code text-[10px] text-slate-400 whitespace-pre-wrap break-all">
            {checkoutStashPrompt.message}
          </pre>

          <div className="space-y-1.5 pt-1">
            <label className="text-slate-300 font-medium block">
              Stash 备注
            </label>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-1.5 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeUntracked}
              onChange={(e) => setIncludeUntracked(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>同时贮藏未追踪的新文件</span>
          </label>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={dismissCheckoutStashPrompt}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleConfirm()}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
          >
            {running ? "处理中..." : "一键 Stash 并切换"}
          </button>
        </div>
      </div>
    </div>
  );
}
