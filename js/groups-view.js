/* 编排页（任务组）：任务组列表 + 阶段编辑器 + 导出编排包 / runbook。 */

import { refs, el, clear, newId, stop, copyText, formatFullTime } from './dom.js';
import { store, save, isLocked, getTaskGroup, getTaskGroups } from './state.js';
import {
  ROLES, SERIES, effectiveTaxonomy, taxonomyBadges, roleLabel, seriesLabel,
  fillSeriesSelect
} from './taxonomy.js';
import { fetchOrchestration } from './api.js';
import { flashStatus } from './library-actions.js';
import { runtime } from './runtime.js';

const ui = {
  selectedId: null,
  draft: null,
  dirty: false,
  loading: false,
  previewRunbook: '',
  previewError: '',
  previewGroupId: null
};

function groups() {
  return getTaskGroups();
}

function ensureGroupArray() {
  if (!store.state) return [];
  if (!Array.isArray(store.state.taskGroups)) store.state.taskGroups = [];
  return store.state.taskGroups;
}

function tasks() {
  return store.state ? store.state.tasks || [] : [];
}

function taskById(id) {
  return tasks().find(task => task.id === id) || null;
}

function cloneStages(stages) {
  return (Array.isArray(stages) ? stages : []).map(stage => ({
    id: String(stage.id || newId('stage')),
    title: String(stage.title || '阶段'),
    role: ROLES.some(role => role.key === stage.role) ? stage.role : 'other',
    taskIds: Array.isArray(stage.taskIds) ? stage.taskIds.map(String) : []
  }));
}

function newDraft() {
  const now = Date.now();
  return {
    id: newId('group'),
    name: '',
    series: 'other',
    description: '',
    stages: [{
      id: newId('stage'),
      title: '阶段 1',
      role: 'writer',
      taskIds: []
    }],
    builtin: false,
    createdAt: now,
    updatedAt: now
  };
}

function selectedGroup() {
  return getTaskGroup(ui.selectedId);
}

function ensureSelection() {
  const all = groups();
  if (!all.some(group => group.id === ui.selectedId)) {
    ui.selectedId = all.length ? all[0].id : null;
  }
}

/* ── 列表 / 概览 ── */

function groupRow(group, { draft = false } = {}) {
  const row = el('div', 'group-row' + (ui.draft && ui.draft.id === group.id ? ' selected' : ''));
  row.dataset.groupId = group.id;
  const head = el('div', 'group-row-head');
  head.appendChild(el('span', 'group-row-name', group.name || '未命名任务组'));
  if (draft) head.appendChild(el('span', 'template-row-builtin', '未保存'));
  const badges = el('span', 'taxonomy-badges');
  taxonomyBadges(badges, group, 'group', { showRole: false });
  head.appendChild(badges);
  row.appendChild(head);
  const stageCount = Array.isArray(group.stages) ? group.stages.length : 0;
  row.appendChild(el('div', 'group-row-meta',
    stageCount + ' 阶段 · ' + (group.description || '（无描述）')));
  if (!draft) row.onclick = () => selectGroup(group);
  return row;
}

function renderGroupList() {
  ensureSelection();
  const list = refs.groupList;
  clear(list);
  const all = groups();
  const draftUnsaved = ui.draft && !all.some(group => group.id === ui.draft.id) ? ui.draft : null;
  if (!all.length && !draftUnsaved) {
    list.appendChild(el('div', 'library-empty',
      '还没有任务组。任务组是一条跨角色的互补流程：编剧任务 → 美术任务 → 导演任务。\n点「+ 新建任务组」开始编排。'));
    return;
  }
  if (draftUnsaved) list.appendChild(groupRow(draftUnsaved, { draft: true }));
  all.forEach(group => list.appendChild(groupRow(group)));
}

export function renderGroupSidePanel() {
  if (!refs.groupSideSummary) return;
  clear(refs.groupSideSummary);
  const all = groups();
  const stageCount = all.reduce((sum, group) => sum + (Array.isArray(group.stages) ? group.stages.length : 0), 0);
  const taskIds = new Set();
  all.forEach(group => (group.stages || []).forEach(stage => (stage.taskIds || []).forEach(id => taskIds.add(id))));
  const total = el('div', 'side-summary-total');
  total.appendChild(el('b', null, String(all.length)));
  total.appendChild(document.createTextNode(' 个任务组'));
  refs.groupSideSummary.appendChild(total);
  refs.groupSideSummary.appendChild(el('div', 'side-summary-line', '阶段总数：' + stageCount));
  refs.groupSideSummary.appendChild(el('div', 'side-summary-line', '引用任务：' + taskIds.size + ' 个'));
  refs.groupSideSummary.appendChild(el('div', 'side-summary-note',
    '任务组只引用任务 id，不改任务本身。导出编排包会生成给 Harness 编排者的 runbook。'));
}

/* ── 详情编辑器 ── */

function setDraftFromDom() {
  if (!ui.draft) return;
  if (refs.groupDetailTitle) ui.draft.name = refs.groupDetailTitle.value;
  if (refs.groupSeriesSelect) ui.draft.series = refs.groupSeriesSelect.value;
  if (refs.groupDescInput) ui.draft.description = refs.groupDescInput.value;
  const stageEls = refs.groupStages.querySelectorAll('.group-stage');
  const stageMap = new Map((ui.draft.stages || []).map(stage => [stage.id, stage]));
  stageEls.forEach(stageEl => {
    const stage = stageMap.get(stageEl.dataset.stageId);
    if (!stage) return;
    const titleInput = stageEl.querySelector('.stage-title-input');
    const roleSelect = stageEl.querySelector('.stage-role-select');
    if (titleInput) stage.title = titleInput.value;
    if (roleSelect) stage.role = roleSelect.value;
    const selected = [];
    stageEl.querySelectorAll('.stage-task-check').forEach(input => {
      if (input.checked) selected.push(input.value);
    });
    stage.taskIds = selected;
  });
}

function renderStages() {
  const box = refs.groupStages;
  clear(box);
  const draft = ui.draft;
  if (!draft) return;
  if (!draft.stages.length) {
    box.appendChild(el('div', 'library-empty', '还没有阶段。点「+ 添加阶段」建立第一条阶段。'));
    return;
  }
  const allTasks = tasks();
  draft.stages.forEach((stage, index) => {
    const card = el('div', 'group-stage');
    card.dataset.stageId = stage.id;
    const head = el('div', 'group-stage-head');
    head.appendChild(el('span', 'group-stage-index', String(index + 1).padStart(2, '0')));
    const titleInput = el('input', 'stage-title-input');
    titleInput.type = 'text';
    titleInput.value = stage.title || '';
    titleInput.placeholder = '阶段标题，例如：先出剧本';
    head.appendChild(titleInput);
    const roleSelect = el('select', 'stage-role-select');
    ROLES.forEach(role => {
      const option = el('option', null, role.label);
      option.value = role.key;
      roleSelect.appendChild(option);
    });
    roleSelect.value = stage.role;
    head.appendChild(roleSelect);
    const up = el('button', 'small', '↑');
    up.type = 'button';
    up.title = '上移阶段';
    up.disabled = index === 0;
    up.onclick = event => {
      stop(event);
      if (index === 0) return;
      setDraftFromDom();
      const list = ui.draft.stages;
      [list[index - 1], list[index]] = [list[index], list[index - 1]];
      ui.dirty = true;
      renderStages();
    };
    const down = el('button', 'small', '↓');
    down.type = 'button';
    down.title = '下移阶段';
    down.disabled = index === draft.stages.length - 1;
    down.onclick = event => {
      stop(event);
      if (index >= ui.draft.stages.length - 1) return;
      setDraftFromDom();
      const list = ui.draft.stages;
      [list[index + 1], list[index]] = [list[index], list[index + 1]];
      ui.dirty = true;
      renderStages();
    };
    const remove = el('button', 'small danger', '删除阶段');
    remove.type = 'button';
    remove.onclick = event => {
      stop(event);
      setDraftFromDom();
      ui.draft.stages = ui.draft.stages.filter(item => item.id !== stage.id);
      ui.dirty = true;
      renderStages();
    };
    head.appendChild(up);
    head.appendChild(down);
    head.appendChild(remove);
    card.appendChild(head);

    titleInput.addEventListener('input', () => {
      stage.title = titleInput.value;
      ui.dirty = true;
    });
    roleSelect.addEventListener('change', () => {
      stage.role = roleSelect.value;
      ui.dirty = true;
    });

    const chips = el('div', 'stage-tasks');
    if (stage.taskIds.length) {
      stage.taskIds.forEach(id => {
        const task = taskById(id);
        const chip = el('span', 'stage-task-chip', task ? task.name : '任务已删除');
        const chipRemove = el('button', 'chip-x', '×');
        chipRemove.type = 'button';
        chipRemove.title = '从本阶段移除';
        chipRemove.onclick = event => {
          stop(event);
          stage.taskIds = stage.taskIds.filter(taskId => taskId !== id);
          ui.dirty = true;
          renderStages();
        };
        chip.appendChild(chipRemove);
        chips.appendChild(chip);
      });
    } else {
      chips.appendChild(el('span', 'muted', '本阶段还未选任务'));
    }
    card.appendChild(chips);

    const picker = el('details', 'stage-task-picker');
    const summary = el('summary', null, '选择任务（' + stage.taskIds.length + '/' + allTasks.length + '）');
    picker.appendChild(summary);
    const grid = el('div', 'stage-task-grid');
    if (!allTasks.length) {
      grid.appendChild(el('div', 'muted', '任务列表为空。'));
    }
    allTasks.forEach(task => {
      const row = el('label', 'stage-task-option');
      const checkbox = el('input', 'stage-task-check');
      checkbox.type = 'checkbox';
      checkbox.value = task.id;
      checkbox.checked = stage.taskIds.includes(task.id);
      checkbox.onchange = () => {
        if (checkbox.checked) {
          if (!stage.taskIds.includes(task.id)) stage.taskIds.push(task.id);
        } else {
          stage.taskIds = stage.taskIds.filter(id => id !== task.id);
        }
        ui.dirty = true;
        setDraftFromDom();
        renderStages();
      };
      row.appendChild(checkbox);
      const main = el('span', 'stage-task-option-main');
      main.appendChild(el('span', 'stage-task-option-name', task.name));
      const badges = el('span', 'taxonomy-badges');
      taxonomyBadges(badges, task, 'task');
      main.appendChild(badges);
      row.appendChild(main);
      grid.appendChild(row);
    });
    picker.appendChild(grid);
    card.appendChild(picker);
    box.appendChild(card);
  });
}

function renderGroupDetail() {
  const draft = ui.draft;
  const hasDraft = !!draft;
  refs.groupDetail.classList.toggle('is-empty', !hasDraft);
  refs.groupSaveBtn.disabled = !hasDraft || isLocked();
  refs.groupExportBtn.disabled = !hasDraft || isLocked();
  refs.groupCopyRunbookBtn.disabled = !hasDraft || isLocked();
  refs.groupDeleteBtn.disabled = !hasDraft || isLocked();
  refs.groupStageAddBtn.disabled = !hasDraft || isLocked();
  if (!hasDraft) {
    refs.groupDetailTitle.value = '';
    refs.groupDescInput.value = '';
    fillSeriesSelect(refs.groupSeriesSelect, 'other');
    clear(refs.groupStages);
    refs.groupStages.appendChild(el('div', 'library-empty', '从左侧选择任务组，或点「+ 新建任务组」。'));
    renderPreview('');
    return;
  }
  refs.groupDetailTitle.value = draft.name || '';
  fillSeriesSelect(refs.groupSeriesSelect, draft.series);
  refs.groupDescInput.value = draft.description || '';
  renderStages();
  renderPreview(ui.previewError || ui.previewRunbook);
}

function selectGroup(group) {
  if (ui.dirty && !confirm('当前编排有未保存修改，切换会丢弃。继续？')) return;
  ui.selectedId = group.id;
  ui.draft = {
    ...JSON.parse(JSON.stringify(group)),
    stages: cloneStages(group.stages)
  };
  ui.dirty = false;
  ui.previewRunbook = '';
  ui.previewError = '';
  ui.previewGroupId = group.id;
  renderGroupList();
  renderGroupDetail();
}

function startNewGroup() {
  if (isLocked()) { alert('运行进行中，完成后再新建任务组。'); return; }
  if (ui.dirty && !confirm('当前编排有未保存修改，新建会丢弃。继续？')) return;
  ui.selectedId = null;
  ui.draft = newDraft();
  ui.dirty = true;
  ui.previewRunbook = '';
  ui.previewError = '';
  renderGroupList();
  renderGroupDetail();
  setTimeout(() => { if (refs.groupDetailTitle) refs.groupDetailTitle.focus(); }, 0);
}

function collectDraft() {
  if (!ui.draft) return null;
  setDraftFromDom();
  const name = String(ui.draft.name || '').trim();
  if (!name) { alert('请填写任务组名称'); return null; }
  const now = Date.now();
  const next = {
    ...ui.draft,
    name,
    series: refs.groupSeriesSelect.value,
    description: refs.groupDescInput.value.trim(),
    stages: cloneStages(ui.draft.stages),
    builtin: false,
    updatedAt: now
  };
  if (!Array.isArray(next.stages)) next.stages = [];
  return next;
}

function saveGroup({ silent = false } = {}) {
  const next = collectDraft();
  if (!next) return false;
  const all = ensureGroupArray();
  const index = all.findIndex(group => group.id === next.id);
  if (index >= 0) all[index] = next;
  else all.push(next);
  ui.draft = next;
  ui.selectedId = next.id;
  ui.dirty = false;
  save();
  if (!silent) flashStatus('已保存任务组「' + next.name + '」');
  renderGroupList();
  renderGroupDetail();
  return true;
}

function deleteGroup() {
  if (!ui.draft || isLocked()) return;
  const exists = groups().some(group => group.id === ui.draft.id);
  if (!exists) {
    // 新草稿：直接丢弃
    ui.draft = null;
    ui.selectedId = null;
    ui.dirty = false;
    renderGroupList();
    renderGroupDetail();
    return;
  }
  if (!confirm('删除任务组「' + ui.draft.name + '」？只删除编排，不影响任务本身。')) return;
  store.state.taskGroups = groups().filter(group => group.id !== ui.draft.id);
  ui.draft = null;
  ui.selectedId = null;
  ui.dirty = false;
  ui.previewRunbook = '';
  save();
  flashStatus('已删除任务组');
  renderGroupList();
  renderGroupDetail();
}

/* ── 编排包 / runbook ── */

function renderPreview(contentHtml) {
  const preview = refs.groupOrchestrationPreview;
  clear(preview);
  if (!contentHtml) {
    if (ui.loading) preview.appendChild(el('div', 'muted', '正在导出编排包…'));
    return;
  }
  if (ui.previewError) {
    const box = el('div', 'group-preview-error');
    box.appendChild(el('strong', null, '导出编排包失败'));
    box.appendChild(el('pre', 'group-preview-runbook', ui.previewError));
    box.appendChild(el('div', 'muted', '后端 /api/task-groups/:id/orchestration 就绪后可重试；当前编排已保存在本地 state.taskGroups。'));
    preview.appendChild(box);
    return;
  }
  const head = el('div', 'group-preview-head');
  head.appendChild(el('strong', null, 'Runbook 预览'));
  head.appendChild(el('span', 'muted', '给 Harness 编排者的完整派单说明'));
  preview.appendChild(head);
  const pre = el('pre', 'group-preview-runbook');
  pre.textContent = contentHtml;
  preview.appendChild(pre);
}

async function exportOrchestration({ forCopy = false } = {}) {
  if (!ui.draft || isLocked()) return;
  if (!saveGroup({ silent: true })) return;
  const group = selectedGroup();
  if (!group) return;
  ui.loading = true;
  ui.previewError = '';
  ui.previewRunbook = '';
  if (!forCopy) renderPreview('loading');
  try {
    const data = await fetchOrchestration(group.id);
    const runbook = data && typeof data.runbook === 'string' ? data.runbook : '';
    ui.previewRunbook = runbook;
    ui.previewError = '';
    ui.previewGroupId = group.id;
    renderPreview(runbook);
    if (forCopy) {
      const ok = await copyText(runbook);
      if (ok) flashStatus('已复制编排 runbook');
      else alert('复制 runbook 失败（浏览器未授权剪贴板），可手动从预览复制。');
    } else {
      flashStatus('已导出编排包 · runbook 已生成');
    }
  } catch (err) {
    ui.previewRunbook = '';
    ui.previewError = (err && err.message ? err.message : String(err))
      + (err && err.status ? '\nHTTP ' + err.status : '');
    renderPreview(ui.previewError);
    if (!forCopy) alert('导出编排包失败：' + (err && err.message ? err.message : err));
  } finally {
    ui.loading = false;
  }
}

async function copyRunbook() {
  if (!ui.draft || isLocked()) return;
  if (!ui.previewRunbook || ui.previewGroupId !== ui.draft.id) {
    await exportOrchestration({ forCopy: true });
    return;
  }
  const ok = await copyText(ui.previewRunbook);
  if (ok) flashStatus('已复制编排 runbook');
  else alert('复制 runbook 失败（浏览器未授权剪贴板），可手动从预览复制。');
}

/* ── 主渲染 ── */

export function renderGroupsView() {
  if (!store.state) return;
  refs.groupHeroTitle.textContent = '编排';
  refs.groupHeroSub.textContent = '任务组 = 跨角色的互补流程：阶段按顺序执行，同阶段内任务可并行/互补。'
    + ' 任务组只引用任务 id；导出编排包会生成给 Harness 编排者的 runbook。';
  refs.groupNewBtn.disabled = isLocked();
  const draftUnsaved = ui.draft && !groups().some(group => group.id === ui.draft.id);
  refs.groupCountHint.textContent = groups().length + ' 个任务组'
    + (draftUnsaved ? ' · 1 个未保存草稿' : '')
    + ' · 显示 ' + (groups().length + (draftUnsaved ? 1 : 0)) + ' 组';
  renderGroupList();
  if (!ui.draft && groups().length) {
    const group = selectedGroup() || groups()[0];
    if (group) {
      ui.selectedId = group.id;
      ui.draft = { ...JSON.parse(JSON.stringify(group)), stages: cloneStages(group.stages) };
      ui.dirty = false;
      renderGroupList();
    }
  }
  renderGroupDetail();
}

export function initGroupsView() {
  refs.groupNewBtn.onclick = () => startNewGroup();
  refs.groupStageAddBtn.onclick = () => {
    if (!ui.draft) return;
    setDraftFromDom();
    ui.draft.stages.push({
      id: newId('stage'),
      title: '阶段 ' + (ui.draft.stages.length + 1),
      role: 'writer',
      taskIds: []
    });
    ui.dirty = true;
    renderStages();
  };
  const markDirty = () => { ui.dirty = true; };
  refs.groupDetailTitle.addEventListener('input', () => {
    if (ui.draft) ui.draft.name = refs.groupDetailTitle.value;
    markDirty();
  });
  refs.groupSeriesSelect.addEventListener('change', () => {
    if (ui.draft) ui.draft.series = refs.groupSeriesSelect.value;
    markDirty();
  });
  refs.groupDescInput.addEventListener('input', () => {
    if (ui.draft) ui.draft.description = refs.groupDescInput.value;
    markDirty();
  });
  refs.groupSaveBtn.onclick = () => saveGroup();
  refs.groupDeleteBtn.onclick = () => deleteGroup();
  refs.groupExportBtn.onclick = () => { void exportOrchestration(); };
  refs.groupCopyRunbookBtn.onclick = () => { void copyRunbook(); };
}
