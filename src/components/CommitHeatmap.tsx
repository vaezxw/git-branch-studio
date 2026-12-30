import { useState } from "react";
import type {
  HeatmapCell,
  HeatmapMetric,
  HeatmapMonthLabel,
  HeatmapPalette,
} from "../utils/commitStats";

interface CommitHeatmapProps {
  weeks: HeatmapCell[][];
  monthLabels: HeatmapMonthLabel[];
  metric: HeatmapMetric;
  palette?: HeatmapPalette;
  selectedDateKey: string | null;
  onSelectDate: (dateKey: string | null) => void;
  numstatIncluded: boolean;
}

const WEEKDAY_LABELS = ["一", "", "三", "", "五", "", "日"];

function getLevelClass(level: 0 | 1 | 2 | 3 | 4, inRange: boolean): string {
  if (!inRange) return "bg-transparent border-transparent pointer-events-none";
  return `gbs-hm-lv${level} hover:brightness-110`;
}

export function CommitHeatmap({
  weeks,
  monthLabels,
  metric,
  palette = "green",
  selectedDateKey,
  onSelectDate,
  numstatIncluded,
}: CommitHeatmapProps) {
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null);

  const monthByWeek = new Map<number, string>();
  for (const m of monthLabels) {
    monthByWeek.set(m.weekIndex, m.label);
  }

  return (
    <div className="space-y-2" data-hm-palette={palette}>
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1 min-w-max">
          {/* 月份刻度行 */}
          <div className="flex items-center gap-[3px] pl-6 text-[10px] text-slate-400 h-4">
            {weeks.map((_, wi) => (
              <div key={wi} className="w-3 shrink-0 relative">
                {monthByWeek.has(wi) && (
                  <span className="absolute left-0 top-0 whitespace-nowrap">
                    {monthByWeek.get(wi)}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* 7 行 × N 周网格 */}
          <div className="flex items-start gap-1.5">
            <div className="flex flex-col gap-[3px] text-[10px] text-slate-500 w-4 shrink-0 pt-[1px]">
              {WEEKDAY_LABELS.map((lbl, idx) => (
                <div key={idx} className="h-3 leading-3 text-right pr-0.5">
                  {lbl}
                </div>
              ))}
            </div>

            <div className="flex items-start gap-[3px]">
              {weeks.map((week, wi) => (
                <div key={wi} className="flex flex-col gap-[3px]">
                  {week.map((cell) => {
                    const isSelected = selectedDateKey === cell.dateKey;
                    const tip = cell.inRange
                      ? `${cell.dateKey} · ${cell.commits} 次提交` +
                        (numstatIncluded
                          ? ` · +${cell.additions}/-${cell.deletions} 行`
                          : "") +
                        (cell.repoCount > 0
                          ? ` · ${cell.repoCount} 个仓库`
                          : "")
                      : "";
                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        disabled={!cell.inRange}
                        title={tip}
                        onMouseEnter={() => cell.inRange && setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        onClick={() => {
                          if (!cell.inRange) return;
                          onSelectDate(isSelected ? null : cell.dateKey);
                        }}
                        className={`w-3 h-3 rounded-[3px] border transition-colors ${
                          cell.inRange ? "cursor-pointer" : ""
                        } ${getLevelClass(cell.level, cell.inRange)} ${
                          isSelected
                            ? "ring-2 ring-cyan-400 ring-offset-1 ring-offset-[#0B0E14]"
                            : ""
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 底部动态提示与图例 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="min-h-4">
          {hoveredCell ? (
            <span className="text-slate-200">
              <strong className="font-mono-code text-cyan-300">
                {hoveredCell.dateKey}
              </strong>{" "}
              ：{hoveredCell.commits} 次提交
              {numstatIncluded && (
                <>
                  ，
                  <span className="text-emerald-400 font-mono-code">
                    +{hoveredCell.additions}
                  </span>
                  {" / "}
                  <span className="text-rose-400 font-mono-code">
                    -{hoveredCell.deletions}
                  </span>{" "}
                  行
                </>
              )}
              {hoveredCell.repoCount > 0 &&
                `，涉及 ${hoveredCell.repoCount} 个仓库`}
              <span className="text-slate-500 ml-1.5">（点击下钻）</span>
            </span>
          ) : selectedDateKey ? (
            <span className="flex items-center gap-2 text-cyan-300">
              <span>已筛选日期：{selectedDateKey}</span>
              <button
                type="button"
                onClick={() => onSelectDate(null)}
                className="underline hover:text-cyan-200 cursor-pointer"
              >
                清除筛选
              </button>
            </span>
          ) : (
            <span className="text-slate-500">
              悬停查看当日详情，点击任意格子下钻查看跨仓提交（当前按
              {metric === "lines" ? "改动行数" : "提交次数"}着色）
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] text-slate-500">少</span>
          {([0, 1, 2, 3, 4] as const).map((lv) => (
            <span
              key={lv}
              className={`w-2.5 h-2.5 rounded-[2px] border inline-block ${getLevelClass(
                lv,
                true
              )}`}
            />
          ))}
          <span className="text-[10px] text-slate-500">多</span>
        </div>
      </div>
    </div>
  );
}

interface WeekdayHourHeatmapProps {
  matrix: number[][];
  maxCount: number;
  palette?: HeatmapPalette;
}

const FULL_WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function WeekdayHourHeatmap({
  matrix,
  maxCount,
  palette = "green",
}: WeekdayHourHeatmapProps) {
  return (
    <div className="overflow-x-auto pb-1" data-hm-palette={palette}>
      <div className="inline-flex flex-col gap-1 min-w-max">
        <div className="flex items-center gap-0.5 pl-8 text-[9px] font-mono-code text-slate-500">
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="w-4 text-center">
              {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
            </div>
          ))}
        </div>
        {matrix.map((row, wd) => (
          <div key={wd} className="flex items-center gap-0.5">
            <span className="w-7 text-[10px] text-slate-400 text-right pr-1 shrink-0">
              {FULL_WEEKDAYS[wd]}
            </span>
            {row.map((cnt, h) => {
              const ratio = maxCount > 0 ? cnt / maxCount : 0;
              const lv: 0 | 1 | 2 | 3 | 4 =
                cnt === 0
                  ? 0
                  : ratio <= 0.25
                  ? 1
                  : ratio <= 0.5
                  ? 2
                  : ratio <= 0.75
                  ? 3
                  : 4;
              return (
                <div
                  key={h}
                  title={`${FULL_WEEKDAYS[wd]} ${String(h).padStart(2, "0")}:00 - ${cnt} 次提交`}
                  className={`w-4 h-3.5 rounded-[2px] border gbs-hm-lv${lv}`}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
