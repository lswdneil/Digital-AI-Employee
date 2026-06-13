# 📋 待办：LeAgent 参考价值实施

**创建日期**: 2026-06-08
**来源**: `C:\Users\wd_al\work\github.important.download\LeAgent` 分析

---

## P0 — 高优先级（值得立即投入）

- [ ] **三层认知记忆系统**
  - 参考: `backend/leagent/memory/` (episodic + semantic + procedural + vector)
  - 实现: SQLite + ChromaDB 向量存储
  - 预期: 让 Agent 跨 session 记住用户偏好、项目上下文、常用模式

## P1 — 中优先级

- [ ] **Agent Skills v1.0 规范**
  - 参考: `backend/leagent/skills/base.py`
  - 实现: 统一 SKILL.md 声明式格式 + 渐进式加载
  - 预期: 技能包可复用、可安装、可版本管理

- [ ] **Agent 状态机**
  - 参考: `backend/leagent/agent/base.py` (AgentState: IDLE/THINKING/EXECUTING/WAITING/ERROR)
  - 实现: 形式化状态转换 + 可观测运行时状态
  - 预期: 更好处理并发和错误恢复

## P2 — 低优先级

- [ ] **可视化工作流编辑器**
  - 参考: `backend/leagent/chat_workflow/` (ReactFlow + YAML 导出)
  - 预期: 拖拽式多 Agent 编排

- [ ] **声明式 Skill 目录结构**
  - 参考: `backend/leagent/skills/builtin/` 目录布局
  - 预期: 技能可安装/可卸载
