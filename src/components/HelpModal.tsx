import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Info,
  Lightbulb,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import {
  HELP_CATEGORIES,
  HELP_SECTIONS,
  type HelpCallout,
  type HelpSection,
} from "../data/helpGuideData";
import { HelpDiagram } from "./HelpDiagrams";

interface HelpModalStore {
  open: boolean;
  initialSectionId: string | null;
  openGuide: (sectionId?: string | null) => void;
  closeGuide: () => void;
}

export const useHelpModalStore = create<HelpModalStore>((set) => ({
  open: false,
  initialSectionId: null,
  openGuide: (sectionId = null) =>
    set({ open: true, initialSectionId: sectionId ?? null }),
  closeGuide: () => set({ open: false, initialSectionId: null }),
}));

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  initialSectionId?: string | null;
}

function CalloutBox({ callout }: { callout: HelpCallout }) {
  const styles =
    callout.kind === "danger"
      ? {
          wrap: "border-rose-500/40 bg-rose-500/10 text-rose-200",
          Icon: ShieldAlert,
          iconCls: "text-rose-400",
        }
      : callout.kind === "warn"
      ? {
          wrap: "border-amber-500/40 bg-amber-500/10 text-amber-200",
          Icon: AlertTriangle,
          iconCls: "text-amber-400",
        }
      : callout.kind === "tip"
      ? {
          wrap: "border-emerald-500/35 bg-emerald-500/10 text-emerald-200",
          Icon: Lightbulb,
          iconCls: "text-emerald-400",
        }
      : {
          wrap: "border-cyan-500/35 bg-cyan-500/10 text-cyan-200",
          Icon: Info,
          iconCls: "text-cyan-400",
        };
  const Icon = styles.Icon;
  return (
    <div className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs ${styles.wrap}`}>
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${styles.iconCls}`} />
      <div className="space-y-0.5">
        <div className="font-semibold">{callout.title}</div>
        <p className="opacity-90 leading-relaxed">{callout.text}</p>
      </div>
    </div>
  );
}

function sectionMatchesQuery(section: HelpSection, q: string): boolean {
  if (!q) return true;
  const hay = [
    section.title,
    section.shortTitle,
    section.summary,
    ...section.keywords,
    ...(section.steps?.map((s) => `${s.title} ${s.action} ${s.tip ?? ""}`) ?? []),
    ...(section.features?.map((f) => `${f.name} ${f.location} ${f.usage}`) ?? []),
    ...(section.callouts?.map((c) => `${c.title} ${c.text}`) ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

export function HelpModal({ open, onClose, initialSectionId }: HelpModalProps) {
  const [selectedId, setSelectedId] = useState<string>("__overview__");
  const [query, setQuery] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setSelectedId(initialSectionId || "__overview__");
      setQuery("");
    }
  }, [open, initialSectionId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const trimmedQuery = query.trim().toLowerCase();
  const filteredSections = useMemo(
    () => HELP_SECTIONS.filter((s) => sectionMatchesQuery(s, trimmedQuery)),
    [trimmedQuery]
  );

  const groupedCategories = useMemo(() => {
    return HELP_CATEGORIES.map((cat) => ({
      ...cat,
      items: filteredSections.filter((s) => s.category === cat.id),
    })).filter((g) => g.items.length > 0);
  }, [filteredSections]);

  const currentIdx = useMemo(
    () => HELP_SECTIONS.findIndex((s) => s.id === selectedId),
    [selectedId]
  );
  const currentSection = currentIdx >= 0 ? HELP_SECTIONS[currentIdx] : null;
  const prevSection = currentIdx > 0 ? HELP_SECTIONS[currentIdx - 1] : null;
  const nextSection =
    currentIdx >= 0 && currentIdx < HELP_SECTIONS.length - 1
      ? HELP_SECTIONS[currentIdx + 1]
      : null;

  const jumpTo = (id: string) => {
    setSelectedId(id);
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  };

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-6xl h-[88vh] rounded-2xl border border-[#253046] bg-[#121721] shadow-2xl overflow-hidden flex flex-col">
        {/* 顶栏 */}
        <div className="px-5 py-3.5 border-b border-[#1E2636] bg-[#0F141D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                Git Branch Studio 操作手册与快速上手指南
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                图文解说 · 端到端项目操作步骤 · 全功能说明（含发布大师 & 提交统计热力图）
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#1E2636] text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
            title="关闭手册 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体双栏 */}
        <div className="flex-1 min-h-0 flex">
          {/* 左侧章节索引目录 */}
          <aside className="w-64 lg:w-72 shrink-0 border-r border-[#1E2636] bg-[#0F141D] flex flex-col">
            <div className="p-3 border-b border-[#1E2636] space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索功能 / 步骤 / 关键字..."
                  className="w-full rounded-lg bg-[#0B0E14] border border-[#243044] pl-8 pr-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <button
                type="button"
                onClick={() => jumpTo("__overview__")}
                className={`w-full px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                  selectedId === "__overview__"
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                    : "text-slate-300 hover:bg-[#161D2B] border border-transparent"
                }`}
              >
                <Compass className="w-3.5 h-3.5 text-cyan-400" />
                <span>章节总览与导航</span>
              </button>
            </div>

            <nav className="flex-1 overflow-auto p-3 space-y-3.5 text-xs">
              {groupedCategories.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-[11px]">
                  未找到包含「{query}」的章节
                </div>
              ) : (
                groupedCategories.map((cat) => (
                  <div key={cat.id} className="space-y-1">
                    <div className="px-2 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      {cat.label}
                    </div>
                    {cat.items.map((sec) => {
                      const active = selectedId === sec.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => jumpTo(sec.id)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? "bg-[#192438] text-cyan-200 border border-cyan-500/40 font-medium"
                              : "text-slate-300 hover:bg-[#161D2B] border border-transparent"
                          }`}
                        >
                          <span className="truncate">{sec.shortTitle}</span>
                          {sec.badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] shrink-0 ${
                                sec.badge === "新增"
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/35"
                                  : "bg-cyan-500/20 text-cyan-300 border border-cyan-500/35"
                              }`}
                            >
                              {sec.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </nav>
          </aside>

          {/* 右侧正文 / 总览 */}
          <main ref={contentRef} className="flex-1 min-w-0 overflow-auto p-6">
            {!currentSection ? (
              /* ========== 总览页 ========== */
              <div className="max-w-4xl mx-auto space-y-6">
                <div className="rounded-2xl border border-[#243044] bg-[#0B0E14] p-5 space-y-3">
                  <div className="text-base font-semibold text-slate-100">
                    欢迎使用 Git Branch Studio 操作手册
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    本手册按「快速起步 → 日常单仓 → 多仓与发布大师 → 提交统计热力图 → 冲突与回滚安全 → 平台集成」整理，共{" "}
                    <strong className="text-cyan-300">{HELP_SECTIONS.length}</strong>{" "}
                    个专题章节。所有章节均配备可视化流程图解、具体入口位置与分步实战指引，点击任意卡片即可直达。
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                    <span className="px-2.5 py-1 rounded-lg bg-[#121721] border border-[#1E2636] text-slate-300">
                      全局命令面板：<kbd className="font-mono-code text-cyan-300 ml-1">Ctrl + K</kbd>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#121721] border border-[#1E2636] text-slate-300">
                      关闭弹窗：<kbd className="font-mono-code text-cyan-300 ml-1">Esc</kbd>
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpTo("quickstart-workflow")}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
                    >
                      <span>从 3 分钟快速上手开始</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {groupedCategories.map((cat) => (
                  <div key={cat.id} className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                      <span className="w-1 h-3.5 rounded-full bg-cyan-400" />
                      {cat.label}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {cat.items.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => jumpTo(sec.id)}
                          className="text-left rounded-xl border border-[#1E2636] bg-[#0B0E14] hover:border-cyan-500/45 p-4 space-y-1.5 transition-colors cursor-pointer group"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100 group-hover:text-cyan-200">
                              {sec.title}
                            </span>
                            {sec.badge && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] shrink-0 ${
                                  sec.badge === "新增"
                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/35"
                                    : "bg-cyan-500/20 text-cyan-300 border border-cyan-500/35"
                                }`}
                              >
                                {sec.badge}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                            {sec.summary}
                          </p>
                          <div className="text-[10px] text-cyan-400/90 pt-0.5 flex items-center gap-1">
                            <span>查看图文说明</span>
                            <ArrowRight className="w-3 h-3" />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              /* ========== 章节正文页 ========== */
              <div className="max-w-4xl mx-auto space-y-5">
                {/* 面包屑 */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => jumpTo("__overview__")}
                      className="hover:text-cyan-300 cursor-pointer"
                    >
                      章节总览
                    </button>
                    <span>/</span>
                    <span>
                      {HELP_CATEGORIES.find((c) => c.id === currentSection.category)?.label}
                    </span>
                    <span>/</span>
                    <span className="text-slate-200">{currentSection.shortTitle}</span>
                  </div>
                  <span className="font-mono-code text-slate-500">
                    {currentIdx + 1} / {HELP_SECTIONS.length}
                  </span>
                </div>

                {/* 标题与导语 */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-100">
                      {currentSection.title}
                    </h2>
                    {currentSection.badge && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          currentSection.badge === "新增"
                            ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                            : "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                        }`}
                      >
                        {currentSection.badge}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {currentSection.summary}
                  </p>
                </div>

                {/* 图文解说示意图 */}
                {currentSection.diagram && (
                  <figure className="space-y-1.5">
                    <HelpDiagram id={currentSection.diagram} />
                    {currentSection.diagramCaption && (
                      <figcaption className="text-[11px] text-slate-500 text-center">
                        {currentSection.diagramCaption}
                      </figcaption>
                    )}
                  </figure>
                )}

                {/* 分步操作说明 */}
                {currentSection.steps && currentSection.steps.length > 0 && (
                  <section className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      操作步骤指引
                    </h4>
                    <div className="space-y-2.5">
                      {currentSection.steps.map((s) => (
                        <div
                          key={s.step}
                          className="rounded-xl border border-[#1E2636] bg-[#0B0E14] p-3.5 flex items-start gap-3"
                        >
                          <div className="w-6 h-6 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-mono-code font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                            {s.step}
                          </div>
                          <div className="space-y-1 min-w-0 flex-1 text-xs">
                            <div className="font-semibold text-slate-100">
                              {s.title}
                            </div>
                            <p className="text-slate-400 leading-relaxed">
                              {s.action}
                            </p>
                            {s.tip && (
                              <div className="text-[11px] text-emerald-300/90 pt-0.5 flex items-start gap-1.5">
                                <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{s.tip}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 功能明细说明表 */}
                {currentSection.features && currentSection.features.length > 0 && (
                  <section className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-slate-200">
                      功能清单与入口说明
                    </h4>
                    <div className="rounded-xl border border-[#1E2636] bg-[#0B0E14] overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#1E2636] bg-[#121721] text-slate-400">
                            <th className="py-2.5 px-3.5 font-medium w-44">功能项</th>
                            <th className="py-2.5 px-3.5 font-medium w-40">所在入口</th>
                            <th className="py-2.5 px-3.5 font-medium">说明与用途</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#161D2B]">
                          {currentSection.features.map((f) => (
                            <tr key={f.name} className="align-top">
                              <td className="py-2.5 px-3.5 font-semibold text-cyan-200">
                                {f.name}
                              </td>
                              <td className="py-2.5 px-3.5 text-[11px] text-slate-400">
                                {f.location}
                              </td>
                              <td className="py-2.5 px-3.5 text-slate-300 leading-relaxed">
                                {f.usage}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* 提示与避坑 */}
                {currentSection.callouts && currentSection.callouts.length > 0 && (
                  <section className="space-y-2">
                    {currentSection.callouts.map((c, i) => (
                      <CalloutBox key={i} callout={c} />
                    ))}
                  </section>
                )}

                {/* 上一章 / 下一章导航 */}
                <div className="pt-4 border-t border-[#1E2636] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {prevSection ? (
                    <button
                      type="button"
                      onClick={() => jumpTo(prevSection.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0E14] hover:bg-[#161D2B] border border-[#1E2636] text-slate-300 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
                      <span>上一章：{prevSection.shortTitle}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => jumpTo("__overview__")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B0E14] hover:bg-[#161D2B] border border-[#1E2636] text-slate-300 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5 text-cyan-400" />
                      <span>返回总览</span>
                    </button>
                  )}

                  {nextSection ? (
                    <button
                      type="button"
                      onClick={() => jumpTo(nextSection.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-medium cursor-pointer"
                    >
                      <span>下一章：{nextSection.shortTitle}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
                    >
                      阅读完毕
                    </button>
                  )}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* 底部栏 */}
        <div className="px-5 py-2.5 border-t border-[#1E2636] bg-[#0F141D] flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>
            提示：在多仓总览、单仓顶栏「?」图标及右上角「⋯」菜单均可随时打开本手册。
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1 rounded-lg bg-[#1A2232] hover:bg-[#242F45] text-slate-200 text-xs cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
