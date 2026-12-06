/* 内容模板库（模板页）：列表/正文主从文档库 + 内联编辑 + 导入导出。 */

import { refs, el, clear, formatFullTime } from './dom.js';
import { store, save, isLocked } from './state.js';
import {
  TEMPLATE_SCOPES, scopeLabel, scopeShort, templateVariables,
  duplicateTemplate, deleteTemplate, openTemplateImportDialog, openTemplateExportDialog,
  flashStatus
} from './library-actions.js';
import {
  effectiveTaxonomy, taxonomyBadges, matchesTaxonomy,
  buildRoleFilter, buildSeriesFilter, fillRoleSelect, fillSeriesSelect
} from './taxonomy.js';
import { runtime } from './runtime.js';

const ui = {
  search: '',
  filter: 'all', // all | builtin | custom | cat:<分类>
  roleFilter: 'all',
  seriesFilter: 'all',
  sort: 'recent',
  selectedId: null,
  editing: null // { draft, isNew }
};

function templates() {
  return store.state ? store.state.templates || [] : [];
}

function allCategories() {
  const counts = new Map();
  templates().forEach(template => {
    const category = template.category || '通用';
    counts.set(category, (counts.get(category) || 0) + 1);
  });
  return Array.from(counts.entries()).sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-CN'));
}

function matchesFilter(template) {
  if (ui.filter === 'builtin') return template.builtin === true;
  if (ui.filter === 'custom') return template.builtin !== true;
  if (ui.filter.startsWith('cat:')) return (template.category || '通用') === ui.filter.slice(4);
  return true;
}
function matchesSearch(template) {
  const keyword = ui.search.trim().toLowerCase();
  if (!keyword) return true;
  return (template.name + ' ' + (template.category || '') + ' ' + (template.description || '') + ' ' + (template.content || ''))
    .toLowerCase().includes(keyword);
}

function visibleTemplates() {
  const list = templates().filter(template => matchesFilter(template)
    && matchesSearch(template)
    && matchesTaxonomy(template, 'template', { role: ui.roleFilter, series: ui.seriesFilter }));
  list.sort((a, b) => {
    if (ui.sort === 'name') return String(a.name).localeCompare(String(b.name), 'zh-CN');
    if (ui.sort === 'category') {
      const byCategory = String(a.category || '').localeCompare(String(b.category || ''), 'zh-CN');
      return byCategory !== 0 ? byCategory : String(a.name).localeCompare(String(b.name), 'zh-CN');
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
  return list;
}

function selectedTemplate() {
  return templates().find(template => template.id === ui.selectedId) || null;
}

function ensureSelection() {
  const all = templates();
  if (!all.some(template => template.id === ui.selectedId)) {
    ui.selectedId = all.length ? all[0].id : null;
  }
  if (ui.selectedId) store.selectedTemplateId = ui.selectedId;
}

/* ── 左轨 ── */

function railItem(label, count, filterValue, color) {
  const item = el('div', 'rail-item' + (ui.filter === filterValue ? ' active' : ''));
  if (color) {
    const line = el('span', 'rail-dot-line');
    line.style.background = color;
    item.appendChild(line);
  }
  item.appendChild(el('span', 'rail-name', label));
  item.appendChild(el('span', 'rail-badge', String(count)));
  item.onclick = () => {
    ui.filter = filterValue;
    renderTemplateList();
    renderTemplateView();
  };
  return item;
}

export function renderTemplateList() {
  const all = templates();
  const builtins = all.filter(template => template.builtin);
  const customs = all.filter(template => !template.builtin);
  const rail = refs.templateCategoryList;
  clear(rail);
  if (document.activeElement !== refs.templateSearch) {
    refs.templateSearch.value = ui.search;
  }
  rail.appendChild(el('div', 'rail-section', '来源'));
  rail.appendChild(railItem('全部模板', all.length, 'all'));
  rail.appendChild(railItem('内置模板', builtins.length, 'builtin'));
  rail.appendChild(railItem('自定义模板', customs.length, 'custom'));
  const categories = allCategories();
  if (categories.length) {
    rail.appendChild(el('div', 'rail-section', '分类'));
    categories.forEach(([category, count]) => {
      rail.appendChild(railItem(category, count, 'cat:' + category));
    });
  }
  rail.appendChild(el('div', 'rail-section', '说明'));
  rail.appendChild(el('div', 'rail-note',
    '模板是可复用的内容结构（分节 / 变量 / 示例），不是流程图。套用是复制正文：模板改动不影响已经套用的技能或输入。'));
  if (refs.templateCountHint) {
    refs.templateCountHint.textContent = all.length + ' 个模板 · 内置 ' + builtins.length
      + ' · 自定义 ' + customs.length;
  }
}

/* ── 列表 ── */

function templateRow(template) {
  const row = el('div', 'template-row' + (template.id === ui.selectedId ? ' selected' : ''));
  row.dataset.templateId = template.id;
  const head = el('div', 'template-row-head');
  head.appendChild(el('span', 'template-row-name', template.name));
  if (template.builtin) head.appendChild(el('span', 'template-row-builtin', '内置'));
  row.appendChild(head);
  const meta = el('div', 'template-row-meta');
  meta.appendChild(el('span', 'template-tag', template.category || '通用'));
  meta.appendChild(el('span', 'template-scope-tag', 'scope:' + scopeShort(template.scope)));
  const badges = el('span', 'taxonomy-badges');
  taxonomyBadges(badges, template, 'template');
  meta.appendChild(badges);
  if (isLocked()) meta.appendChild(el('span', 'muted', '运行中只读'));
  row.appendChild(meta);
  row.onclick = () => {
    if (ui.editing) {
      if (!confirm('正在编辑模板，切换会丢弃未保存的修改。继续？')) return;
      ui.editing = null;
    }
    ui.selectedId = template.id;
    store.selectedTemplateId = template.id;
    renderTemplateView();
  };
  return row;
}

function renderList() {
  const rows = visibleTemplates();
  const list = refs.templateList;
  clear(list);
  if (!rows.length) {
    refs.templateEmpty.classList.remove('hidden');
    refs.templateEmpty.textContent = templates().length
      ? '没有匹配的模板。试试切换来源/分类，或清空搜索。'
      : '模板库为空：点「+ 新建模板」写一份，或从 JSON 导入。';
    return;
  }
  refs.templateEmpty.classList.add('hidden');
  rows.forEach(template => list.appendChild(templateRow(template)));
}

/* ── 详情 / 内联编辑 ── */

function setDetailMeta(template) {
  if (!template) {
    refs.templateDetailMeta.textContent = '';
    return;
  }
  refs.templateDetailMeta.textContent = [
    template.category || '通用',
    'scope:' + scopeShort(template.scope) + '（' + scopeLabel(template.scope) + '）',
    template.builtin ? '内置 · 只读' : '自定义',
    template.content.length + ' 字',
    template.updatedAt ? '更新 ' + formatFullTime(template.updatedAt) : ''
  ].filter(Boolean).join(' · ');
}

function renderVariables(container, content) {
  clear(container);
  const variables = templateVariables(content);
  if (!variables.length) {
    container.appendChild(el('span', 'muted', '正文里没有引擎变量。'));
    return;
  }
  container.appendChild(el('span', 'template-variables-label', '变量'));
  variables.forEach(variable => container.appendChild(el('span', 'variable-chip', variable)));
}

function showEditor(template) {
  const editing = ui.editing;
  const draft = editing.draft;
  refs.templateDetailTitle.textContent = editing.isNew ? '新建内容模板' : '编辑内容模板';
  refs.templateDetailMeta.textContent = editing.isNew
    ? '正文必填；可含 {user_input} {input} {out:名称} {step:N} {lens} {presets}'
    : (template && template.builtin ? '内置模板只读' : '内联编辑；保存后立即写入模板库');
  refs.templateDetailActions.classList.add('hidden');
  refs.templateDetailContent.classList.add('hidden');
  refs.templateDetailExample.classList.add('hidden');
  refs.templateVariables.classList.add('hidden');
  refs.templateEditor.classList.remove('hidden');
  clear(refs.templateTaxonomyBadges);
  refs.templateNameInput.value = draft.name || '';
  refs.templateDescInput.value = draft.description || '';
  refs.templateCategoryInput.value = draft.category || '通用';
  refs.templateScopeSelect.value = TEMPLATE_SCOPES[draft.scope] ? draft.scope : 'prompt';
  const taxonomy = effectiveTaxonomy(draft, 'template');
  fillRoleSelect(refs.templateRoleSelect, taxonomy.role);
  fillSeriesSelect(refs.templateSeriesSelect, taxonomy.series);
  refs.templateContentTextarea.value = draft.content || '';
  refs.templateExampleTextarea.value = draft.example || '';
  refs.templateContentTextarea.focus();
}

function hideEditor() {
  refs.templateEditor.classList.add('hidden');
  refs.templateDetailActions.classList.remove('hidden');
  refs.templateDetailContent.classList.remove('hidden');
  refs.templateVariables.classList.remove('hidden');
}

function renderDetail() {
  ensureSelection();
  const template = selectedTemplate();
  if (ui.editing) {
    showEditor(template);
    return;
  }
  hideEditor();
  if (!template) {
    refs.templateDetailTitle.textContent = '内容模板';
    refs.templateDetailMeta.textContent = '从左侧列表选择模板，或点「+ 新建模板」。';
    clear(refs.templateTaxonomyBadges);
    clear(refs.templateDetailContent);
    refs.templateDetailContent.appendChild(el('div', 'library-empty',
      '模板是可复用的内容结构：一段带分节 / 变量 / 示例的正文。\n套用到技能提示词、问题模板或项目输入时，复制的是正文。'));
    refs.templateDetailExample.classList.add('hidden');
    refs.templateVariables.classList.add('hidden');
    refs.templateEditBtn.disabled = true;
    refs.templateCopyBtn.disabled = true;
    refs.templateDeleteBtn.disabled = true;
    refs.templateExportBtn.disabled = true;
    return;
  }

  refs.templateDetailTitle.textContent = template.name;
  setDetailMeta(template);
  clear(refs.templateTaxonomyBadges);
  taxonomyBadges(refs.templateTaxonomyBadges, template, 'template');
  refs.templateDetailContent.textContent = template.content;
  if (template.example && template.example.trim()) {
    refs.templateDetailExample.classList.remove('hidden');
    refs.templateDetailExample.textContent = '';
    refs.templateDetailExample.appendChild(el('div', 'template-example-label', '示例（只展示，不参与套用）'));
    const pre = el('pre', 'template-example-content');
    pre.textContent = template.example;
    refs.templateDetailExample.appendChild(pre);
  } else {
    refs.templateDetailExample.classList.add('hidden');
  }
  refs.templateVariables.classList.remove('hidden');
  renderVariables(refs.templateVariables, template.content);

  const locked = isLocked();
  refs.templateEditBtn.disabled = locked || template.builtin;
  refs.templateEditBtn.title = template.builtin ? '内置模板只读；可先「复制」为自定义模板' : '在详情区编辑模板';
  refs.templateCopyBtn.disabled = locked;
  refs.templateCopyBtn.title = '复制为自定义模板';
  refs.templateDeleteBtn.disabled = locked || template.builtin;
  refs.templateDeleteBtn.title = template.builtin ? '内置模板不能删除' : '删除自定义模板';
  refs.templateExportBtn.disabled = false;
}

/* ── 编辑动作 ── */

function startNewTemplate() {
  if (isLocked()) {
    alert('运行进行中，完成后再新建模板。');
    return;
  }
  const now = Date.now();
  ui.editing = {
    isNew: true,
    draft: {
      id: 'ctpl_' + now.toString(36) + Math.random().toString(36).slice(2, 7),
      name: '',
      description: '',
      category: '通用',
      scope: 'prompt',
      role: 'other',
      series: 'other',
      content: '',
      example: '',
      builtin: false,
      createdAt: now,
      updatedAt: now
    }
  };
  renderTemplateView();
}

function startEditTemplate() {
  const template = selectedTemplate();
  if (!template) return;
  if (isLocked()) {
    alert('运行进行中，完成后再编辑模板。');
    return;
  }
  if (template.builtin) {
    alert('内置模板只读；可以先「复制」为自定义模板再编辑。');
    return;
  }
  ui.editing = {
    isNew: false,
    draft: {
      id: template.id,
      name: template.name,
      description: template.description || '',
      category: template.category || '通用',
      scope: template.scope || 'prompt',
      role: effectiveTaxonomy(template, 'template').role,
      series: effectiveTaxonomy(template, 'template').series,
      content: template.content || '',
      example: template.example || '',
      builtin: false,
      createdAt: template.createdAt || Date.now(),
      updatedAt: template.updatedAt || Date.now()
    }
  };
  renderTemplateView();
}

function saveEditor() {
  if (!ui.editing) return;
  const name = refs.templateNameInput.value.trim();
  const content = refs.templateContentTextarea.value;
  if (!name) { alert('请填写模板名称'); return; }
  if (!content.trim()) { alert('模板正文不能为空'); return; }
  const now = Date.now();
  const existing = !ui.editing.isNew ? ui.editing.draft : null;
  const next = {
    id: existing ? existing.id : ui.editing.draft.id,
    name,
    description: refs.templateDescInput.value.trim(),
    category: refs.templateCategoryInput.value.trim() || '通用',
    scope: TEMPLATE_SCOPES[refs.templateScopeSelect.value] ? refs.templateScopeSelect.value : 'prompt',
    role: refs.templateRoleSelect.value,
    series: refs.templateSeriesSelect.value,
    content,
    example: refs.templateExampleTextarea.value.trim(),
    builtin: false,
    createdAt: existing ? (existing.createdAt || now) : now,
    updatedAt: now
  };
  // 保留服务端可能追加的未知字段，PUT 回状态时不能被编辑器丢掉。
  const merged = existing ? { ...existing, ...next } : next;
  if (ui.editing.isNew) {
    store.state.templates.push(merged);
  } else {
    const index = store.state.templates.findIndex(template => template.id === merged.id);
    if (index >= 0) store.state.templates[index] = merged;
    else store.state.templates.push(merged);
  }
  ui.selectedId = merged.id;
  store.selectedTemplateId = merged.id;
  ui.editing = null;
  save();
  flashStatus('已保存内容模板「' + merged.name + '」');
  renderTemplateView();
}

function cancelEditor() {
  ui.editing = null;
  ensureSelection();
  renderTemplateView();
}

/* ── 主区渲染 ── */

export function renderTemplateView() {
  const all = templates();
  refs.templateHeroTitle.textContent = '内容模板库';
  refs.templateHeroSub.textContent = '模板是可复用的内容结构（分节 / 变量 / 示例），用于统一提示词、问题模板或输入的正文结构；它不是流程图，也不用于创建任务。'
    + ' 套用是复制正文：模板改动不影响已经套用的技能或输入。';

  if (document.activeElement !== refs.templateSearch) refs.templateSearch.value = ui.search;
  refs.templateBuiltinFilter.value = ['builtin', 'custom'].includes(ui.filter) ? ui.filter : 'all';
  refs.templateSortSelect.value = ui.sort;
  if (refs.templateRoleFilter) refs.templateRoleFilter.value = ui.roleFilter;
  if (refs.templateSeriesFilter) refs.templateSeriesFilter.value = ui.seriesFilter;
  renderList();
  renderDetail();

  const locked = isLocked();
  refs.templateNewBtn.disabled = locked;
  refs.addTemplateBtn.disabled = locked;
  if (!all.length && !ui.editing) {
    refs.templateDetailTitle.textContent = '内容模板';
  }
}

/* ── 初始化 ── */

let bound = false;

export function initTemplatesView() {
  if (bound) return;
  bound = true;

  const openNew = () => startNewTemplate();
  refs.addTemplateBtn.onclick = openNew;
  refs.templateNewBtn.onclick = openNew;
  refs.templateImportBtn.onclick = () => openTemplateImportDialog({
    onImported(template) {
      ui.selectedId = template.id;
      store.selectedTemplateId = template.id;
      ui.editing = null;
      renderTemplateView();
    }
  });
  refs.templateRailImportBtn.onclick = () => openTemplateImportDialog({
    onImported(template) {
      ui.selectedId = template.id;
      store.selectedTemplateId = template.id;
      ui.editing = null;
      renderTemplateView();
    }
  });

  refs.templateSearch.addEventListener('input', () => {
    ui.search = refs.templateSearch.value;
    renderTemplateView();
  });
  refs.templateBuiltinFilter.addEventListener('change', () => {
    ui.filter = refs.templateBuiltinFilter.value;
    renderTemplateList();
    renderTemplateView();
  });
  refs.templateSortSelect.addEventListener('change', () => {
    ui.sort = refs.templateSortSelect.value;
    renderTemplateView();
  });
  if (refs.templateRoleFilter) {
    buildRoleFilter(refs.templateRoleFilter, ui.roleFilter);
    refs.templateRoleFilter.addEventListener('change', () => {
      ui.roleFilter = refs.templateRoleFilter.value;
      renderTemplateView();
    });
  }
  if (refs.templateSeriesFilter) {
    buildSeriesFilter(refs.templateSeriesFilter, ui.seriesFilter);
    refs.templateSeriesFilter.addEventListener('change', () => {
      ui.seriesFilter = refs.templateSeriesFilter.value;
      renderTemplateView();
    });
  }

  refs.templateEditBtn.onclick = () => startEditTemplate();
  refs.templateCopyBtn.onclick = () => {
    const template = selectedTemplate();
    if (!template) return;
    const copy = duplicateTemplate(template);
    if (copy) {
      ui.selectedId = copy.id;
      store.selectedTemplateId = copy.id;
      renderTemplateView();
    }
  };
  refs.templateDeleteBtn.onclick = () => {
    const template = selectedTemplate();
    if (!template) return;
    if (deleteTemplate(template)) {
      const remaining = templates();
      ui.selectedId = remaining.length ? remaining[0].id : null;
      if (ui.selectedId) store.selectedTemplateId = ui.selectedId;
      renderTemplateView();
    }
  };
  refs.templateExportBtn.onclick = () => {
    const template = selectedTemplate();
    if (template) openTemplateExportDialog(template);
  };

  refs.templateSaveBtn.onclick = () => saveEditor();
  refs.templateCancelBtn.onclick = () => cancelEditor();
  refs.templateContentTextarea.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault();
      saveEditor();
    }
  });

  // 从已保存的选中项恢复
  if (store.selectedTemplateId) ui.selectedId = store.selectedTemplateId;
}

/** 供其他模块（如导入后）触发的选中/编辑入口。 */
export function selectTemplate(templateId) {
  ui.selectedId = templateId;
  if (templateId) store.selectedTemplateId = templateId;
  ui.editing = null;
  renderTemplateView();
}

export function newContentTemplate() {
  startNewTemplate();
}
