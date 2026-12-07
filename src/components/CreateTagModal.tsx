import { Tag, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";

function suggestNextSemver(latestTag?: string): string {
  if (!latestTag) return "v1.0.0";
  const m = latestTag.match(/^(v?)(\d+)\.(\d+)\.(\d+)$/i);
  if (!m) return "";
  return `${m[1]}${m[2]}.${m[3]}.${Number(m[4]) + 1}`;
}

export function CreateTagModal() {
  const {
    snapshot,
    tags,
    selectedCommitDetail,
    createTagModalOpen,
    createTagPresetTarget,
    closeCreateTagModal,
    createTagAction,
  } = useRepoStore();

  const [tagName, setTagName] = useState("");
  const [targetRef, setTargetRef] = useState("HEAD");
  const [annotated, setAnnotated] = useState(true);
  const [message, setMessage] = useState("");
  const [pushAfter, setPushAfter] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const suggested = useMemo(
    () => suggestNextSemver(tags[0]?.name),
    [tags]
  );

  useEffect(() => {
    if (createTagModalOpen && snapshot) {
      setTagName("");
      setTargetRef(
        createTagPresetTarget ??
          selectedCommitDetail?.hash ??
          snapshot.currentBranch ??
          "HEAD"
      );
      setAnnotated(true);
      setMessage("");
      setPushAfter(false);
    }
  }, [createTagModalOpen, createTagPresetTarget, selectedCommitDetail, snapshot]);

  if (!createTagModalOpen || !snapshot) return null;

  const valid =
    tagName.trim().length > 0 &&
    !/\s/.test(tagName.trim()) &&
    !tagName.trim().startsWith("-") &&
    targetRef.trim().length > 0;

  const hasRemote =
    (snapshot.remotes?.length ?? 0) > 0 || Boolean(snapshot.remoteUrl);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    await createTagAction(
      tagName.trim(),
      targetRef.trim(),
      annotated,
      annotated ? message.trim() || null : null,
      hasRemote && pushAfter
    );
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
            <Tag className="w-4 h-4 text-amber-400" />
            <span>创建 Git 标签 (Tag)</span>
          </h3>
          <button
            type="button"
            onClick={closeCreateTagModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-slate-300 font-medium">标签名称</label>
              {suggested && (
                <button
                  type="button"
                  onClick={() => setTagName(suggested)}
                  className="text-[11px] font-mono-code text-cyan-300 hover:underline cursor-pointer"
                >
                  使用建议: {suggested}
                </button>
              )}
            </div>
            <input
              type="text"
              autoFocus
              value={tagName}
              onChange={(e) => setTagName(e.target.value)}
              placeholder={suggested || "v1.0.0"}
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-2 font-mono-code text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-slate-300 font-medium block">
              目标 Commit / 分支引用
            </label>
            <input
              type="text"
              value={targetRef}
              onChange={(e) => setTargetRef(e.target.value)}
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-2 font-mono-code text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={annotated}
              onChange={(e) => setAnnotated(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>创建附注标签 (-a，推荐用于正式发版记录)</span>
          </label>

          {annotated && (
            <div className="space-y-1.5">
              <label className="text-slate-300 font-medium block">
                标签说明（留空默认使用标签名）
              </label>
              <textarea
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="例如：Release v1.0.0 正式发版"
                className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>
          )}

          {hasRemote && (
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={pushAfter}
                onChange={(e) => setPushAfter(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>创建后立即推送到远端</span>
            </label>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={closeCreateTagModal}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!valid || submitting}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold cursor-pointer"
          >
            {submitting ? "创建中..." : "创建标签"}
          </button>
        </div>
      </form>
    </div>
  );
}
