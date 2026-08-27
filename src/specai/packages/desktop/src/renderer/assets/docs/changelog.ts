/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * 版本更新日志（About 页「更新日志」弹窗展示）。
 * 内容依据仓库真实版本与提交历史整理（git log 分组）。
 */

export interface ChangelogEntry {
  version: string;
  date: string;
  tag: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.2.1',
    date: '2026-08-28',
    tag: 'v1.2.1',
    items: [
      '账号体系：内置管理员凭证登录（离线满血可用，双管理员账户，30 天有效期，重新发放=新版 EXE 携带新凭证）',
      '权限模型：满血仅限管理员凭证会话；移除本地开发者首启流程与硬编码 dev 账号（dev/123、dev_spec@spec.ai 已删除）',
      '登录/注册：修复手机号登录后桥接失败卡在"正在跳转"（主进程外网请求走系统代理）；登录页显示当前软件版本',
      'BUG 修复：注册成功后自动补设备注册（不依赖主界面挂载）、注册/登录成功分支跳转不再因闭包吞掉 token 而静默中断',
      '可观测性：主进程 /api/ 请求日志（状态码 + 耗时），排查认证/桥接问题不再靠服务端反推',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-08-25',
    tag: 'v1.2.0',
    items: [
      '邮箱助理（REQ-004）：多账户 IMAP/SMTP 接入、新邮件 15 分钟轮询、微信推送摘要、任务状态机 + 员工自主分类/静默处理、决策卡授权（批准/否决/稍后）、发件人偏好模型、每日简报、邮件对话/回顾时间线页面',
      '会话与执行稳定性：按对话隔离会话池（并发处理）、切换会话不丢运行中任务、会话状态/错误信息规范化、bash 工具默认超时、流式工具步骤、删除会话全端同步',
      '通讯渠道：钉钉（官方 stream SDK）、Telegram 接入；渠道连接状态修复（微信断开残留、插件启用≠已连接）；切换渠道自动滚动到底部',
      '定时任务：调度器接线，任务可真正按计划触发执行',
      '账号体系：在线账号登录/令牌持久化（safeStorage）、订阅分级 UI（Free/Lite/Pro/Max）+ 功能门控、设备管理 + 设备数限制、账户管理页',
      '智能硬件：蓝牙/WiFi 真实扫描（主进程）、硬件设备管理页、免打扰（Hands-Free）模式页',
      '对话体验：会话统计行（轮次/步数/耗时/tok/s/缓存命中）、计划条（PlanStrip）、模型选择器移入输入框、缓存命中率展示',
      '远程访问：WebUI 远程访问 + JWT 认证门控（全部 /api/* 路由）、httpBridge 401 自动刷新令牌',
      '界面与主题：多主题预设（CSS 变量体系）、语义色 token 全面化、Arco 控件统一、字体栈 token 化、深浅色对比度修复、侧栏拖拽宽度、桌面宠物',
      '发布工程：EXE 版本化归档 + PR/Bug 收件箱、GitHub 仓库链接（反馈/Star）、GitSync 每日两次 PR/Bug 检测',
      '修复类：Windows 外部链接/文件打开 start 标题陷阱、关于页「检查更新」接入真实更新检查、更新源指向阿里云 OSS（国内加速）+ GitHub（海外备用）',
      '质量：全量测试 1330+ 通过、i18n 全 locale 补全、oxlint 0 error（本次改动范围）',
    ],
  },
  {
    version: '1.1.3',
    date: '2026-07-01',
    tag: 'v1.1.3',
    items: [
      '生产就绪：EXE 安装包可正常生成并签名',
      '修复 Pi SDK 对话时序问题（ProviderPool reload + 初始消息）',
      '24 个历史 Bug 全部修复',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-06-20',
    tag: 'v1.1.0',
    items: [
      '多智能体编排系统上线：5 种团队策略',
      'Office 文档生成引擎接入（OfficeCLI）',
      '远程渠道：WebUI / 飞书 / 钉钉 / Telegram',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-06-01',
    tag: 'v1.0.0',
    items: [
      '首个正式版本发布',
      '自主 Agent 循环 + 会话管理 + 流式响应',
      '全量测试 1154 项全部通过',
    ],
  },
];
