import {
  Bell,
  Download,
  Link2,
  Plus,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as api from "../api/tauri";
import { useRepoStore } from "../stores/useRepoStore";
import {
  applyWorkspaceImportBundle,
  buildWorkspaceExportBundle,
  loadBackgroundFetchEnabled,
  loadIssueLinkRules,
  saveBackgroundFetchEnabled,
  saveIssueLinkRules,
  type IssueLinkRule,
  type WorkspaceExportBundle,
} from "../utils/issueLinks";

interface WorkspaceSyncModalProps {
  open: boolean;
  onClose: () => void;
}

export function WorkspaceSyncModal({
  open,
  onClose,
}: WorkspaceSyncModalProps) {
  const { pushToast, reloadFromStorage } = useRepoStore();

  const [rules, setRules] = useState<IssueLinkRule[]>([]);
  const [bgFetch, setBgFetch] = useState(false);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    if (open) {
      setRules(loadIssueLinkRules());
      setBgFetch(loadBackgroundFetchEnabled());
      setImportText("");
    }
  }, [open]);

  if (!open) return null;

  const handleSavePrefs = () => {
    saveIssueLinkRules(rules);
    saveBackgroundFetchEnabled(bgFetch);
    pushToast("success", "已保存 Issue 单号链接与后台提醒偏好");
  };

  const handleExport = async () => {
    const bundle = buildWorkspaceExportBundle();
    const text = JSON.stringify(bundle, null, 2);
    void navigator.clipboard?.writeText(text);
    try {
      const savedPath = await api.saveTextFileWithDialog(
        `gbs-workspace-config-${new Date().toISOString().slice(0, 10)}.json`,
        "JSON 配置",
        ["json"],
        text,
        "application/json;charset=utf-8"
      );
      if (savedPath) {
        pushToast("success", `已导出脱敏配置（并已复制）：${savedPath}`);
      }
    } catch (err) {
      pushToast("error", `导出配置失败：${String(err)}`);
    }
  };

  const handleImport = () => {
    if (!importText.trim()) return;
    try {
      const parsed = JSON.parse(importText) as Partial<WorkspaceExportBundle>;
      applyWorkspaceImportBundle(parsed);
      reloadFromStorage();
      setRules(loadIssueLinkRules());
      setBgFetch(loadBackgroundFetchEnabled());
      setImportText("");
      pushToast(
        "success",
        "已导入工作区配置（仓库分组、发布单、作者别名、工作流宏、Issue 规则已生效）"
      );
    } catch (err) {
      pushToast("error", `导入配置 JSON 解析失败: ${String(err)}`);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-cyan-400" />
              <span>Issue 链接规则、后台提醒 & 配置导入导出</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              配置提交信息中的需求/缺陷单号跳转链接、后台同步提醒，并支持一键导出脱敏配置方便团队或换机同步。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-auto flex-1 space-y-5 text-xs">
          {/* 后台静默 Fetch 提醒 */}
          <section className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-4 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-cyan-400" />
                <span>后台定时远端检查提醒（每 15 分钟）</span>
              </div>
              <p className="text-[11px] text-slate-400">
                开启后将每隔 15 分钟静默同步当前仓库远端引用（Fetch），当检测到远端有新提交或分支更新时在右下角提示。
              </p>
            </div>
            <label className="flex items-center gap-2 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={bgFetch}
                onChange={(e) => setBgFetch(e.target.checked)}
                className="accent-cyan-500"
              />
              <span className="text-slate-200">{bgFetch ? "已开启" : "已关闭"}</span>
            </label>
          </section>

          {/* Issue 单号超链接 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>Commit 信息单号超链接规则</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setRules((prev) => [
                    ...prev,
                    {
                      id: `rule-${Date.now()}`,
                      label: "JIRA / 禅道单号",
                      pattern: "([A-Z]+-\\d+)",
                      urlTemplate: "https://jira.example.com/browse/{1}",
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-[11px] text-cyan-300 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>新增规则</span>
              </button>
            </div>

            <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#151B26]">
              {rules.map((r, idx) => (
                <div key={r.id} className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={r.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRules((p) =>
                          p.map((x, i) => (i === idx ? { ...x, label: val } : x))
                        );
                      }}
                      className="rounded bg-[#0F141D] border border-[#243044] px-2 py-1 text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRules((p) => p.filter((_, i) => i !== idx))
                      }
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={r.pattern}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRules((p) =>
                          p.map((x, i) => (i === idx ? { ...x, pattern: val } : x))
                        );
                      }}
                      placeholder="正则，如 #(\d+) 或 ([A-Z]+-\d+)"
                      className="rounded bg-[#0F141D] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-amber-300"
                    />
                    <input
                      type="text"
                      value={r.urlTemplate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRules((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, urlTemplate: val } : x
                          )
                        );
                      }}
                      placeholder="链接模板（留空自动匹配当前 GitHub/GitLab）"
                      className="rounded bg-[#0F141D] border border-[#243044] px-2 py-1 font-mono-code text-[11px] text-cyan-300"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSavePrefs}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
              >
                保存规则与提醒设置
              </button>
            </div>
          </section>

          {/* 团队配置导入导出 */}
          <section className="rounded-xl border border-[#1E2636] bg-[#0F141D] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-200">
                  工作区配置导出 / 导入（不含 Token 凭据）
                </div>
                <div className="text-[11px] text-slate-400">
                  包含仓库列表、分组、工作流宏、Issue 单号规则，方便一键迁移到新电脑。
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#263147] text-cyan-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出配置 JSON</span>
              </button>
            </div>

            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="在此粘贴导入的 gbs-workspace-config JSON 内容..."
              className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] p-2.5 font-mono-code text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={handleImport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-200 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>确认导入并应用</span>
              </button>
            </div>
          </section>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
