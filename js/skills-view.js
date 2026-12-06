/* 技能库（技能页）：全宽主从，按 role/series 筛选；加入当前任务 = 复制成新 function。 */

import { refs, el, clear, newId, formatFullTime } from './dom.js';
import { store, save, isLocked, getActiveTask, getSkills } from './state.js';
import {
  ROLES, SERIES, effectiveTaxonomy, taxonomyBadges, roleLabel, seriesLabel,
  fillRoleSelect, fillSeriesSelect, matchesTaxonomy, taxonomyCounts
} from './taxonomy.js';
import { flashStatus } from './library-actions.js';
import { runtime } from './runtime.js';

const ui = {
  search: '',
  filter: 'all', // all | sourced | series:<key> | role:<key>
  selectedId: null,
  editing: null // { isNew, draft }
};

const KIND_LABELS = { ask: '收敛 ask', fanout: '发散 fanout', panel: '合议 panel', check: '校核 check' };

function skills() {
  return getSkills();
}

function ensureSkillArray() {
  if (!store.state) return [];
  if (!Array.isArray(store.state.skills)) store.state.skills = [];
  return store.state.skills;
}

function selectedSkill() {
  return skills().find(skill => skill.id === ui.selectedId) || null;
}

function ensureSelection() {
  const all = skills();
  if (!all.some(skill => skill.id === ui.selectedId)) {
    ui.selectedId = all.length ? all[0].id : null;
  }
}

function matchesSearch(skill) {
  const keyword = ui.search.trim().toLowerCase();
  if (!keyword) return true;
  return (skill.name + ' ' + (skill.description || '') + ' ' + (skill.prompt || '') + ' ' + (skill.question || '') + ' ' + (skill.sourceTaskName || ''))
    .toLowerCase().includes(keyword);
}

function matchesFilter(skill) {
  if (ui.filter === 'sourced') return !!(skill.sourceTaskId || skill.sourceFunctionId);
  if (ui.filter.startsWith('series:')) return effectiveTaxonomy(skill, 'skill').series === ui.filter.slice(7);
  if (ui.filter.startsWith('role:')) return effectiveTaxonomy(skill, 'skill').role === ui.filter.slice(5);
  return true;
}

function visibleSkills() {
  return skills().filter(skill => matchesFilter(skill) && matchesSearch(skill));
}

/* ── 左轨 ── */

function railItem(label, count, filterValue) {
  const item = el('div', 'rail-item' + (ui.filter === filterValue ? ' active' : ''));
  item.appendChild(el('span', 'rail-name', label));
  item.appendChild(el('span', 'rail-badge', String(count)));
  item.onclick = () => {
    ui.filter = filterValue;
    renderSkillsView();
  };
  return item;
}

function renderSkillRail() {
  const all = skills();
  const counts = taxonomyCounts(all, 'skill');
  const rail = refs.skillRail;
  clear(rail);
  rail.appendChild(el('div', 'rail-section', '全部'));
  rail.appendChild(railItem('全部技能', all.length, 'all'));
  rail.appendChild(railItem('来自任务', counts.sourced, 'sourced'));
  rail.appendChild(el('div', 'rail-section', '分系 series'));
  SERIES.forEach(item => {
    rail.appendChild(railItem(item.label, counts.series[item.key] || 0, 'series:' + item.key));
  });
  rail.appendChild(el('div', 'rail-section', '角色 role'));
  ROLES.forEach(item => {
    rail.appendChild(railItem(item.label, counts.role[item.key] || 0, 'role:' + item.key));
  });
  rail.appendChild(el('div', 'rail-section', '说明'));
  rail.appendChild(el('div', 'rail-note',
    '技能是任务里的可复用节点定义。加入当前任务 = 复制成新技能实例，之后改技能库不影响已加入的旧任务。'));
}

/* ── 列表 ── */

function renderSkillList() {
  ensureSelection();
  const list = refs.skillList;
  clear(list);
  const rows = visibleSkills();
  const all = skills();
  if (!rows.length) {
    list.appendChild(el('div', 'library-empty', all.length
      ? '没有匹配的技能。试试切换分系 / 角色，或清空搜索。'
      : '技能库为空。点「+ 新建技能」，或等待后端从任务迁移技能。'));
    return;
  }
  const groups = groupSkills(rows);
  groups.forEach(group => {
    if (groups.length > 1) {
      list.appendChild(el('div', 'skill-group-head',
        group.seriesLabel + ' · ' + group.roleLabel + ' · ' + group.items.length));
    }
    group.items.forEach(skill => list.appendChild(skillRow(skill)));
  });
}

function groupSkills(rows) {
  const seriesOrder = new Map(SERIES.map((item, index) => [item.key, index]));
  const roleOrder = new Map(ROLES.map((item, index) => [item.key, index]));
  const buckets = new Map();
  rows.forEach(skill => {
    const taxonomy = effectiveTaxonomy(skill, 'skill');
    const key = taxonomy.series + '\u0000' + taxonomy.role;
    if (!buckets.has(key)) {
      buckets.set(key, {
        series: taxonomy.series,
        role: taxonomy.role,
        seriesLabel: seriesLabel(taxonomy.series),
        roleLabel: roleLabel(taxonomy.role),
        items: []
      });
    }
    buckets.get(key).items.push(skill);
  });
  const groups = Array.from(buckets.values());
  groups.sort((a, b) => (seriesOrder.get(a.series) - seriesOrder.get(b.series))
    || (roleOrder.get(a.role) - roleOrder.get(b.role)));
  groups.forEach(group => group.items.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN')));
  return groups;
}

function skillRow(skill) {
  const row = el('div', 'skill-row' + (skill.id === ui.selectedId ? ' selected' : ''));
  row.dataset.skillId = skill.id;
  const head = el('div', 'skill-row-head');
  head.appendChild(el('span', 'skill-row-name', skill.name));
  if (skill.builtin) head.appendChild(el('span', 'template-row-builtin', '内置'));
  row.appendChild(head);
  const meta = el('div', 'skill-row-meta');
  meta.appendChild(el('span', 'template-tag', KIND_LABELS[skill.kind] || '收敛 ask'));
  if (skill.sourceTaskName) meta.appendChild(el('span', 'muted', '来自 ' + skill.sourceTaskName));
  const badges = el('span', 'taxonomy-badges');
  taxonomyBadges(badges, skill, 'skill');
  meta.appendChild(badges);
  row.appendChild(meta);
  row.onclick = () => {
    if (ui.editing && !ui.editing.isNew && ui.editing.draft.id !== skill.id) {
      if (!confirm('正在编辑技能，切换会丢弃未保存修改。继续？')) return;
      ui.editing = null;
    }
    ui.selectedId = skill.id;
    ui.editing = null;
    renderSkillsView();
  };
  return row;
}

/* ── 详情 ── */

function setMeta(text) {
  refs.skillDetailMeta.textContent = text || '';
}

function section(title, hint) {
  const box = el('div', 'skill-section');
  const head = el('div', 'skill-section-head');
  head.appendChild(el('strong', null, title));
  if (hint) head.appendChild(el('span', 'muted', hint));
  box.appendChild(head);
  return box;
}

function preBlock(text) {
  const pre = el('pre', 'skill-pre');
  pre.textContent = text;
  return pre;
}

function renderSkillDetail() {
  const skill = selectedSkill();
  if (ui.editing) {
    renderSkillEditor();
    return;
  }
  hideSkillEditor();
  clear(refs.skillDetailBadges);
  clear(refs.skillDetailContent);
  if (!skill) {
    refs.skillDetailTitle.textContent = '技能';
    setMeta('从左侧列表选择技能，或点「+ 新建技能」。');
    refs.skillDetailContent.appendChild(el('div', 'library-empty',
      '技能是任务节点（function）的可复用定义：kind + 系统提示词 + 问题模板 + 产物约定。\n'
      + '“加入当前任务”会把技能复制成当前任务的一个新节点，不建立实时同步。'));
    refs.skillEditBtn.disabled = true;
    refs.skillCopyBtn.disabled = true;
    refs.skillAddToTaskBtn.disabled = true;
    refs.skillDeleteBtn.disabled = true;
    return;
  }

  refs.skillDetailTitle.textContent = skill.name;
  const taxonomy = effectiveTaxonomy(skill, 'skill');
  setMeta([
    KIND_LABELS[skill.kind] || '收敛 ask',
    roleLabel(taxonomy.role),
    seriesLabel(taxonomy.series),
    skill.sourceTaskName ? '来源：' + skill.sourceTaskName : '',
    skill.builtin ? '内置 · 只读' : '自定义',
    skill.updatedAt ? '更新 ' + formatFullTime(skill.updatedAt) : ''
  ].filter(Boolean).join(' · '));
  taxonomyBadges(refs.skillDetailBadges, skill, 'skill');
  if (skill.builtin) refs.skillDetailBadges.appendChild(el('span', 'tax-badge badge-builtin', '内置'));
  if (skill.sourceTaskId || skill.sourceFunctionId) {
    refs.skillDetailBadges.appendChild(el('span', 'tax-badge badge-source', '来自任务'));
  }

  const description = section('描述');
  description.appendChild(el('div', 'skill-desc', skill.description || '（无描述）'));
  refs.skillDetailContent.appendChild(description);

  if (skill.prompt) {
    const promptBox = section('系统提示词 prompt');
    promptBox.appendChild(preBlock(skill.prompt));
    refs.skillDetailContent.appendChild(promptBox);
  }
  if (skill.question) {
    const questionBox = section('问题模板 question');
    questionBox.appendChild(preBlock(skill.question));
    refs.skillDetailContent.appendChild(questionBox);
  }
  if (skill.decides || skill.notDecides) {
    const power = section('权限块');
    if (skill.decides) power.appendChild(el('div', 'skill-desc', '只决定：' + skill.decides));
    if (skill.notDecides) power.appendChild(el('div', 'skill-desc', '不决定：' + skill.notDecides));
    refs.skillDetailContent.appendChild(power);
  }
  if (Array.isArray(skill.lenses) && skill.lenses.length) {
    const lensBox = section('发散 lenses');
    skill.lenses.forEach(lens => lensBox.appendChild(el('div', 'skill-desc', '· ' + lens)));
    refs.skillDetailContent.appendChild(lensBox);
  }
  const artifactBox = section('产物字段');
  if (skill.writes) artifactBox.appendChild(el('div', 'skill-desc', '写出产物：' + skill.writes));
  if (skill.extract) artifactBox.appendChild(el('div', 'skill-desc', '抽取：' + skill.extract));
  if (Array.isArray(skill.reads) && skill.reads.length) {
    artifactBox.appendChild(el('div', 'skill-desc', '读取产物：' + skill.reads.join('、')));
  }
  if (!skill.writes && !skill.extract && !(Array.isArray(skill.reads) && skill.reads.length)) {
    artifactBox.appendChild(el('div', 'skill-desc muted', '（未声明产物字段；只接项目输入时可不填）'));
  }
  refs.skillDetailContent.appendChild(artifactBox);

  const locked = isLocked();
  const task = getActiveTask();
  refs.skillEditBtn.disabled = locked || skill.builtin;
  refs.skillEditBtn.title = skill.builtin ? '内置技能只读；可先「复制」为自定义技能' : '编辑技能';
  refs.skillCopyBtn.disabled = locked;
  refs.skillAddToTaskBtn.disabled = locked || !task;
  refs.skillAddToTaskBtn.title = task ? '复制成当前任务的新技能节点' : '请先在任务页选择一个任务';
  refs.skillDeleteBtn.disabled = locked || skill.builtin;
  refs.skillDeleteBtn.title = skill.builtin ? '内置技能不能删除' : '删除自定义技能';
}

/* ── 编辑 ── */

function showSkillEditor() {
  refs.skillEditor.classList.remove('hidden');
  refs.skillDetailContent.classList.add('hidden');
  refs.skillDetailBadges.classList.add('hidden');
}

function hideSkillEditor() {
  refs.skillEditor.classList.add('hidden');
  refs.skillDetailContent.classList.remove('hidden');
  refs.skillDetailBadges.classList.remove('hidden');
}

function renderSkillEditor() {
  const editing = ui.editing;
  const draft = editing.draft;
  showSkillEditor();
  refs.skillDetailTitle.textContent = editing.isNew ? '新建技能' : '编辑技能';
  setMeta(editing.isNew ? '新建后写入技能库；加入任务时复制成独立节点' : '修改技能库定义，不影响已经加入任务的旧技能实例');
  clear(refs.skillDetailBadges);
  refs.skillNameInput.value = draft.name || '';
  fillRoleSelect(refs.skillRoleSelect, draft.role);
  fillSeriesSelect(refs.skillSeriesSelect, draft.series);
  refs.skillKindSelect.value = ['ask', 'fanout', 'panel', 'check'].includes(draft.kind) ? draft.kind : 'ask';
  refs.skillDescInput.value = draft.description || '';
  refs.skillPromptTextarea.value = draft.prompt || '';
  refs.skillQuestionTextarea.value = draft.question || '';
  refs.skillEditBtn.disabled = true;
  refs.skillCopyBtn.disabled = true;
  refs.skillAddToTaskBtn.disabled = true;
  refs.skillDeleteBtn.disabled = true;
  setTimeout(() => { if (ui.editing) refs.skillNameInput.focus(); }, 0);
}

function startNewSkill() {
  if (isLocked()) { alert('运行进行中，完成后再新建技能。'); return; }
  const task = getActiveTask();
  const taxonomy = task ? effectiveTaxonomy(task, 'task') : { role: 'other', series: 'other' };
  ui.editing = {
    isNew: true,
    draft: {
      id: newId('skill'),
      name: '',
      role: taxonomy.role,
      series: taxonomy.series,
      kind: 'ask',
      description: '',
      prompt: '',
      question: '',
      decides: '',
      notDecides: '',
      lenses: [],
      writes: '',
      reads: [],
      extract: '',
      useProjectInput: true,
      builtin: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
  };
  renderSkillsView();
}

function startEditSkill() {
  const skill = selectedSkill();
  if (!skill) return;
  if (isLocked()) { alert('运行进行中，完成后再编辑技能。'); return; }
  if (skill.builtin) { alert('内置技能只读；可以先「复制」为自定义技能再编辑。'); return; }
  ui.editing = { isNew: false, draft: JSON.parse(JSON.stringify(skill)) };
  renderSkillsView();
}

function cancelSkillEditor() {
  ui.editing = null;
  renderSkillsView();
}

function saveSkillEditor() {
  if (!ui.editing) return;
  const name = refs.skillNameInput.value.trim();
  if (!name) { alert('请填写技能名称'); return; }
  const now = Date.now();
  const draft = ui.editing.draft;
  const next = {
    ...draft,
    name,
    role: refs.skillRoleSelect.value,
    series: refs.skillSeriesSelect.value,
    kind: ['ask', 'fanout', 'panel', 'check'].includes(refs.skillKindSelect.value) ? refs.skillKindSelect.value : 'ask',
    description: refs.skillDescInput.value.trim(),
    prompt: refs.skillPromptTextarea.value,
    question: refs.skillQuestionTextarea.value,
    updatedAt: now
  };
  const all = ensureSkillArray();
  const index = all.findIndex(skill => skill.id === next.id);
  if (index >= 0) all[index] = next;
  else all.push(next);
  ui.selectedId = next.id;
  ui.editing = null;
  save();
  flashStatus('已保存技能「' + next.name + '」');
  renderSkillsView();
}

/* ── 复制 / 删除 / 加入任务 ── */

function copySkill() {
  const skill = selectedSkill();
  if (!skill || isLocked()) return;
  const now = Date.now();
  let name = skill.name + '（副本）';
  let index = 0;
  while (skills().some(item => item.name === name)) {
    index += 1;
    name = skill.name + '（副本' + index + '）';
  }
  const copy = {
    ...JSON.parse(JSON.stringify(skill)),
    id: newId('skill'),
    name,
    builtin: false,
    createdAt: now,
    updatedAt: now
  };
  ensureSkillArray().push(copy);
  ui.selectedId = copy.id;
  save();
  flashStatus('已复制为自定义技能「' + name + '」');
  renderSkillsView();
}

function deleteSkill() {
  const skill = selectedSkill();
  if (!skill || isLocked()) return;
  if (skill.builtin) { alert('内置技能不能删除。'); return; }
  if (!confirm('删除技能「' + skill.name + '」？已经加入任务里的技能实例不受影响。')) return;
  store.state.skills = skills().filter(item => item.id !== skill.id);
  ui.selectedId = null;
  save();
  flashStatus('已删除技能「' + skill.name + '」');
  renderSkillsView();
}

function addSkillToTask() {
  const skill = selectedSkill();
  if (!skill || isLocked()) return;
  const task = getActiveTask();
  if (!task) { alert('请先在任务页选择一个任务，再加入技能。'); return; }
  const taxonomy = effectiveTaxonomy(skill, 'skill');
  const fn = {
    id: newId('fn'),
    key: '',
    name: skill.name || '未命名技能',
    kind: ['ask', 'fanout', 'panel', 'check'].includes(skill.kind) ? skill.kind : 'ask',
    role: taxonomy.role,
    series: taxonomy.series,
    prompt: skill.prompt || '',
    question: skill.question || '',
    inputs: [],
    useProjectInput: skill.useProjectInput !== false,
    writes: skill.writes || '',
    reads: Array.isArray(skill.reads) ? skill.reads.slice() : [],
    extract: skill.extract || '',
    rules: [],
    decides: skill.decides || '',
    notDecides: skill.notDecides || '',
    lenses: Array.isArray(skill.lenses) ? skill.lenses.slice() : [],
    onFail: null,
    reworkTargetId: null,
    final: false,
    model: '',
    maxTokens: 0,
    skillId: skill.id
  };
  task.functions.push(fn);
  task.updatedAt = Date.now();
  save();
  flashStatus('已把技能「' + skill.name + '」加入任务「' + task.name + '」');
  runtime.switchSideTab('tasks');
}

/* ── 主渲染 ── */

export function renderSkillSidePanel() {
  if (!refs.skillSideSummary) return;
  const all = skills();
  const counts = taxonomyCounts(all, 'skill');
  clear(refs.skillSideSummary);
  const total = el('div', 'side-summary-total');
  total.appendChild(el('b', null, String(all.length)));
  total.appendChild(document.createTextNode(' 个技能'));
  refs.skillSideSummary.appendChild(total);
  refs.skillSideSummary.appendChild(el('div', 'side-summary-line',
    '来自任务：' + counts.sourced + ' 个'));
  refs.skillSideSummary.appendChild(el('div', 'side-summary-line',
    '角色：' + ROLES.map(role => role.label + ' ' + (counts.role[role.key] || 0)).join(' · ')));
  refs.skillSideSummary.appendChild(el('div', 'side-summary-line',
    '分系：' + SERIES.map(series => series.label + ' ' + (counts.series[series.key] || 0)).join(' · ')));
  refs.skillSideSummary.appendChild(el('div', 'side-summary-note',
    '技能是任务节点的可复用定义；加入任务时复制，不实时同步。'));
}

export function renderSkillsView() {
  const all = skills();
  refs.skillHeroTitle.textContent = '技能库';
  refs.skillHeroSub.textContent = '技能 = 任务节点（function）的可复用定义：kind、系统提示词、问题模板与产物约定。'
    + ' 加入当前任务会复制成新节点，技能库后续改动不影响旧任务。';
  if (document.activeElement !== refs.skillSearch) refs.skillSearch.value = ui.search;
  refs.skillCountHint.textContent = all.length + ' 个技能 · 显示 ' + visibleSkills().length + ' 个';
  refs.skillNewBtn.disabled = isLocked();
  renderSkillRail();
  renderSkillList();
  renderSkillDetail();
}

export function initSkillsView() {
  refs.skillSearch.addEventListener('input', () => {
    ui.search = refs.skillSearch.value;
    renderSkillsView();
  });
  refs.skillNewBtn.onclick = () => startNewSkill();
  refs.skillEditBtn.onclick = () => startEditSkill();
  refs.skillCopyBtn.onclick = () => copySkill();
  refs.skillAddToTaskBtn.onclick = () => addSkillToTask();
  refs.skillDeleteBtn.onclick = () => deleteSkill();
  refs.skillSaveBtn.onclick = () => saveSkillEditor();
  refs.skillCancelBtn.onclick = () => cancelSkillEditor();
}
