import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useRepoStore } from "../stores/useRepoStore";

export function PlatformSettingsModal() {
  const {
    platformModalOpen,
    platformAccounts,
    matchedAccount,
    remoteIdentity,
    closePlatformModal,
    saveAccount,
    removeAccount,
  } = useRepoStore();

  const [platformType, setPlatformType] = useState<"gitlab" | "github">(
    "gitlab"
  );
  const [name, setName] = useState("");
  const [host, setHost] = useState("https://git.company.com");
  const [token, setToken] = useState("");
  const [insecureTls, setInsecureTls] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!platformModalOpen) return null;

  const handlePlatformSwitch = (next: "gitlab" | "github") => {
    setPlatformType(next);
    if (next === "github") {
      setHost("https://github.com");
      if (!name) setName("个人 GitHub");
    } else {
      setHost(remoteIdentity?.baseUrl ?? "https://git.company.com");
      if (name === "个人 GitHub") setName("公司 GitLab");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim() || saving) return;
    setSaving(true);
    const ok = await saveAccount({
      name:
        name.trim() ||
        (platformType === "github" ? "个人 GitHub" : "公司 GitLab"),
      platformType,
      host: host.trim(),
      token: token.trim(),
      insecureTls,
    });
    setSaving(false);
    if (ok) {
      setToken("");
      setName("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-[#1E2636] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-cyan-400" />
              GitLab / GitHub 平台凭据配置
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Token 加密存储于操作系统凭据管理器（Windows Credential Manager），永不明文落盘；用于自动同步 MR/PR 状态与一键创建合并请求。
            </p>
          </div>
          <button
            onClick={closePlatformModal}
            className="p-1 rounded-lg hover:bg-[#1E2636] text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-auto text-xs flex-1">
          {remoteIdentity && (
            <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] px-3.5 py-2.5 flex items-center justify-between">
              <div className="text-slate-400">
                当前仓库远端域名：
                <span className="font-mono-code text-slate-200 ml-1">
                  {remoteIdentity.host}
                </span>
                <span className="text-slate-500 ml-2">
                  ({remoteIdentity.projectPath})
                </span>
              </div>
              {matchedAccount ? (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  已匹配 {matchedAccount.username}
                </span>
              ) : (
                <span className="text-amber-300">未匹配账号</span>
              )}
            </div>
          )}

          {/* 已保存账号列表 */}
          <div className="space-y-2">
            <div className="font-medium text-slate-300">已配置的平台账号</div>
            {platformAccounts.length === 0 ? (
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 text-center text-slate-500">
                暂未配置任何远端平台 Token
              </div>
            ) : (
              <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] divide-y divide-[#161C28]">
                {platformAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            acc.platformType === "gitlab"
                              ? "bg-orange-500/15 text-orange-300 border border-orange-500/30"
                              : "bg-slate-600/25 text-slate-200 border border-slate-500/40"
                          }`}
                        >
                          {acc.platformType}
                        </span>
                        <span className="font-semibold text-slate-100">
                          {acc.name}
                        </span>
                        {acc.username && (
                          <span className="text-emerald-400">
                            @{acc.username}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-code text-[11px] text-slate-500 truncate">
                        {acc.host}
                        {acc.insecureTls ? " · 跳过自签名 TLS 校验" : ""}
                      </div>
                    </div>

                    <button
                      onClick={() => void removeAccount(acc.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                      title="删除账号与凭据"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 新增账号表单 */}
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-4 space-y-3"
          >
            <div className="font-medium text-slate-200 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span>新增并验证平台账号</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handlePlatformSwitch("gitlab")}
                className={`py-2 rounded-lg border font-medium cursor-pointer ${
                  platformType === "gitlab"
                    ? "bg-orange-500/15 border-orange-500/45 text-orange-200"
                    : "bg-[#121721] border-[#1E2636] text-slate-400"
                }`}
              >
                GitLab（含内网自建）
              </button>
              <button
                type="button"
                onClick={() => handlePlatformSwitch("github")}
                className={`py-2 rounded-lg border font-medium cursor-pointer ${
                  platformType === "github"
                    ? "bg-slate-600/25 border-slate-400/50 text-slate-100"
                    : "bg-[#121721] border-[#1E2636] text-slate-400"
                }`}
              >
                GitHub / Enterprise
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-slate-400">备注名称</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    platformType === "gitlab" ? "公司 GitLab" : "个人 GitHub"
                  }
                  className="w-full rounded-lg bg-[#121721] border border-[#243044] px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-400">实例地址</label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="https://git.company.com"
                  className="w-full rounded-lg bg-[#121721] border border-[#243044] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-slate-400">
                Personal Access Token（建议勾选 api / repo 权限）
              </label>
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={
                  platformType === "gitlab" ? "glpat-xxxxxxxx" : "ghp_ / github_pat_..."
                }
                className="w-full rounded-lg bg-[#121721] border border-[#243044] px-3 py-2 text-slate-100 font-mono-code focus:outline-none focus:border-cyan-500"
              />
            </div>

            {platformType === "gitlab" && (
              <label className="flex items-center gap-2 text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={insecureTls}
                  onChange={(e) => setInsecureTls(e.target.checked)}
                  className="accent-cyan-500"
                />
                <span>跳过自签名 HTTPS 证书校验（仅公司内网无有效证书时启用）</span>
              </label>
            )}

            <button
              type="submit"
              disabled={saving || !token.trim() || !host.trim()}
              className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{saving ? "正在校验 Token 并加密保存..." : "验证并保存账号"}</span>
            </button>
          </form>
        </div>

        <div className="px-5 py-3 border-t border-[#1E2636] bg-[#0F141D] flex justify-end">
          <button
            onClick={closePlatformModal}
            className="px-4 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-xs text-slate-200 cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
