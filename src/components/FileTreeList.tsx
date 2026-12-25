import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { buildFileTree, type FileTreeNode } from "../utils/fileTree";

interface FileTreeListProps<T> {
  items: T[];
  getPath: (item: T) => string;
  renderFileRow: (item: T, displayName: string, depth: number) => ReactNode;
  renderFolderActions?: (items: T[], folderName: string) => ReactNode;
}

export function FileTreeList<T>({
  items,
  getPath,
  renderFileRow,
  renderFolderActions,
}: FileTreeListProps<T>) {
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>(
    {}
  );

  const treeNodes = useMemo(
    () => buildFileTree(items, getPath),
    [items, getPath]
  );

  const toggleDir = (key: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderNode = (node: FileTreeNode<T>, depth: number): ReactNode => {
    if (node.kind === "file") {
      return (
        <div key={node.key}>{renderFileRow(node.item, node.name, depth)}</div>
      );
    }

    const collapsed = Boolean(collapsedDirs[node.key]);
    return (
      <div key={node.key}>
        <div
          onClick={() => toggleDir(node.key)}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          className="group pr-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[#121721] cursor-pointer select-none text-xs"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {collapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            {collapsed ? (
              <Folder className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
            )}
            <span
              className="font-mono-code text-[11px] text-slate-300 truncate"
              title={node.name}
            >
              {node.name}
            </span>
            <span className="text-[10px] text-slate-500 shrink-0">
              ({node.fileItems.length})
            </span>
          </div>
          {renderFolderActions && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 shrink-0"
            >
              {renderFolderActions(node.fileItems, node.name)}
            </div>
          )}
        </div>
        {!collapsed && node.children.map((c) => renderNode(c, depth + 1))}
      </div>
    );
  };

  return <>{treeNodes.map((n) => renderNode(n, 0))}</>;
}
