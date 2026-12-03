use serde_json::{json, Value};

pub const WORKBENCH_APP_URI: &str = "ui://git-branch-studio/workbench.html";

/// MCP 工具注册元信息（13 个模型可见治理工具 + 3 个 App-only UI 内部工具）
pub fn list_tool_definitions() -> Value {
    json!([
        {
            "name": "gbs_open_workbench",
            "description": "打开 Git Branch Studio 可视化治理工作台（支持泳道分支拓扑、合并冲突预检、Hotfix 漏合追踪与快照回滚）。所有参数均可选，无参调用时自动检测当前工作区或提供扫仓入口。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": {
                        "type": "string",
                        "description": "本地 Git 仓库根目录绝对路径（可选）"
                    },
                    "tab": {
                        "type": "string",
                        "enum": ["lanes", "merge", "hotfix", "backups"],
                        "description": "初始打开的功能页签（可选，默认 lanes）"
                    }
                }
            },
            "_meta": {
                "ui": {
                    "resourceUri": WORKBENCH_APP_URI
                },
                "com.google.antigravity/ui": {
                    "entrypoints": [
                        { "type": "aux_pane", "title": "Git Branch Studio" },
                        { "type": "global", "title": "Git Branch Studio" }
                    ]
                }
            }
        },
        {
            "name": "gbs_inspect_repo",
            "description": "巡检指定 Git 仓库全景状态：当前分支、分支角色分类（main/test/release/feat/hotfix/custom）、工作区未提交文件数、远端信息与 .git-workflow.json 规范摘要。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": {
                        "type": "string",
                        "description": "本地 Git 仓库根目录绝对路径；省略时默认使用当前工作目录。"
                    }
                }
            }
        },
        {
            "name": "gbs_init_workflow_config",
            "description": "在仓库根目录初始化或补全标准 .git-workflow.json 分支治理规范文件。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": {
                        "type": "string",
                        "description": "本地 Git 仓库根目录；省略时默认使用当前工作目录。"
                    }
                }
            }
        },
        {
            "name": "gbs_preview_merge",
            "description": "只读预检：按 .git-workflow.json 校验源分支到目标分支的流向是否合法（如拦截 test -> main/feat），并通过 git merge-tree --write-tree 在不切换分支的情况下测算潜在冲突文件。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "sourceBranch": { "type": "string", "description": "源分支名，如 feat/login 或 origin/feat/login" },
                    "targetBranch": { "type": "string", "description": "目标分支名，如 test、release/v1.0 或 main" }
                },
                "required": ["sourceBranch", "targetBranch"]
            },
            "_meta": {
                "ui": {
                    "resourceUri": WORKBENCH_APP_URI
                }
            }
        },
        {
            "name": "gbs_execute_merge",
            "description": "规范执行安全合并：先校验流向与冲突，自动创建 refs/gbs-backup/* 快照并在隔离临时 Worktree 完成合并。采用两阶段护栏：confirmed=false（默认）仅做预检；confirmed=true 时才会真正写入分支。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "sourceBranch": { "type": "string", "description": "源分支名" },
                    "targetBranch": { "type": "string", "description": "目标分支名" },
                    "noFf": { "type": "boolean", "description": "是否强制生成合并提交（默认 true）" },
                    "pushAfter": { "type": "boolean", "description": "合并后是否推送至 origin（默认 false）" },
                    "confirmed": { "type": "boolean", "description": "安全护栏开关：必须显式设为 true 才真正修改分支指针，默认 false 仅预检" }
                },
                "required": ["sourceBranch", "targetBranch"]
            }
        },
        {
            "name": "gbs_create_branch",
            "description": "按团队分支规范创建新分支（自动校验禁止从 test 等污染源拉分支）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "branchName": { "type": "string", "description": "新分支名称，如 feat/pay-v2 或 hotfix/fix-npe" },
                    "baseBranch": { "type": "string", "description": "基线分支名，通常为 main 或 release/v1.x" },
                    "checkout": { "type": "boolean", "description": "创建后是否立即检出（默认 true）" },
                    "pushToRemote": { "type": "boolean", "description": "创建后是否推送至 origin（默认 false）" }
                },
                "required": ["branchName", "baseBranch"]
            }
        },
        {
            "name": "gbs_scan_hotfix_gaps",
            "description": "基于 Git Patch-ID 扫描活跃 hotfix/* 分支在 main、release/*、test、custom/* 上遗漏合并的补丁提交，常用于发版前巡检。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" }
                }
            },
            "_meta": {
                "ui": {
                    "resourceUri": WORKBENCH_APP_URI
                }
            }
        },
        {
            "name": "gbs_sync_hotfix_batch",
            "description": "将指定 hotfix 分支的漏合补丁批量 Cherry-pick 回流到多个目标分支，并在隔离 Worktree 中执行且自动保存 refs/gbs-backup/* 快照。confirmed=true 才执行写入。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "hotfixBranch": { "type": "string", "description": "Hotfix 源分支名，如 hotfix/urgent-bug" },
                    "targetBranches": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "要同步回流的目标分支列表"
                    },
                    "pushAfter": { "type": "boolean", "description": "每个分支回流成功后是否推送到远端（默认 false）" },
                    "confirmed": { "type": "boolean", "description": "安全护栏：默认 false 仅预览缺失补丁；设为 true 执行回流" }
                },
                "required": ["hotfixBranch", "targetBranches"]
            }
        },
        {
            "name": "gbs_rebuild_test",
            "description": "基于干净基线（默认 main）在隔离 Worktree 中顺序重组集成测试分支（默认 test），支持 dryRun 逐个定位冲突分支。仅当 dryRun=false 且 confirmed=true 时才会覆写目标分支。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "targetBranch": { "type": "string", "description": "待重组分支（默认 test）" },
                    "baseBranch": { "type": "string", "description": "干净基线分支（默认 main）" },
                    "featureBranches": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "按合并顺序保留的功能/修复分支列表"
                    },
                    "dryRun": { "type": "boolean", "description": "是否仅做冲突预演不改动分支（默认 true）" },
                    "pushForce": { "type": "boolean", "description": "重组完成后是否 --force-with-lease 推送到 origin（默认 false）" },
                    "confirmed": { "type": "boolean", "description": "安全护栏：dryRun=false 时必须同时传 confirmed=true" }
                },
                "required": ["featureBranches"]
            }
        },
        {
            "name": "gbs_list_backups",
            "description": "列出由 Git Branch Studio 自动留存的 refs/gbs-backup/* 安全快照列表。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" }
                }
            }
        },
        {
            "name": "gbs_rollback_backup",
            "description": "将目标分支回滚恢复到指定的 refs/gbs-backup/* 历史快照。必须显式设置 confirmed=true。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "backupRef": { "type": "string", "description": "快照引用全名，如 refs/gbs-backup/test/1733180000" },
                    "targetBranch": { "type": "string", "description": "要恢复的本地目标分支名" },
                    "confirmed": { "type": "boolean", "description": "安全护栏：必须设为 true 才执行回滚" }
                },
                "required": ["backupRef", "targetBranch"]
            }
        },
        {
            "name": "gbs_remote_mrs",
            "description": "查询当前仓库在 GitLab / GitHub 上开放中的 MR/PR 与 CI 流水线状态（复用本地系统凭据库）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" }
                }
            }
        },
        {
            "name": "gbs_create_mr",
            "description": "先校验流向规范，再向 GitLab / GitHub 创建 MR/PR（复用桌面端保存的平台账号与 Token）。必须显式设置 confirmed=true。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录（可选）" },
                    "sourceBranch": { "type": "string", "description": "源分支名" },
                    "targetBranch": { "type": "string", "description": "目标分支名" },
                    "title": { "type": "string", "description": "MR/PR 标题" },
                    "description": { "type": "string", "description": "MR/PR 描述正文（可选）" },
                    "removeSourceBranch": { "type": "boolean", "description": "合并后是否删除源分支（默认 false）" },
                    "pushSourceFirst": { "type": "boolean", "description": "创建前是否先推送源分支到远端（默认 true）" },
                    "confirmed": { "type": "boolean", "description": "安全护栏：必须设为 true 才真正发起远端创建请求" }
                },
                "required": ["sourceBranch", "targetBranch", "title"]
            }
        },
        {
            "name": "gbs_ui_scan_repos",
            "description": "（仅供嵌入式 UI 调用）扫描指定父目录下的本地 Git 仓库列表。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "rootDir": { "type": "string", "description": "父目录路径" },
                    "maxDepth": { "type": "integer", "description": "最大扫描深度（默认 2）" }
                },
                "required": ["rootDir"]
            },
            "_meta": {
                "ui": {
                    "visibility": ["app"]
                }
            }
        },
        {
            "name": "gbs_ui_working_status",
            "description": "（仅供嵌入式 UI 调用）读取指定仓库的工作区未提交变更状态。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repoPath": { "type": "string", "description": "本地 Git 仓库根目录" }
                }
            },
            "_meta": {
                "ui": {
                    "visibility": ["app"]
                }
            }
        },
        {
            "name": "gbs_ui_invoke",
            "description": "（仅供嵌入式 UI 调用）透传调用 Git Branch Studio 完整工作台本地 RPC 接口。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "cmd": { "type": "string", "description": "RPC 方法名" },
                    "args": { "type": "object", "description": "RPC 方法参数对象（可选）" }
                },
                "required": ["cmd"]
            },
            "_meta": {
                "ui": {
                    "visibility": ["app"]
                }
            }
        }
    ])
}

pub fn list_resource_definitions() -> Value {
    json!([
        {
            "uri": WORKBENCH_APP_URI,
            "name": "Git Branch Studio 工作台",
            "description": "Git Branch Studio 交互式泳道、合并冲突预检、Hotfix 漏合与快照回滚界面（SEP-1865 MCP App）",
            "mimeType": "text/html;profile=mcp-app",
            "_meta": {
                "ui": {
                    "prefersBorder": false
                }
            }
        }
    ])
}
