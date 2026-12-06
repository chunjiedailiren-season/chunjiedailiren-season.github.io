/* renderAll：侧栏五个 tab、任务/技能/编排/模板/预设列表、项目墙、视图切换、头部与详情。 */

import {
  refs, el, clear, stop, formatTime, truncate
} from './dom.js';
import {
  store, getState, getTask, getActiveTask, getProject, getActiveProject,
  getSelectedTemplate, isLocked, isStepWaiting, isStepFinished, roundCount, stepCount,
  projectStatusLabel, save, setStatus, replaceProject
} from './state.js';
import { renderFunctions, renderRules } from './graph.js';
import { renderProjectDetail, resetDetailRenderState } from './messages.js';
import { renderTemplateList, renderTemplateView } from './templates-view.js';
import { renderPresetList, renderPresetView } from './presets-view.js';
import { renderSkillsView, renderSkillSidePanel, initSkillsView } from './skills-view.js';
import { renderGroupsView, renderGroupSidePanel, initGroupsView } from './groups-view.js';
import { syncComposerDrafts, updateComposerControls, forgetTaskDrafts, forgetProjectDraft } from './composer.js';
import {
  buildRoleFilter, buildSeriesFilter, matchesTaxonomy, taxonomyBadges, effectiveTaxonomy
} from './taxonomy.js';
import { runtime } from './runtime.js';
import { fetchProject, deleteProjectRequest } from './api.js';

const taskFilters = { role: 'all', series: 'all' };

/* ── 侧栏与头部 ── */

function renderHeader() {
  if (!store.state) return;
  refs.modelSelect.value = store.state.model;
  refs.modelSelect.disabled = isLocked();
  refs.statusText.textContent = isLocked()
    ? (store.runLabel || '运行中…')
    : (store.statusText || '就绪');
  refs.addTaskBtn.disabled = isLocked();
  refs.addTemplateBtn.disabled = isLocked();
  refs.addPresetBtn.disabled = isLocked();
}

function renderSideTabs() {
  if (!store.state) return;
  const tab = store.state.activeSideTab;
  const mappings = [
    ['tasks', refs.sideTabTasks, refs.sidePanelTasks],
    ['skills', refs.sideTabSkills, refs.sidePanelSkills],
    ['groups', refs.sideTabGroups, refs.sidePanelGroups],
    ['templates', refs.sideTabTemplates, refs.sidePanelTemplates],
    ['presets', refs.sideTabPresets, refs.sidePanelPresets]
  ];
  mappings.forEach(([name, tabEl, panelEl]) => {
    if (!tabEl || !panelEl) return;
    tabEl.classList.toggle('active', tab === name);
    tabEl.setAttribute('aria-selected', tab === name ? 'true' : 'false');
    panelEl.classList.toggle('hidden', tab !== name);
  });
}

/* ── 任务列表 ── */

function deleteTask(task) {
  if (!task || isLocked()) return;
  const related = store.state.projects.filter(project => project.taskId === task.id);
  const hint = related.length
    ? '删除任务「' + task.name + '」及其 ' + related.length + ' 个项目？'
    : '删除任务「' + task.name + '」？';
  if (!confirm(hint)) return;
  store.state.tasks = store.state.tasks.filter(item => item.id !== task.id);
  store.state.projects = store.state.projects.filter(project => project.taskId !== task.id);
  forgetTaskDrafts(task.id, related.map(project => project.id));
  if (related.some(project => project.id === store.state.activeProjectId)) {
    store.state.activeProjectId = null;
    resetDetailRenderState();
  }
  if (store.state.activeTaskId === task.id) {
    store.state.activeTaskId = store.state.tasks.length ? store.state.tasks[0].id : null;
    store.newStepSelection = null;
    store.projectStepSelection = null;
  }
  save();
  runtime.renderAll();
}

function visibleTasks() {
  const tasks = store.state ? store.state.tasks : [];
  return tasks.filter(task => matchesTaxonomy(task, 'task', taskFilters));
}

function renderTaskList() {
  clear(refs.taskList);
  const tasks = store.state ? store.state.tasks : [];
  if (!tasks.length) {
    refs.taskList.appendChild(el('div', 'empty', '暂无任务。点「+ 新建」建立任务；技能提示词和输入可以套用内容模板。'));
    return;
  }
  const rows = visibleTasks();
  if (!rows.length) {
    refs.taskList.appendChild(el('div', 'empty', '没有匹配的角色/分系任务。可在上方把筛选改成「全部」。'));
    return;
  }
  rows.forEach(task => {
    const item = el('div', 'item' + (task.id === store.state.activeTaskId ? ' selected' : ''));
    item.appendChild(el('div', 'item-title', task.name));
    if (task.description) item.appendChild(el('div', 'item-sub', task.description));
    const badges = el('div', 'item-badges');
    taxonomyBadges(badges, task, 'task');
    item.appendChild(badges);
    const projects = store.state.projects.filter(project => project.taskId === task.id).length;
    item.appendChild(el('div', 'item-sub',
      task.functions.length + ' 个技能 · ' + (task.rules || []).length + ' 条规则 · ' + projects + ' 个项目'));
    const actions = el('div', 'item-actions');
    const edit = el('button', 'small', '编辑');
    edit.type = 'button';
    edit.disabled = isLocked();
    edit.onclick = event => { stop(event); runtime.openTaskEditor(task); };
    const remove = el('button', 'small danger', '删除');
    remove.type = 'button';
    remove.disabled = isLocked();
    remove.onclick = event => { stop(event); deleteTask(task); };
    actions.appendChild(edit);
    actions.appendChild(remove);
    item.appendChild(actions);
    item.onclick = () => switchTask(task);
    item.oncontextmenu = event => {
      // 右键也选中任务，便于随后操作
      event.preventDefault();
      if (store.state.activeTaskId !== task.id) switchTask(task);
    };
    refs.taskList.appendChild(item);
  });
}

function switchTask(task) {
  if (!task) return;
  const changed = store.state.activeTaskId !== task.id;
  if (changed) {
    const project = getActiveProject();
    if (project && project.taskId !== task.id) {
      store.state.activeProjectId = null;
      resetDetailRenderState();
    }
    store.newStepSelection = null;
    store.projectStepSelection = null;
  }
  store.state.activeTaskId = task.id;
  store.state.activeSideTab = 'tasks';
  save();
  runtime.renderAll();
}

/* ── 任务头 ── */

function ensureFilterOptions() {
  if (refs.taskRoleFilter && refs.taskRoleFilter.options.length === 0) {
    buildRoleFilter(refs.taskRoleFilter, taskFilters.role);
    buildSeriesFilter(refs.taskSeriesFilter, taskFilters.series);
  }
  if (refs.taskRoleFilter) refs.taskRoleFilter.value = taskFilters.role;
  if (refs.taskSeriesFilter) refs.taskSeriesFilter.value = taskFilters.series;
}

function renderTaskFilters() {
  ensureFilterOptions();
  const total = store.state ? store.state.tasks.length : 0;
  const visible = visibleTasks().length;
  if (refs.taskFilterHint) {
    refs.taskFilterHint.textContent = (taskFilters.role === 'all' && taskFilters.series === 'all')
      ? total + ' 个任务'
      : '显示 ' + visible + ' / ' + total + ' 个任务';
  }
  const task = getActiveTask();
  clear(refs.taskTaxonomyBadges);
  if (task) taxonomyBadges(refs.taskTaxonomyBadges, task, 'task');
}

function renderTaskHeader() {
  const task = getActiveTask();
  clear(refs.taskActionExtra);
  if (!task) {
    refs.taskTitle.textContent = '任务';
    refs.taskMeta.textContent = '从左侧选择一个任务；技能提示词 / 问题模板可在技能编辑器里套用内容模板';
    return;
  }
  refs.taskTitle.textContent = task.name;
  const projects = store.state.projects.filter(project => project.taskId === task.id).length;
  refs.taskMeta.textContent = [
    task.functions.length + ' 个技能',
    (task.rules || []).length + ' 条规则',
    projects + ' 个项目',
    task.builtin ? '内置任务' : '手建任务'
  ].join(' · ');

  const edit = el('button', 'small', '编辑任务');
  edit.type = 'button';
  edit.disabled = isLocked();
  edit.title = '编辑任务名称、描述、角色、分系与可用预设类型';
  edit.onclick = () => runtime.openTaskEditor(task);
  const remove = el('button', 'small danger', '删除任务');
  remove.type = 'button';
  remove.disabled = isLocked();
  remove.onclick = () => deleteTask(task);
  refs.taskActionExtra.appendChild(edit);
  refs.taskActionExtra.appendChild(remove);
}

/* ── 项目墙 ── */

let projectMenuTarget = null;

function openProjectMenu(event, project) {
  projectMenuTarget = project;
  const menu = refs.projectContextMenu;
  menu.querySelector('[data-act="open"]').disabled = false;
  menu.querySelector('[data-act="rename"]').disabled = isLocked();
  menu.querySelector('[data-act="delete"]').disabled = isLocked();
  menu.classList.remove('hidden');
  menu.style.visibility = 'hidden';
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  let left = event.clientX;
  let top = event.clientY;
  if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
  if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = Math.max(8, top) + 'px';
  menu.style.visibility = '';
}

function closeProjectMenu() {
  refs.projectContextMenu.classList.add('hidden');
  projectMenuTarget = null;
}

export async function openProject(project) {
  if (!project || !store.state) return;
  const task = getTask(project.taskId);
  if (task) store.state.activeTaskId = task.id;
  store.state.activeProjectId = project.id;
  store.state.activeSideTab = 'tasks';
  store.projectStepSelection = null;
  store.projectShelf = '';
  resetDetailRenderState();
  save();
  runtime.renderAll();
  if (isLocked()) return;
  try {
    const data = await fetchProject(project.id);
    if (data && data.project) {
      if (store.state.activeProjectId !== project.id) return;
      replaceProject(data.project);
      store.projectShelf = data.shelf || '';
      runtime.renderAll();
    }
  } catch (err) {
    console.warn('刷新项目失败', err);
  }
}

export async function deleteProject(project) {
  if (!project || isLocked()) return;
  if (!confirm('删除项目「' + project.name + '」？运行记录与产物会一并删除。')) return;
  try {
    await deleteProjectRequest(project.id);
  } catch (err) {
    alert('删除项目失败：' + (err && err.message ? err.message : err));
    return;
  }
  const wasActive = store.state.activeProjectId === project.id;
  store.state.projects = store.state.projects.filter(item => item.id !== project.id);
  forgetProjectDraft(project.id);
  if (wasActive) {
    store.state.activeProjectId = null;
    resetDetailRenderState();
  }
  runtime.renderAll();
}

function projectCardStatus(project) {
  if (isStepWaiting(project)) return 'waiting';
  return project.status || 'idle';
}

function renderProjectGrid() {
  const grid = refs.projectGrid;
  const empty = refs.projectEmpty;
  clear(grid);
  const task = getActiveTask();
  if (!task) {
    empty.classList.remove('hidden');
    empty.textContent = '请先在左侧选择一个任务。';
    return;
  }
  const projects = store.state.projects
    .filter(project => project.taskId === task.id)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!projects.length) {
    empty.classList.remove('hidden');
    empty.textContent = task.functions.length
      ? '当前任务还没有项目。在下方输入内容，点「运行」创建第一个项目。'
      : '当前任务还没有技能。先在右侧「技能图」里添加节点，或到「技能」页把技能加入当前任务。';
    return;
  }
  empty.classList.add('hidden');
  const taskBadges = el('span', 'taxonomy-badges');
  taxonomyBadges(taskBadges, task, 'task');
  projects.forEach(project => {
    const status = projectCardStatus(project);
    const card = el('div', 'project-card s-' + status);
    card.appendChild(el('div', 'p-bar'));
    card.appendChild(el('div', 'p-name', project.name));
    card.appendChild(el('div', 'p-task', project.taskName || ''));
    card.appendChild(taskBadges.cloneNode(true));
    const meta = el('div', 'p-meta');
    const st = el('span', 'p-status', projectStatusLabel(project));
    meta.appendChild(st);
    meta.appendChild(el('span', null, roundCount(project) + ' 轮 · ' + stepCount(project) + ' 步'));
    meta.appendChild(el('span', 'p-time', formatTime(project.updatedAt)));
    card.appendChild(meta);
    card.onclick = () => { void openProject(project); };
    card.oncontextmenu = event => {
      event.preventDefault();
      event.stopPropagation();
      openProjectMenu(event, project);
    };
    grid.appendChild(card);
  });
}

/* ── 项目详情头 ── */

function renderProjectHeader() {
  const project = getActiveProject();
  if (!project) return;
  refs.detailName.textContent = project.name;
  refs.detailName.title = '点击重命名';
  refs.detailName.onclick = () => runtime.openProjectNameEditor(project);
  const presets = Array.isArray(project.presets) ? project.presets.map(preset => preset.name).filter(Boolean) : [];
  refs.detailMeta.textContent = [
    roundCount(project) + ' 轮',
    stepCount(project) + ' 步',
    formatTime(project.updatedAt),
    presets.length ? '预设：' + presets.join('、') : ''
  ].filter(Boolean).join(' · ');
  const status = project.activeRun ? (project.activeRun.waiting ? 'waiting' : 'running') : (project.status || 'idle');
  refs.detailStatus.className = 'status-badge ' + (status === 'idle' ? 'idle' : status);
  refs.detailStatus.textContent = project.activeRun
    ? (isStepFinished(project) ? '全部步骤完成' : (isStepWaiting(project) ? '等待确认' : '运行中'))
    : projectStatusLabel(project);
  const task = getTask(project.taskId);
  refs.detailTaskLabel.textContent = task
    ? '任务：' + task.name
    : '任务：' + (project.taskName || '已删除');
}

/* ── 视图切换 ── */

function renderCenter() {
  const tab = store.state ? store.state.activeSideTab : 'tasks';
  const project = getActiveProject();
  const showDetail = tab === 'tasks' && !!project;
  const showTask = tab === 'tasks' && !project;
  refs.taskView.classList.toggle('hidden', !showTask);
  refs.projectDetailView.classList.toggle('hidden', !showDetail);
  refs.skillView.classList.toggle('hidden', tab !== 'skills');
  refs.groupView.classList.toggle('hidden', tab !== 'groups');
  refs.templateView.classList.toggle('hidden', tab !== 'templates');
  refs.presetView.classList.toggle('hidden', tab !== 'presets');
}

export function renderHeaderStatus(text) {
  setStatus(text);
  if (refs.statusText) refs.statusText.textContent = text;
}

/* ── 总渲染 ── */

export function renderAll() {
  if (!store.state) return;
  const tab = store.state.activeSideTab;
  document.body.classList.remove('tab-tasks', 'tab-skills', 'tab-groups', 'tab-templates', 'tab-presets');
  document.body.classList.add('tab-' + tab);
  document.body.classList.toggle('running', isLocked());
  renderHeader();
  renderSideTabs();
  renderTaskList();
  renderSkillSidePanel();
  renderGroupSidePanel();
  renderTemplateList();
  renderTemplateView();
  renderPresetList();
  renderPresetView();
  renderSkillsView();
  renderGroupsView();
  renderCenter();
  renderTaskHeader();
  renderTaskFilters();
  renderProjectGrid();
  renderProjectHeader();
  if (tab === 'tasks') {
    renderFunctions();
    renderRules();
  }
  syncComposerDrafts();
  updateComposerControls();
  const project = getActiveProject();
  if (project && tab === 'tasks') renderProjectDetail(project);
}

/** 轮询期间只刷新详情，避免整页重建。 */
export function renderProjectLive() {
  if (!store.state) return;
  document.body.classList.toggle('running', isLocked());
  renderHeader();
  renderProjectHeader();
  const project = getActiveProject();
  if (project) renderProjectDetail(project);
  updateComposerControls();
}

export function switchSideTab(tab) {
  if (!store.state) return;
  if (!['tasks', 'skills', 'groups', 'templates', 'presets'].includes(tab)) return;
  if (runtime.closeStylePicker) runtime.closeStylePicker();
  store.state.activeSideTab = tab;
  if (tab === 'templates' && !getSelectedTemplate() && store.state.templates.length) {
    store.selectedTemplateId = store.state.templates[0].id;
  }
  save();
  runtime.renderAll();
}

/* ── 一次性绑定 ── */

let bound = false;

export function initViews() {
  if (bound) return;
  bound = true;
  initSkillsView();
  initGroupsView();

  refs.sideTabTasks.onclick = () => switchSideTab('tasks');
  refs.sideTabSkills.onclick = () => switchSideTab('skills');
  refs.sideTabGroups.onclick = () => switchSideTab('groups');
  refs.sideTabTemplates.onclick = () => switchSideTab('templates');
  refs.sideTabPresets.onclick = () => switchSideTab('presets');

  ensureFilterOptions();
  refs.taskRoleFilter.onchange = () => {
    taskFilters.role = refs.taskRoleFilter.value || 'all';
    renderTaskList();
    renderTaskFilters();
  };
  refs.taskSeriesFilter.onchange = () => {
    taskFilters.series = refs.taskSeriesFilter.value || 'all';
    renderTaskList();
    renderTaskFilters();
  };

  refs.backBtn.onclick = () => {
    if (!store.state) return;
    store.state.activeProjectId = null;
    store.projectStepSelection = null;
    store.projectShelf = '';
    resetDetailRenderState();
    save();
    runtime.renderAll();
  };

  refs.deleteProjectBtn.onclick = () => {
    const project = getActiveProject();
    if (project) void deleteProject(project);
  };

  refs.projectContextMenu.querySelector('[data-act="open"]').onclick = event => {
    stop(event);
    const project = projectMenuTarget;
    closeProjectMenu();
    if (project) void openProject(project);
  };
  refs.projectContextMenu.querySelector('[data-act="rename"]').onclick = event => {
    stop(event);
    const project = projectMenuTarget;
    closeProjectMenu();
    if (project) runtime.openProjectNameEditor(project);
  };
  refs.projectContextMenu.querySelector('[data-act="delete"]').onclick = event => {
    stop(event);
    const project = projectMenuTarget;
    closeProjectMenu();
    if (project) void deleteProject(project);
  };

  document.addEventListener('pointerdown', event => {
    if (!refs.projectContextMenu.classList.contains('hidden')
      && !refs.projectContextMenu.contains(event.target)) {
      closeProjectMenu();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeProjectMenu();
      const menu = document.getElementById('contextMenu');
      if (menu) menu.classList.add('hidden');
      const presetMenu = document.getElementById('presetContextMenu');
      if (presetMenu) presetMenu.classList.add('hidden');
    }
  });
  window.addEventListener('resize', closeProjectMenu);
  refs.projectGrid.addEventListener('scroll', closeProjectMenu);
}
