export interface FileTreeFolderNode<T> {
  kind: "folder";
  key: string;
  name: string;
  children: Array<FileTreeNode<T>>;
  fileItems: T[];
}

export interface FileTreeFileNode<T> {
  kind: "file";
  key: string;
  name: string;
  path: string;
  item: T;
}

export type FileTreeNode<T> = FileTreeFolderNode<T> | FileTreeFileNode<T>;

interface MutableFolder<T> {
  name: string;
  fullPath: string;
  subfolders: Map<string, MutableFolder<T>>;
  files: Array<{ name: string; path: string; item: T }>;
}

/**
 * 将平铺文件路径列表构造成树形结构，并自动合并单目录链（例如 src/views -> src/views）
 */
export function buildFileTree<T>(
  items: T[],
  getPath: (item: T) => string
): Array<FileTreeNode<T>> {
  const root: MutableFolder<T> = {
    name: "",
    fullPath: "",
    subfolders: new Map(),
    files: [],
  };

  for (const item of items) {
    const rawPath = getPath(item).replace(/\\/g, "/");
    const parts = rawPath.split("/").filter(Boolean);
    if (parts.length <= 1) {
      root.files.push({
        name: rawPath || parts[0] || "",
        path: getPath(item),
        item,
      });
      continue;
    }

    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      let next = cursor.subfolders.get(seg);
      if (!next) {
        next = {
          name: seg,
          fullPath: cursor.fullPath ? `${cursor.fullPath}/${seg}` : seg,
          subfolders: new Map(),
          files: [],
        };
        cursor.subfolders.set(seg, next);
      }
      cursor = next;
    }

    cursor.files.push({
      name: parts[parts.length - 1],
      path: getPath(item),
      item,
    });
  }

  function convertFolder(folder: MutableFolder<T>): FileTreeFolderNode<T> {
    // 压缩只有单一子目录且无直属文件的中间目录链
    let current = folder;
    let displayName = current.name;
    let keyPath = current.fullPath;
    while (current.files.length === 0 && current.subfolders.size === 1) {
      const onlyChild = Array.from(current.subfolders.values())[0];
      displayName = `${displayName}/${onlyChild.name}`;
      keyPath = onlyChild.fullPath;
      current = onlyChild;
    }

    const childFolders = Array.from(current.subfolders.values())
      .map(convertFolder)
      .sort((a, b) => a.name.localeCompare(b.name));

    const childFiles: Array<FileTreeFileNode<T>> = current.files
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({
        kind: "file",
        key: `file:${f.path}`,
        name: f.name,
        path: f.path,
        item: f.item,
      }));

    const children: Array<FileTreeNode<T>> = [...childFolders, ...childFiles];
    const fileItems: T[] = [];
    for (const cf of childFolders) {
      fileItems.push(...cf.fileItems);
    }
    for (const fileNode of childFiles) {
      fileItems.push(fileNode.item);
    }

    return {
      kind: "folder",
      key: `dir:${keyPath}`,
      name: displayName,
      children,
      fileItems,
    };
  }

  const topFolders = Array.from(root.subfolders.values())
    .map(convertFolder)
    .sort((a, b) => a.name.localeCompare(b.name));

  const topFiles: Array<FileTreeFileNode<T>> = root.files
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({
      kind: "file",
      key: `file:${f.path}`,
      name: f.name,
      path: f.path,
      item: f.item,
    }));

  return [...topFolders, ...topFiles];
}
