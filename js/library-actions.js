/* 内容模板全局动作：模板选择器、存为模板、导入导出、复制删除；以及风格库批量操作。 */

import { refs, el, clear, newId, copyText, formatFullTime } from './dom.js';
import { store, save, isLocked } from './state.js';
import { openDialog } from './dialogs.js';
import { normalizeRole, normalizeSeries } from './taxonomy.js';
import { runtime } from './runtime.js';

export const TEMPLATE_SCOPES = {
  prompt: { label: '系统提示词', short: 'prompt', hint: '套用到技能的系统提示词' },
  question: { label: '问题模板', short: 'question', hint: '套用到技能的问题模板' },
  input: { label: '项目输入', short: 'input', hint: '套用到新建项目 / 项目详情的输入框' },
  any: { label: '通用', short: 'any', hint: '任何位置都可以套用' }
};

export function scopeLabel(scope) {
  return (TEMPLATE_SCOPES[scope] || TEMPLATE_SCOPES.prompt).label;
}

export function scopeShort(scope) {
  return (TEMPLATE_SCOPES[scope] || TEMPLATE_SCOPES.prompt).short;
}

/** 提取正文里的引擎变量（display 用）。 */
export function templateVariables(content) {
  const matched = String(content || '').match(/\{[a-z_:]+[^}]*\}/g) || [];
  return Array.from(new Set(matched));
}

export function templatesForScope(scopes) {
  if (!store.state) return [];
  const list = Array.isArray(scopes) && scopes.length ? scopes : ['any'];
  return (store.state.templates || []).filter(template => list.includes(template.scope) || template.scope === 'any');
}

/* ── 非阻塞反馈 ── */

let flashTimer = null;

export function flashStatus(text, ms = 2600) {
  if (flashTimer) {
    clearTimeout(flashTimer);
    flashTimer = null;
  }
  if (store.running) return;
  runtime.setStatus(text);
  runtime.renderAll();
  flashTimer = setTimeout(() => {
    flashTimer = null;
    if (!store.running && store.statusText === text) {
      runtime.setStatus('就绪');
      runtime.renderAll();
    }
  }, ms);
}

/* ── 选择器对话框小工具 ── */

function field(labelText, node, hint) {
  const wrap = el('div', 'field');
  if (labelText) wrap.appendChild(el('label', 'field-label', labelText));
  wrap.appendChild(node);
  if (hint) wrap.appendChild(el('div', 'hint', hint));
  return wrap;
}

function textInput(value, placeholder) {
  const node = el('input');
  node.type = 'text';
  node.value = value == null ? '' : String(value);
  if (placeholder) node.placeholder = placeholder;
  return node;
}

function textArea(value, placeholder, cls) {
  const node = el('textarea', cls || '');
  node.value = value == null ? '' : String(value);
  if (placeholder) node.placeholder = placeholder;
  node.spellcheck = false;
  return node;
}

function scopeSelect(value) {
  const node = el('select');
  Object.entries(TEMPLATE_SCOPES).forEach(([key, meta]) => {
    const option = el('option', null, meta.label + ' · ' + meta.short);
    option.value = key;
    node.appendChild(option);
  });
  node.value = TEMPLATE_SCOPES[value] ? value : 'prompt';
  return node;
}

/* ── 内容模板选择器（#templatePickerDialog） ── */

const picker = {
  open: false,
  scopes: ['any'],
  currentText: '',
  onApply: null,
  title: '套用模板',
  search: '',
  category: 'all',
  selectedId: null,
  bound: false
};

function ensurePickerBound() {
  if (picker.bound) return;
  picker.bound = true;
  refs.templatePickerCloseBtn.onclick = () => closeTemplatePicker();
  refs.templatePickerCancelBtn.onclick = () => closeTemplatePicker();
  refs.templatePickerSearch.addEventListener('input', () => {
    picker.search = refs.templatePickerSearch.value;
    renderTemplatePicker();
  });
  refs.templatePickerCategory.addEventListener('change', () => {
    picker.category = refs.templatePickerCategory.value;
    renderTemplatePicker();
  });
  refs.templatePickerReplaceBtn.onclick = () => applyTemplatePicker('replace');
  refs.templatePickerAppendBtn.onclick = () => applyTemplatePicker('append');
  refs.templatePickerDialog.addEventListener('close', () => {
    picker.open = false;
    picker.onApply = null;
  });
  refs.templatePickerDialog.addEventListener('cancel', () => {
    // 交给原生 Esc 关闭；close 事件里清理。
  });
}

function closeTemplatePicker() {
  if (!refs.templatePickerDialog) return;
  if (refs.templatePickerDialog.open) refs.templatePickerDialog.close();
  picker.open = false;
  picker.onApply = null;
}

function pickerCandidates() {
  const keyword = picker.search.trim().toLowerCase();
  return templatesForScope(picker.scopes)
    .filter(template => picker.category === 'all' || template.category === picker.category)
    .filter(template => {
      if (!keyword) return true;
      return (template.name + ' ' + (template.category || '') + ' ' + (template.description || '') + ' ' + template.content)
        .toLowerCase().includes(keyword);
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function renderTemplatePicker() {
  if (!picker.open) return;
  const candidates = pickerCandidates();
  if (!candidates.some(template => template.id === picker.selectedId)) {
    picker.selectedId = candidates.length ? candidates[0].id : null;
  }
  refs.templatePickerTitle.textContent = picker.title;
  if (document.activeElement !== refs.templatePickerSearch) {
    refs.templatePickerSearch.value = picker.search;
  }

  // 分类下拉
  const categories = Array.from(new Set(templatesForScope(picker.scopes).map(template => template.category || '通用')))
    .sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
  refs.templatePickerCategory.innerHTML = '';
  const allOption = el('option', null, '全部分类');
  allOption.value = 'all';
  refs.templatePickerCategory.appendChild(allOption);
  categories.forEach(category => {
    const option = el('option', null, category);
    option.value = category;
    refs.templatePickerCategory.appendChild(option);
  });
  refs.templatePickerCategory.value = categories.includes(picker.category) ? picker.category : 'all';

  // 列表
  const list = refs.templatePickerList;
  clear(list);
  if (!candidates.length) {
    list.appendChild(el('div', 'library-empty', '没有可套用的模板。可先在模板库新建，或在字段上「存为模板」。'));
  }
  candidates.forEach(template => {
    const row = el('div', 'template-picker-row' + (template.id === picker.selectedId ? ' selected' : ''));
    row.dataset.templateId = template.id;
    row.appendChild(el('div', 'tpl-picker-name', template.name));
    const meta = el('div', 'tpl-picker-meta');
    meta.appendChild(el('span', 'tpl-picker-cat', template.category || '通用'));
    meta.appendChild(el('span', 'tpl-picker-scope', scopeShort(template.scope)));
    if (template.builtin) meta.appendChild(el('span', 'tpl-picker-builtin', '内置'));
    row.appendChild(meta);
    row.onclick = () => {
      picker.selectedId = template.id;
      renderTemplatePicker();
    };
    row.ondblclick = () => {
      picker.selectedId = template.id;
      applyTemplatePicker('replace');
    };
    list.appendChild(row);
  });

  // 预览
  const selected = (store.state.templates || []).find(template => template.id === picker.selectedId) || null;
  refs.templatePickerMeta.textContent = selected
    ? [
      selected.category || '通用',
      scopeLabel(selected.scope),
      selected.builtin ? '内置模板' : '自定义模板',
      '正文 ' + selected.content.length + ' 字',
      selected.updatedAt ? '更新 ' + formatFullTime(selected.updatedAt) : ''
    ].filter(Boolean).join(' · ')
    : '选择一个模板查看正文';
  refs.templatePickerPreview.textContent = selected ? selected.content : '';
  clear(refs.templatePickerVariables);
  if (selected) {
    const variables = templateVariables(selected.content);
    variables.forEach(variable => refs.templatePickerVariables.appendChild(el('span', 'variable-chip', variable)));
    if (!variables.length) refs.templatePickerVariables.appendChild(el('span', 'muted', '正文里没有引擎变量'));
  }

  const hasCurrent = String(picker.currentText || '').trim() !== '';
  refs.templatePickerAppendBtn.classList.toggle('hidden', !hasCurrent);
  refs.templatePickerAppendBtn.disabled = !selected;
  refs.templatePickerReplaceBtn.disabled = !selected;
  refs.templatePickerReplaceBtn.classList.add('primary');
  refs.templatePickerHint.textContent = '套用会复制正文到字段，模板改动不影响已经套用的内容。当前字段'
    + (hasCurrent ? '已有内容，可替换或追加。' : '为空，默认替换。');
}

function applyTemplatePicker(mode) {
  const template = (store.state.templates || []).find(item => item.id === picker.selectedId);
  if (!template) return;
  const onApply = picker.onApply;
  const content = template.content;
  closeTemplatePicker();
  if (typeof onApply === 'function') {
    try {
      onApply(content, mode === 'append' ? 'append' : 'replace', template);
    } catch (err) {
      console.error(err);
      alert('套用模板失败：' + (err && err.message ? err.message : err));
      return;
    }
  }
  flashStatus('已套用模板「' + template.name + '」');
}

/**
 * 打开内容模板选择器。
 * @param {{scopes?:string[], currentText?:string, title?:string,
 *          onApply?:(content:string, mode:'replace'|'append', template:object)=>void}} options
 */
export function openTemplatePicker(options = {}) {
  ensurePickerBound();
  picker.open = true;
  picker.scopes = Array.isArray(options.scopes) && options.scopes.length ? options.scopes : ['any'];
  picker.currentText = String(options.currentText || '');
  picker.onApply = typeof options.onApply === 'function' ? options.onApply : null;
  picker.title = options.title || '套用模板';
  picker.search = '';
  picker.category = 'all';
  picker.selectedId = null;
  renderTemplatePicker();
  if (!refs.templatePickerDialog.open) {
    refs.templatePickerDialog.showModal();
  }
  setTimeout(() => {
    if (refs.templatePickerDialog.open) refs.templatePickerSearch.focus();
  }, 0);
}

/* ── 存为模板 ── */

/**
 * 把一段正文另存为自定义内容模板。
 * @param {{content:string, scope?:string, nameHint?:string, onCreated?:Function}} options
 */
export function openSaveTextAsTemplateDialog(options = {}) {
  if (isLocked()) {
    alert('运行进行中，完成后再保存模板。');
    return;
  }
  const content = String(options.content == null ? '' : options.content);
  if (!content.trim()) {
    alert('当前字段为空，没有可保存的正文。');
    return;
  }
  const defaultScope = TEMPLATE_SCOPES[options.scope] ? options.scope : 'prompt';
  const nameInput = textInput(options.nameHint || '', '模板名称，例如：镜头卡·九行');
  const categoryInput = textInput('', '分类，例如：影视分镜');
  const scope = scopeSelect(defaultScope);
  const descInput = textArea('', '一句话说明这段内容结构解决什么问题', 'short');
  const contentArea = textArea(content, '', 'tall');
  const exampleArea = textArea('', '可选：给一段使用示例（只展示，不参与套用）', 'short');

  openDialog({
    title: '存为内容模板',
    wide: true,
    build(container) {
      container.appendChild(field('名称', nameInput));
      const row = el('div', 'field-row');
      row.appendChild(field('分类', categoryInput));
      const scopeField = el('div', 'field');
      scopeField.appendChild(el('label', 'field-label', '套用范围 scope'));
      scopeField.appendChild(scope);
      row.appendChild(scopeField);
      container.appendChild(row);
      container.appendChild(field('描述', descInput));
      container.appendChild(field('正文（会复制为模板内容）', contentArea));
      container.appendChild(field('示例', exampleArea));
      container.appendChild(el('div', 'hint',
        '保存后模板进入内容模板库；之后在技能提示词 / 问题模板 / 输入框里可「套用模板」。'));
    },
    onSave() {
      const name = nameInput.value.trim();
      const text = contentArea.value.trim();
      if (!name) { alert('请填写模板名称'); return false; }
      if (!text) { alert('正文不能为空'); return false; }
      const now = Date.now();
      const template = {
        id: newId('ctpl'),
        name,
        description: descInput.value.trim(),
        category: categoryInput.value.trim() || '通用',
        scope: scope.value,
        content: text,
        example: exampleArea.value.trim(),
        builtin: false,
        createdAt: now,
        updatedAt: now
      };
      store.state.templates.push(template);
      save();
      if (typeof options.onCreated === 'function') options.onCreated(template);
      flashStatus('已存为内容模板「' + name + '」');
      return true;
    }
  });
}

/* ── 导入 / 导出 ── */

export function contentTemplateJson(template) {
  if (!template) return '{}';
  return JSON.stringify({
    name: template.name,
    description: template.description || '',
    category: template.category || '通用',
    scope: template.scope || 'prompt',
    role: template.role || undefined,
    series: template.series || undefined,
    content: template.content || '',
    example: template.example || ''
  }, null, 2);
}

export function parseContentTemplateJson(text) {
  const raw = JSON.parse(String(text || '').trim());
  const source = raw && raw.template && typeof raw.template === 'object' ? raw.template : raw;
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('JSON 必须是一个模板对象');
  }
  const name = String(source.name || '').trim();
  const content = String(source.content || '');
  if (!name) throw new Error('缺少 name（模板名称）');
  if (!content.trim()) throw new Error('缺少 content（模板正文不能为空）');
  const scope = TEMPLATE_SCOPES[source.scope] ? source.scope : 'prompt';
  const now = Date.now();
  return {
    id: newId('ctpl'),
    name,
    description: String(source.description || ''),
    category: String(source.category || '通用').trim() || '通用',
    scope,
    role: normalizeRole(source.role),
    series: normalizeSeries(source.series),
    content,
    example: String(source.example || ''),
    builtin: false,
    createdAt: now,
    updatedAt: now
  };
}

export function openTemplateImportDialog(options = {}) {
  if (isLocked()) {
    alert('运行进行中，完成后再导入模板。');
    return;
  }
  const area = textArea('', '粘贴内容模板 JSON，例如从「导出 JSON」得到的对象…', 'tall');
  openDialog({
    title: '导入内容模板',
    wide: true,
    build(container) {
      container.appendChild(field('模板 JSON', area,
        '导入后作为自定义内容模板写入模板库；名称与正文必填。'));
    },
    onSave() {
      let template;
      try {
        template = parseContentTemplateJson(area.value);
      } catch (err) {
        alert('导入失败：' + (err && err.message ? err.message : err));
        return false;
      }
      store.state.templates.push(template);
      save();
      store.state.activeSideTab = 'templates';
      if (typeof options.onImported === 'function') options.onImported(template);
      flashStatus('已导入内容模板「' + template.name + '」');
      return true;
    }
  });
}

export function openTemplateExportDialog(template) {
  if (!template) return;
  const json = contentTemplateJson(template);
  const area = textArea(json, '');
  area.style.minHeight = '260px';
  area.style.fontFamily = 'Cascadia Mono, Consolas, monospace';
  area.style.fontSize = '11.5px';
  const row = el('div', 'item-actions');
  const copyBtn = el('button', 'small primary', '复制 JSON');
  copyBtn.type = 'button';
  copyBtn.onclick = async () => {
    const ok = await copyText(area.value);
    copyBtn.textContent = ok ? '已复制' : '复制失败';
    setTimeout(() => { copyBtn.textContent = '复制 JSON'; }, 1300);
  };
  const downloadBtn = el('button', 'small', '下载 .json');
  downloadBtn.type = 'button';
  downloadBtn.onclick = () => {
    try {
      const blob = new Blob([area.value], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = (template.name || 'template').replace(/[\\/:*?"<>|]/g, '_') + '.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    } catch (err) {
      alert('下载失败：' + (err && err.message ? err.message : err));
    }
  };
  row.appendChild(copyBtn);
  row.appendChild(downloadBtn);
  openDialog({
    title: '导出内容模板：' + template.name,
    wide: true,
    build(container) {
      container.appendChild(field('模板 JSON', area));
      container.appendChild(row);
      container.appendChild(el('div', 'hint', '套用是复制正文；这份 JSON 只包含模板本身，不包含任何任务或运行数据。'));
    },
    saveLabel: '关闭',
    onSave() {
      return true;
    }
  });
}

/* ── 复制 / 删除 ── */

export function duplicateTemplate(template) {
  if (!template || isLocked()) return null;
  const now = Date.now();
  let name = template.name + '（副本）';
  let index = 0;
  while (store.state.templates.some(item => item.name === name)) {
    index += 1;
    name = template.name + '（副本' + index + '）';
  }
  const copy = {
    id: newId('ctpl'),
    name,
    description: template.description || '',
    category: template.category || '通用',
    scope: TEMPLATE_SCOPES[template.scope] ? template.scope : 'prompt',
    role: normalizeRole(template.role),
    series: normalizeSeries(template.series),
    content: template.content || '',
    example: template.example || '',
    builtin: false,
    createdAt: now,
    updatedAt: now
  };
  store.state.templates.push(copy);
  save();
  flashStatus('已复制为自定义模板「' + name + '」');
  return copy;
}

export function deleteTemplate(template) {
  if (!template || isLocked()) return false;
  if (template.builtin) {
    alert('内置模板只读，不能删除。');
    return false;
  }
  if (!confirm('删除内容模板「' + template.name + '」？已套用到技能/输入的文字是副本，不会被删除。')) return false;
  store.state.templates = store.state.templates.filter(item => item.id !== template.id);
  save();
  flashStatus('已删除内容模板「' + template.name + '」');
  return true;
}

/* ── 风格库批量操作（预设，保持独立设计） ── */

export function presetUsage(presetId) {
  if (!presetId || !store.state) return 0;
  return store.state.projects.filter(project =>
    (project.presets || []).some(preset => preset && preset.id === presetId)).length;
}

export function presetCoveredProjects() {
  if (!store.state) return 0;
  const ids = new Set((store.state.presets || []).map(preset => preset.id));
  return store.state.projects.filter(project =>
    (project.presets || []).some(preset => preset && ids.has(preset.id))).length;
}

export function presetsByIds(ids) {
  const set = new Set(ids || []);
  return (store.state ? store.state.presets : []).filter(preset => set.has(preset.id));
}

export function bulkPinPresets(ids, pinned) {
  if (isLocked()) return;
  const presets = presetsByIds(ids);
  if (!presets.length) return;
  const now = Date.now();
  presets.forEach(preset => {
    preset.pinned = !!pinned;
    preset.updatedAt = now;
  });
  save();
  flashStatus(pinned ? ('已固定 ' + presets.length + ' 个预设') : ('已取消固定 ' + presets.length + ' 个预设'));
}

export function bulkDeletePresets(ids) {
  if (isLocked()) return 0;
  const presets = presetsByIds(ids);
  if (!presets.length) return 0;
  if (!confirm('删除选中的 ' + presets.length + ' 个预设？历史项目里的快照不受影响。')) return 0;
  const removeIds = new Set(presets.map(preset => preset.id));
  store.state.presets = store.state.presets.filter(preset => !removeIds.has(preset.id));
  removeIds.forEach(id => {
    store.newPresetSel.delete(id);
    store.projectPresetSel.forEach(selection => selection.delete(id));
  });
  save();
  flashStatus('已删除 ' + presets.length + ' 个预设');
  return presets.length;
}

export function openBulkGroupDialog(ids) {
  if (isLocked()) return;
  const presets = presetsByIds(ids);
  if (!presets.length) return;
  const groups = store.state.presetGroups || [];
  const groupSelect = el('select');
  const ungrouped = el('option', null, '（未分组）');
  ungrouped.value = '';
  groupSelect.appendChild(ungrouped);
  groups.forEach(group => {
    const option = el('option', null, group.name + ' · ' + group.color);
    option.value = group.name;
    groupSelect.appendChild(option);
  });
  groupSelect.value = presets[0].group || '';
  const newNameInput = textInput('', '新建分组名（可留空）');
  const colorInput = el('input');
  colorInput.type = 'color';
  colorInput.value = '#6b8e23';

  openDialog({
    title: '移动 ' + presets.length + ' 个预设到分组',
    build(container) {
      container.appendChild(field('归入已有分组', groupSelect));
      container.appendChild(field('或新建分组', newNameInput, '新建后会把选中的预设一起归入。'));
      container.appendChild(field('新分组颜色', colorInput));
    },
    onSave() {
      let group = groupSelect.value || '';
      const newName = newNameInput.value.trim();
      if (newName) {
        group = newName;
        const existing = store.state.presetGroups.find(item => item.name === newName);
        if (!existing) store.state.presetGroups.push({ name: newName, color: colorInput.value || '#6b8e23' });
        else existing.color = colorInput.value || existing.color;
      }
      const now = Date.now();
      presets.forEach(preset => {
        preset.group = group;
        preset.updatedAt = now;
      });
      save();
      flashStatus('已移动 ' + presets.length + ' 个预设到「' + (group || '未分组') + '」');
      return true;
    }
  });
}

/* 兼容旧入口命名（单预设分组仍走 dialogs） */
export { openPresetGroupDialog as openSinglePresetGroupDialog } from './dialogs.js';

/** 一次性绑定（main 启动时调用）。 */
export function initLibraryActions() {
  ensurePickerBound();
}
