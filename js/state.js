/* 共享 live state、保存队列、读取器与运行态。 */

import { fetchState, pushState } from './api.js';
import { runtime } from './runtime.js';
import { normalizePresetTypes, presetTypeOf } from './preset-types.js';

const SIDE_TABS = ['tasks', 'skills', 'groups', 'templates', 'presets'];

export const store = {
  /** GET /api/state 的完整工作区（服务器也会返回 live 对象，但这里只存反序列化副本） */
  state: null,
  /** 有运行正在进行：全局禁用编辑与再次运行 */
  running: false,
  /** 正在运行的项目 id（停止按钮 / 轮询用） */
  runningProjectId: null,
  runLabel: '',
  statusText: '就绪',
  /** 草稿（按任务 / 项目隔离，持久化到 /api/drafts） */
  drafts: { version: 1, tasks: {}, projects: {} },
  /** 界面布局（持久化到 /api/layout） */
  layout: { flowPanelWidth: 420, composerHeight: 84 },
  /** 客户端临时选择 */
  selectedTemplateId: null,
  selectedPresetId: null,
  newStepSelection: null,
  projectStepSelection: null,
  newMode: 'auto',
  projectMode: 'auto',
  /** 当前勾选的预设 id */
  newPresetSel: new Set(),
  projectPresetSel: new Map(),
  /** 当前打开项目的产物架（由项目详情接口返回） */
  projectShelf: '',
  rulesOpen: true,
  booted: false
};

/* ── 基础 setter / getter ── */

export function setState(next) {
  store.state = next;
  normalizeClientState();
}

export function getState() {
  return store.state;
}

export function getTask(id) {
  return store.state ? store.state.tasks.find(task => task.id === id) || null : null;
}

export function getActiveTask() {
  return store.state ? getTask(store.state.activeTaskId) : null;
}

export function getProject(id) {
  return store.state ? store.state.projects.find(project => project.id === id) || null : null;
}

export function getActiveProject() {
  return store.state && store.state.activeProjectId ? getProject(store.state.activeProjectId) : null;
}

export function getTemplate(id) {
  return store.state ? store.state.templates.find(template => template.id === id) || null : null;
}

export function getSelectedTemplate() {
  return getTemplate(store.selectedTemplateId) || (store.state && store.state.templates[0]) || null;
}

export function getPreset(id) {
  return store.state ? store.state.presets.find(preset => preset.id === id) || null : null;
}

export function getSkills() {
  return store.state && Array.isArray(store.state.skills) ? store.state.skills : [];
}

export function getSkill(id) {
  return getSkills().find(skill => skill.id === id) || null;
}

export function getTaskGroups() {
  return store.state && Array.isArray(store.state.taskGroups) ? store.state.taskGroups : [];
}

export function getTaskGroup(id) {
  return getTaskGroups().find(group => group.id === id) || null;
}

export function getRuleSet(owner) {
  if (!owner) return [];
  const rules = Array.isArray(owner.rules) ? owner.rules : [];
  return rules;
}

export function getPresetGroup(name) {
  if (!store.state) return null;
  return (store.state.presetGroups || []).find(group => group.name === name) || null;
}

export function presetColor(preset) {
  if (!preset || !preset.group) return '#a4abb3';
  const group = getPresetGroup(preset.group);
  return group ? group.color : '#a4abb3';
}

/** 当前右侧功能图要展示的对象：任务页看当前任务，模板页看当前模板。 */
export function getGraphTarget() {
  if (!store.state) return null;
  if (store.state.activeSideTab === 'templates') {
    const template = getSelectedTemplate();
    if (!template) return null;
    return {
      kind: 'template',
      owner: template,
      readonly: template.builtin === true,
      label: template.name,
      caption: template.builtin ? '内置模板 · 只读' : '模板'
    };
  }
  const task = getActiveTask();
  if (!task) return null;
  return { kind: 'task', owner: task, readonly: false, label: task.name, caption: '任务' };
}

export function isLocked() {
  return store.running === true;
}

export function setLocked(value, label) {
  store.running = !!value;
  store.runLabel = value ? (label || '处理中…') : '';
  if (value && label) setStatus(label);
}

export function setStatus(text) {
  store.statusText = text || '就绪';
}

/* ── 派生数据 ── */

export function roundCount(project) {
  return project && Array.isArray(project.log)
    ? project.log.filter(entry => entry && entry.type === 'user').length
    : 0;
}

export function stepCount(project) {
  return project && project.snapshot && Array.isArray(project.snapshot.functions)
    ? project.snapshot.functions.length
    : 0;
}

export function functionCount(owner) {
  return owner && Array.isArray(owner.functions) ? owner.functions.length : 0;
}

export function isStepWaiting(project) {
  return !!(project && project.activeRun && project.activeRun.waiting);
}

export function isStepFinished(project) {
  const run = project && project.activeRun;
  if (!run || !run.waiting || run.finished !== true) return false;
  // 服务端向上重做后可能保留 finished=true，但 nextLevel 已回退；此时仍应继续执行后续层。
  const levels = Array.isArray(run.levels) ? run.levels.length : 0;
  const nextLevel = Number(run.nextLevel) || 0;
  return nextLevel >= levels;
}

export function projectLevels(project) {
  return project && project.activeRun && Array.isArray(project.activeRun.levels) ? project.activeRun.levels : [];
}

export function projectStatusLabel(project) {
  if (!project) return '空闲';
  if (project.status === 'waiting') {
    if (isStepFinished(project)) return '全部步骤完成';
    return '等待确认';
  }
  const map = { idle: '空闲', running: '运行中', done: '完成', error: '已中断', stopped: '已停止' };
  return map[project.status] || project.status || '空闲';
}

export function taskProjects(taskId) {
  if (!store.state) return [];
  return store.state.projects.filter(project => project.taskId === taskId);
}

export function presetById(id) {
  return getPreset(id);
}

/** 默认勾选的预设：固定（pinned）的那些。 */
export function pinnedPresetIds() {
  if (!store.state) return [];
  return store.state.presets.filter(preset => preset.pinned === true).map(preset => preset.id);
}

export function ensureNewPresetSelection() {
  if (!(store.newPresetSel instanceof Set)) {
    const allowed = allowedPresetTypes('new');
    store.newPresetSel = new Set(store.state
      ? store.state.presets
        .filter(preset => preset.pinned === true && allowed.includes(presetTypeOf(preset)))
        .map(preset => preset.id)
      : []);
  }
  return store.newPresetSel;
}

export function ensureProjectPresetSelection(projectId) {
  if (!projectId) return new Set();
  if (!(store.projectPresetSel instanceof Map)) store.projectPresetSel = new Map();
  if (!store.projectPresetSel.has(projectId)) {
    const allowed = allowedPresetTypes('project', projectId);
    store.projectPresetSel.set(projectId, new Set(store.state
      ? store.state.presets
        .filter(preset => preset.pinned === true && allowed.includes(presetTypeOf(preset)))
        .map(preset => preset.id)
      : []));
  }
  return store.projectPresetSel.get(projectId);
}

/** 任务/项目声明可用的预设类型；选择器与输入区都只显示这些类型。 */
export function allowedPresetTypes(kind, projectId) {
  if (!store.state) return normalizePresetTypes(undefined);
  if (kind === 'project') {
    const project = store.state.projects.find(item => item.id === projectId);
    if (project && Array.isArray(project.presetTypes)) return normalizePresetTypes(project.presetTypes);
    const task = project ? store.state.tasks.find(item => item.id === project.taskId) : null;
    if (task) return normalizePresetTypes(task.presetTypes);
    return normalizePresetTypes(undefined);
  }
  const task = getActiveTask();
  return normalizePresetTypes(task && task.presetTypes);
}

/** 把勾选的预设 id 过滤成仍然存在且属于当前任务允许类型的预设对象。 */
export function selectedPresetObjects(kind, projectId) {
  if (!store.state) return [];
  const ids = kind === 'project' ? ensureProjectPresetSelection(projectId) : ensureNewPresetSelection();
  const allowed = allowedPresetTypes(kind, projectId);
  return store.state.presets.filter(preset =>
    ids.has(preset.id) && allowed.includes(presetTypeOf(preset))
  );
}

export function selectedPresetIds(kind, projectId) {
  return selectedPresetObjects(kind, projectId).map(preset => preset.id);
}

/* ── 规范化（客户端兜底，服务端还会再规范化一次） ── */

export function normalizeFunctionShape(fn) {
  // 先保留服务端可能追加的未知字段，再覆盖客户端认识的字段（PUT 时不能把新字段丢掉）。
  return {
    ...fn,
    id: String(fn.id || ''),
    key: typeof fn.key === 'string' ? fn.key : '',
    name: String(fn.name || '未命名技能'),
    kind: ['fanout', 'panel', 'ask', 'check'].includes(fn.kind) ? fn.kind : 'ask',
    role: typeof fn.role === 'string' ? fn.role : '',
    series: typeof fn.series === 'string' ? fn.series : '',
    skillId: fn.skillId ? String(fn.skillId) : null,
    prompt: String(fn.prompt || ''),
    question: String(fn.question || ''),
    inputs: Array.isArray(fn.inputs) ? fn.inputs.map(String) : [],
    useProjectInput: fn.useProjectInput !== false,
    writes: String(fn.writes || ''),
    reads: Array.isArray(fn.reads) ? fn.reads.map(String) : [],
    extract: String(fn.extract || ''),
    rules: Array.isArray(fn.rules) ? fn.rules.map(String) : [],
    decides: String(fn.decides || ''),
    notDecides: String(fn.notDecides || ''),
    lenses: Array.isArray(fn.lenses) ? fn.lenses.map(String) : [],
    onFail: fn.onFail && fn.onFail.goto ? { goto: String(fn.onFail.goto), retries: Number(fn.onFail.retries) || 0 } : null,
    reworkTargetId: fn.reworkTargetId ? String(fn.reworkTargetId) : null,
    final: fn.final === true,
    model: String(fn.model || ''),
    maxTokens: Number(fn.maxTokens) || 0
  };
}

export function normalizeClientState() {
  const state = store.state;
  if (!state) return;
  state.schemaVersion = state.schemaVersion || 2;
  state.model = state.model || 'deepseek-flash';
  state.templates = Array.isArray(state.templates) ? state.templates : [];
  state.presets = Array.isArray(state.presets) ? state.presets : [];
  state.presetGroups = Array.isArray(state.presetGroups) ? state.presetGroups : [];
  state.tasks = Array.isArray(state.tasks) ? state.tasks : [];
  state.projects = Array.isArray(state.projects) ? state.projects : [];
  state.revision = Number(state.revision) || 0;
  state.seedVersion = Number(state.seedVersion) || 0;
  state.taskSchemaVersion = Number(state.taskSchemaVersion) || 0;
  state.templateSchema = 2;
  // 管理模型版本（§13.6 / 后端实际字段）：兼容旧字段读取，但统一写 managementVersion。
  state.managementVersion = Number(state.managementVersion)
    || Number(state.taxonomyVersion)
    || Number(state.skillSchemaVersion)
    || 1;
  // §13：skills / taskGroups 缺失表示“后端尚未生成”，保持 undefined 以便后端首次生成；
  // 显式空数组表示用户删空，不被回填（渲染层统一用 getSkills()/getTaskGroups() 兜底 []）。
  if (Array.isArray(state.skills)) {
    state.skills = state.skills.filter(item => item && typeof item === 'object' && item.id);
  }
  if (Array.isArray(state.taskGroups)) {
    state.taskGroups = state.taskGroups.filter(item => item && typeof item === 'object' && item.id);
  }
  const TEMPLATE_SCOPES = ['prompt', 'question', 'input', 'any'];
  state.templates.forEach(template => {
    template.builtin = template.builtin === true;
    template.scope = TEMPLATE_SCOPES.includes(template.scope) ? template.scope : 'prompt';
    template.content = String(template.content || '');
    template.example = String(template.example || '');
    template.category = String(template.category || '通用');
    template.description = String(template.description || '');
  });
  state.tasks.forEach(task => {
    task.rules = Array.isArray(task.rules) ? task.rules : [];
    task.functions = Array.isArray(task.functions) ? task.functions.map(normalizeFunctionShape) : [];
    task.presetTypes = normalizePresetTypes(task.presetTypes);
  });
  state.projects.forEach(project => {
    if (!project.snapshot || typeof project.snapshot !== 'object') {
      project.snapshot = { raw: false, rules: [], functions: [] };
    }
    project.snapshot.rules = Array.isArray(project.snapshot.rules) ? project.snapshot.rules : [];
    project.snapshot.functions = Array.isArray(project.snapshot.functions)
      ? project.snapshot.functions.map(normalizeFunctionShape)
      : [];
    project.log = Array.isArray(project.log) ? project.log : [];
    project.artifacts = project.artifacts && typeof project.artifacts === 'object' ? project.artifacts : {};
    project.warnings = Array.isArray(project.warnings) ? project.warnings : [];
    project.presets = Array.isArray(project.presets) ? project.presets : [];
    if (!Array.isArray(project.presetTypes)) {
      const task = state.tasks.find(item => item.id === project.taskId);
      project.presetTypes = normalizePresetTypes(task && task.presetTypes);
    } else {
      project.presetTypes = normalizePresetTypes(project.presetTypes);
    }
  });
  if (!SIDE_TABS.includes(state.activeSideTab)) state.activeSideTab = 'tasks';
  if (!state.tasks.some(task => task.id === state.activeTaskId)) {
    state.activeTaskId = state.tasks.length ? state.tasks[0].id : null;
  }
  if (!state.projects.some(project => project.id === state.activeProjectId)) {
    state.activeProjectId = null;
  }
  if (!state.templates.some(template => template.id === store.selectedTemplateId)) {
    store.selectedTemplateId = state.templates.length ? state.templates[0].id : null;
  }
  if (store.selectedPresetId && !state.presets.some(preset => preset.id === store.selectedPresetId)) {
    store.selectedPresetId = null;
  }
  ensureNewPresetSelection();
  // 清理已经不存在的预设勾选
  const presetIds = new Set(state.presets.map(preset => preset.id));
  store.newPresetSel = new Set(Array.from(store.newPresetSel).filter(id => presetIds.has(id)));
  store.projectPresetSel.forEach(selection => {
    Array.from(selection).forEach(id => { if (!presetIds.has(id)) selection.delete(id); });
  });
}

/** 从服务端同步一次，尽量保留当前选中的任务 / 项目 / 侧栏。 */
export async function syncFromServer() {
  const previous = store.state;
  const activeTaskId = previous ? previous.activeTaskId : null;
  const activeProjectId = previous ? previous.activeProjectId : null;
  const sideTab = previous ? previous.activeSideTab : 'tasks';
  const previousSkills = previous ? previous.skills : undefined;
  const previousTaskGroups = previous ? previous.taskGroups : undefined;
  const next = await fetchState();
  setState(next);
  // 后端尚未落地 skills/taskGroups 时，保留本页会话里新建的内容，避免一次运行同步就丢失。
  if (next.skills === undefined && previousSkills !== undefined) next.skills = previousSkills;
  if (next.taskGroups === undefined && previousTaskGroups !== undefined) next.taskGroups = previousTaskGroups;
  if (activeTaskId && next.tasks.some(task => task.id === activeTaskId)) {
    next.activeTaskId = activeTaskId;
  }
  if (activeProjectId && next.projects.some(project => project.id === activeProjectId)) {
    next.activeProjectId = activeProjectId;
  }
  next.activeSideTab = SIDE_TABS.includes(sideTab) ? sideTab : 'tasks';
  normalizeClientState();
  return next;
}

/* ── 项目本地替换 ── */

export function replaceProject(project) {
  if (!store.state || !project) return;
  const index = store.state.projects.findIndex(item => item.id === project.id);
  if (index >= 0) store.state.projects[index] = project;
  else store.state.projects.push(project);
}

export function removeProjectLocal(projectId) {
  if (!store.state) return;
  store.state.projects = store.state.projects.filter(project => project.id !== projectId);
  if (store.state.activeProjectId === projectId) store.state.activeProjectId = null;
  if (store.projectPresetSel instanceof Map) store.projectPresetSel.delete(projectId);
}

/* ── 保存队列 ── */

function serializeState() {
  const state = store.state;
  const payload = {
    schemaVersion: state.schemaVersion,
    templateSchema: 2,
    seedVersion: state.seedVersion,
    taskSchemaVersion: state.taskSchemaVersion,
    managementVersion: Number(state.managementVersion) || 1,
    revision: state.revision,
    model: state.model,
    settings: state.settings,
    templates: state.templates,
    presets: state.presets,
    presetGroups: state.presetGroups,
    tasks: state.tasks,
    projects: state.projects,
    activeTaskId: state.activeTaskId,
    activeProjectId: state.activeProjectId,
    activeSideTab: state.activeSideTab
  };
  // 缺失时不写字段，避免把“后端尚未生成”误传成“用户显式删空”。
  if (state.skills !== undefined) payload.skills = state.skills;
  if (state.taskGroups !== undefined) payload.taskGroups = state.taskGroups;
  return payload;
}

let saveTimer = null;
let saveChain = Promise.resolve();
let dirty = false;
let saveErrorAlerted = false;
let retryTimer = null;

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (dirty && !store.running) flushSave();
  }, 3000);
}

export function save({ immediate = false } = {}) {
  if (!store.state) return saveChain;
  if (store.running) return saveChain; // 运行中不写，结束后统一同步
  dirty = true;
  saveErrorAlerted = false;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (immediate) {
    void flushSave();
    return saveChain;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushSave();
  }, 280);
  return saveChain;
}

export function flushSave() {
  if (!store.state || store.running || !dirty) return saveChain;
  clearTimeout(saveTimer);
  saveTimer = null;
  dirty = false;
  const payload = JSON.stringify(serializeState());
  saveChain = saveChain.then(async () => {
    try {
      // 不把 PUT 返回值写回 store：服务端会反序列化成全新对象，
      // 而已渲染的 DOM / 打开的编辑器仍持有旧对象引用，写回会让后续编辑落到孤儿对象上。
      // 需要服务端规范化结果时走 syncFromServer() 全量重取并重新渲染。
      const next = await pushState(payload);
      if (next && typeof next.revision === 'number' && store.state) {
        store.state.revision = next.revision;
      }
    } catch (err) {
      dirty = true;
      if (err && err.status === 409) {
        const message = String(err.message || '');
        if (message.includes('运行')) {
          if (!saveErrorAlerted) {
            saveErrorAlerted = true;
            alert('有运行正在进行，暂时不能保存；完成或停止后会自动同步。');
          }
        } else {
          // revision 冲突：别的页面/迁移/导入更新了工作区，重新拉取最新数据，避免覆盖。
          if (!saveErrorAlerted) {
            saveErrorAlerted = true;
            alert('工作台数据已被其他操作更新（可能是外部导入或另一个标签页），已重新加载最新数据；本次未保存的局部修改需要重做。');
          }
          dirty = false;
          try {
            await syncFromServer();
            runtime.renderAll();
          } catch (reloadErr) {
            console.warn('冲突后重新同步失败', reloadErr);
          }
        }
      } else {
        if (!saveErrorAlerted) {
          saveErrorAlerted = true;
          alert('保存失败：' + (err && err.message ? err.message : err));
        }
        scheduleRetry();
      }
    } finally {
      if (dirty && !store.running && !retryTimer) scheduleRetry();
    }
  });
  return saveChain;
}

export function hasUnsavedChanges() {
  return dirty || !!saveTimer;
}
