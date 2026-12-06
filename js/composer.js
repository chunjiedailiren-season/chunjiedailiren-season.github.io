/* 输入区：草稿隔离与持久化、预设 chip、风格快速选择、运行控件状态。 */

import { refs } from './dom.js';
import {
  store, getActiveTask, getActiveProject, isLocked, getPreset,
  isStepWaiting, isStepFinished, selectedPresetIds,
  pinnedPresetIds, selectedPresetObjects, allowedPresetTypes
} from './state.js';
import { expandIds } from './steps.js';
import { pushDrafts, beaconDrafts } from './api.js';
import { runtime } from './runtime.js';
import { renderPresetChips, openStylePicker } from './presets-view.js';
import { openTemplatePicker } from './library-actions.js';

let loadedTaskId = null;
let loadedProjectId = null;
let saveTimer = null;
let saveChain = Promise.resolve();
let dirty = false;

function serializeDrafts() {
  return {
    version: 1,
    tasks: { ...store.drafts.tasks },
    projects: { ...store.drafts.projects }
  };
}

function scheduleDrafts() {
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushDrafts();
  }, 280);
}

export function loadDraftsFromServer(drafts) {
  store.drafts = {
    version: 1,
    tasks: drafts && drafts.tasks && typeof drafts.tasks === 'object' ? { ...drafts.tasks } : {},
    projects: drafts && drafts.projects && typeof drafts.projects === 'object' ? { ...drafts.projects } : {}
  };
  loadedTaskId = null;
  loadedProjectId = null;
}

export function flushDrafts({ beacon = false } = {}) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!dirty) return saveChain;
  dirty = false;
  const payload = serializeDrafts();
  if (beacon) {
    beaconDrafts(payload);
    return saveChain;
  }
  saveChain = saveChain.then(async () => {
    try {
      await pushDrafts(payload);
    } catch (err) {
      dirty = true;
      console.warn('草稿保存失败', err);
    }
  });
  return saveChain;
}

/* ── 草稿值 ── */

function taskDraftKey() {
  return store.state ? store.state.activeTaskId : null;
}

function projectDraftKey() {
  return store.state ? store.state.activeProjectId : null;
}

export function getComposerValue(kind) {
  return kind === 'project' ? refs.projectInput.value : refs.newProjectInput.value;
}

export function setComposerValue(kind, value) {
  if (kind === 'project') {
    refs.projectInput.value = value;
    const projectId = projectDraftKey();
    if (projectId) store.drafts.projects[projectId] = value;
  } else {
    refs.newProjectInput.value = value;
    const taskId = taskDraftKey();
    if (taskId) store.drafts.tasks[taskId] = value;
  }
  scheduleDrafts();
}

export function clearComposer(kind) {
  if (kind === 'project') {
    const projectId = projectDraftKey();
    refs.projectInput.value = '';
    if (projectId) delete store.drafts.projects[projectId];
  } else {
    const taskId = taskDraftKey();
    refs.newProjectInput.value = '';
    if (taskId) delete store.drafts.tasks[taskId];
  }
  dirty = true;
  scheduleDrafts();
}

export function forgetTaskDrafts(taskId, projectIds = []) {
  if (taskId) delete store.drafts.tasks[taskId];
  (projectIds || []).forEach(id => { delete store.drafts.projects[id]; });
  dirty = true;
  scheduleDrafts();
}

export function forgetProjectDraft(projectId) {
  if (projectId) delete store.drafts.projects[projectId];
  dirty = true;
  scheduleDrafts();
}

/** 切换任务 / 项目时把对应草稿放回输入框。 */
export function syncComposerDrafts() {
  const taskId = taskDraftKey();
  if (loadedTaskId !== taskId) {
    loadedTaskId = taskId;
    refs.newProjectInput.value = taskId ? (store.drafts.tasks[taskId] || '') : '';
    store.newStepSelection = null;
  }
  const projectId = projectDraftKey();
  if (loadedProjectId !== projectId) {
    loadedProjectId = projectId;
    refs.projectInput.value = projectId ? (store.drafts.projects[projectId] || '') : '';
    store.projectStepSelection = null;
  }
}

/** 项目“下一轮风格”选择初始值：优先沿用本项目上一轮快照，否则用固定项。 */
function ensureProjectStyleSelection(project) {
  if (!project) return;
  if (!(store.projectPresetSel instanceof Map)) store.projectPresetSel = new Map();
  if (store.projectPresetSel.has(project.id)) return;
  const snapshotIds = (project.presets || [])
    .map(preset => preset && preset.id)
    .filter(id => id && getPreset(id));
  store.projectPresetSel.set(project.id, new Set(snapshotIds.length ? snapshotIds : pinnedPresetIds()));
}

/* ── 运行选择 ── */

export function selectedFunctionIds(kind) {
  if (kind === 'project') {
    const project = getActiveProject();
    if (!project) return null;
    const functions = project.snapshot.functions || [];
    if (!store.projectStepSelection) return null;
    const ids = expandIds(functions, store.projectStepSelection);
    if (!ids.length || ids.length === functions.length) return null;
    return ids;
  }
  const task = getActiveTask();
  if (!task) return null;
  if (!store.newStepSelection) return null;
  const ids = expandIds(task.functions, store.newStepSelection);
  if (!ids.length || ids.length === task.functions.length) return null;
  return ids;
}

export function selectionSummary(kind) {
  if (kind === 'project') {
    const project = getActiveProject();
    const total = project && project.activeRun
      ? project.activeRun.levels.reduce((sum, level) => sum + level.length, 0)
      : (project ? project.snapshot.functions.length : 0);
    if (!store.projectStepSelection) return { picked: total, total };
    const functions = project ? project.snapshot.functions : [];
    return { picked: expandIds(functions, store.projectStepSelection).length, total };
  }
  const task = getActiveTask();
  const total = task ? task.functions.length : 0;
  if (!store.newStepSelection) return { picked: total, total };
  return { picked: expandIds(task ? task.functions : [], store.newStepSelection).length, total };
}

/* ── 控件 ── */

function setStatusNode(node, text, cls) {
  if (!node) return;
  node.textContent = text;
  node.classList.remove('running', 'waiting', 'done', 'error', 'stopped');
  if (cls) node.classList.add(cls);
}

function projectStatusInfo(project) {
  if (!project) return { text: '就绪', cls: '', hint: '' };
  if (store.running) {
    return {
      text: store.runLabel || '运行中…',
      cls: 'running',
      hint: '运行在服务端继续，离开页面不影响'
    };
  }
  const run = project.activeRun;
  if (run) {
    if (run.waiting) {
      if (isStepFinished(project)) {
        return { text: '全部步骤已完成', cls: 'waiting', hint: '点「完成」结束本次运行；中键点技能卡片可提意见重做' };
      }
      const total = run.levels.length;
      const done = Math.min(run.nextLevel, total);
      return {
        text: '等待确认',
        cls: 'waiting',
        hint: '第 ' + done + '/' + total + ' 层完成 · 可在输入框写补充意见后点「继续」；中键点技能卡片可重做'
      };
    }
    return { text: '处理中…', cls: 'running', hint: '' };
  }
  if (project.status === 'done') return { text: '完成', cls: 'done', hint: '可继续输入开始新一轮，或返回项目墙' };
  if (project.status === 'error') return { text: '已中断', cls: 'error', hint: '查看日志与提醒后，可修改输入重新运行' };
  if (project.status === 'stopped') return { text: '已停止', cls: 'error', hint: '可修改输入重新运行' };
  return { text: '就绪', cls: '', hint: '' };
}

function styleSummaryText(kind, projectId) {
  const selected = selectedPresetObjects(kind, projectId);
  if (!selected.length) return '未选预设';
  return '预设 · ' + selected.map(preset => preset.name).join('、');
}

function renderStyleSummary() {
  const task = getActiveTask();
  const project = getActiveProject();
  const newSelected = selectedPresetObjects('new');
  const newAllowed = allowedPresetTypes('new');
  if (refs.newStyleSummary) {
    refs.newStyleSummary.textContent = !newAllowed.length
      ? '本任务不使用预设'
      : (newSelected.length ? styleSummaryText('new') : '未选预设（点「预设」选择）');
    refs.newStyleSummary.classList.toggle('has-selection', newSelected.length > 0);
    refs.newStyleSummary.title = newSelected.map(preset => preset.name + '：' + preset.content).join('\n');
  }
  if (refs.openStylePickerBtn) {
    refs.openStylePickerBtn.textContent = newSelected.length ? '预设 · ' + newSelected.length : '预设';
    refs.openStylePickerBtn.disabled = isLocked() || !task || !newAllowed.length;
    refs.openStylePickerBtn.title = newAllowed.length
      ? '为这次运行选择预设（只显示本任务启用的类型）'
      : '本任务没有启用预设类型；可在「编辑任务」里勾选';
  }
  if (refs.projectAppliedPresets) {
    const applied = project ? (project.presets || []).map(preset => preset && preset.name).filter(Boolean) : [];
    refs.projectAppliedPresets.textContent = '';
    refs.projectAppliedPresets.title = applied.length
      ? '本项目各轮运行应用过的预设快照：' + applied.join('、')
      : '本项目还没有预设快照';
    if (project) {
      refs.projectAppliedPresets.appendChild(elSpan('本轮快照：' + (applied.length ? applied.join('、') : '无')));
    }
  }
  if (refs.projectOpenStylePickerBtn) {
    const projectSelected = project ? selectedPresetObjects('project', project.id) : [];
    const projectAllowed = project ? allowedPresetTypes('project', project.id) : [];
    refs.projectOpenStylePickerBtn.textContent = projectSelected.length ? '预设 · ' + projectSelected.length : '预设';
    refs.projectOpenStylePickerBtn.disabled = isLocked() || !project || !projectAllowed.length;
    refs.projectOpenStylePickerBtn.title = projectSelected.length
      ? '下一轮预设：' + projectSelected.map(preset => preset.name).join('、')
      : '为下一轮选择预设（只显示本项目任务启用的类型）';
    if (refs.projectPresetChips) {
      refs.projectPresetChips.title = projectSelected.length
        ? '下一轮预设：' + projectSelected.map(preset => preset.name).join('、')
        : '下一轮预设：默认（固定项）';
    }
  }
}

function elSpan(text) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

export function updateComposerControls() {
  const locked = isLocked();
  const task = getActiveTask();
  const project = getActiveProject();

  ensureProjectStyleSelection(project);

  // 预设 chip
  renderPresetChips(refs.newPresetChips, 'new');
  if (project) renderPresetChips(refs.projectPresetChips, 'project', project.id);
  else if (refs.projectPresetChips) refs.projectPresetChips.innerHTML = '';
  renderStyleSummary();

  /* 任务页输入区 */
  const newStatusInfo = locked
    ? { text: store.runLabel || '运行中…', cls: 'running', hint: '运行在服务端继续，离开页面不影响' }
    : { text: task ? '就绪' : '请选择任务', cls: '', hint: task && task.functions.length ? ('共 ' + task.functions.length + ' 步') : '' };
  setStatusNode(refs.newStatus, newStatusInfo.text, newStatusInfo.cls);
  refs.newRunHint.textContent = newStatusInfo.hint || '';
  refs.newRunBtn.textContent = locked ? '运行中…' : '运行';
  refs.newRunBtn.disabled = locked || !task || !task.functions.length;
  refs.openInputTemplateBtn.disabled = locked;
  refs.newModeSelect.value = store.newMode;
  refs.newModeSelect.disabled = locked;
  const newPicked = selectionSummary('new');
  refs.newPickStepsBtn.textContent = '运行步骤：' + (store.newStepSelection ? newPicked.picked + '/' + newPicked.total : '全部')
    + (store.newMode === 'step' ? ' · 逐步' : '');
  refs.newPickStepsBtn.disabled = locked || !task || !task.functions.length;
  refs.newProjectInput.disabled = false;

  /* 项目详情输入区 */
  const info = projectStatusInfo(project);
  setStatusNode(refs.projectStatus, info.text, info.cls);
  refs.projectRunHint.textContent = info.hint || '';
  let buttonText = '运行';
  if (locked) buttonText = store.runLabel || '处理中…';
  else if (project && project.activeRun) buttonText = isStepFinished(project) ? '完成' : '继续';
  refs.projectRunBtn.textContent = buttonText;
  refs.projectRunBtn.disabled = locked || !project;
  refs.projectOpenInputTemplateBtn.disabled = locked || !project;
  refs.projectModeSelect.value = project && project.activeRun ? 'step' : store.projectMode;
  refs.projectModeSelect.disabled = locked || !!(project && project.activeRun);
  const projectPicked = selectionSummary('project');
  refs.projectPickStepsBtn.textContent = '运行步骤：' + (store.projectStepSelection ? projectPicked.picked + '/' + projectPicked.total : '全部')
    + ((project && project.activeRun) ? ' · 逐步' : (store.projectMode === 'step' ? ' · 逐步' : ''));
  refs.projectPickStepsBtn.disabled = locked || !project || !!(project && project.activeRun);
  refs.stopRunBtn.classList.toggle('hidden', !(locked && store.runningProjectId));

  // 详情页头部操作按钮
  refs.deleteProjectBtn.disabled = locked || !project;
  refs.backBtn.disabled = false;

  document.body.classList.toggle('running', locked);
}

function openInputTemplatePicker(kind) {
  if (isLocked()) return;
  const current = getComposerValue(kind);
  openTemplatePicker({
    scopes: ['input', 'any'],
    currentText: current,
    title: kind === 'project' ? '套用输入模板（下一轮输入）' : '套用输入模板',
    onApply(content, mode) {
      const currentValue = getComposerValue(kind);
      const next = mode === 'append' && currentValue.trim()
        ? currentValue.replace(/\s+$/, '') + '\n\n' + content
        : content;
      setComposerValue(kind, next);
      const textarea = kind === 'project' ? refs.projectInput : refs.newProjectInput;
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
  });
}

/* ── 一次性事件绑定 ── */

let bound = false;

export function initComposer() {
  if (bound) return;
  bound = true;

  const bindInput = (textarea, kind) => {
    textarea.addEventListener('input', () => {
      const key = kind === 'project' ? projectDraftKey() : taskDraftKey();
      if (!key) return;
      if (kind === 'project') store.drafts.projects[key] = textarea.value;
      else store.drafts.tasks[key] = textarea.value;
      dirty = true;
      scheduleDrafts();
    });
    textarea.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (isLocked()) return;
        if (kind === 'project') {
          const project = getActiveProject();
          if (project && isStepWaiting(project)) runtime.runContinue();
          else runtime.runStart('project');
        } else {
          runtime.runStart('new');
        }
      }
    });
  };
  bindInput(refs.newProjectInput, 'new');
  bindInput(refs.projectInput, 'project');

  refs.newModeSelect.onchange = () => {
    store.newMode = refs.newModeSelect.value === 'step' ? 'step' : 'auto';
    runtime.renderAll();
  };
  refs.projectModeSelect.onchange = () => {
    store.projectMode = refs.projectModeSelect.value === 'step' ? 'step' : 'auto';
    runtime.renderAll();
  };

  refs.newRunBtn.onclick = () => {
    if (isLocked()) return;
    runtime.runStart('new');
  };
  refs.projectRunBtn.onclick = () => {
    if (isLocked()) return;
    const project = getActiveProject();
    if (project && isStepWaiting(project)) runtime.runContinue();
    else runtime.runStart('project');
  };
  refs.newPickStepsBtn.onclick = () => {
    if (isLocked()) return;
    runtime.openStepPicker('new');
  };
  refs.projectPickStepsBtn.onclick = () => {
    if (isLocked()) return;
    runtime.openStepPicker('project');
  };
  refs.openInputTemplateBtn.onclick = () => openInputTemplatePicker('new');
  refs.projectOpenInputTemplateBtn.onclick = () => openInputTemplatePicker('project');
  refs.stopRunBtn.onclick = () => runtime.runStop();

  refs.openStylePickerBtn.onclick = () => {
    if (isLocked()) return;
    openStylePicker('new', null, refs.openStylePickerBtn);
  };
  refs.projectOpenStylePickerBtn.onclick = () => {
    if (isLocked()) return;
    const project = getActiveProject();
    if (!project) return;
    openStylePicker('project', project.id, refs.projectOpenStylePickerBtn);
  };

  window.addEventListener('pagehide', () => flushDrafts({ beacon: true }));
}
