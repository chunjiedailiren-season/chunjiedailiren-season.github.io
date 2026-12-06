/* 通用对话框 + 任务/预设/规则/功能编辑器 + 内容模板套用入口 + 步骤选择、重做、复制功能。 */

import {
  refs, el, clear, newId, kindBadge
} from './dom.js';
import {
  store, getActiveTask, getActiveProject, getGraphTarget, save, isLocked, isStepFinished
} from './state.js';
import { PRESET_TYPE_DEFS, normalizePresetTypes } from './preset-types.js';
import { effectiveTaxonomy, fillRoleSelect, fillSeriesSelect } from './taxonomy.js';
import {
  upstreamCandidates, inputGraphHasCycle, knownArtifactNames, detachFunction, expandIds
} from './steps.js';
import { runtime } from './runtime.js';

/* ───────────────────────── 对话框栈 ───────────────────────── */

const stack = [];
let dynamicCount = 0;

function buildDynamicDialog() {
  dynamicCount += 1;
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog';
  dialog.dataset.dynamic = '1';
  const head = el('div', 'dialog-head');
  const title = el('h3');
  const closeBtn = el('button', 'icon-btn', '×');
  closeBtn.type = 'button';
  closeBtn.title = '关闭（Esc）';
  head.appendChild(title);
  head.appendChild(closeBtn);
  const fields = el('div', 'dialog-fields');
  const status = el('div', 'dialog-status muted');
  const actions = el('div', 'dialog-actions');
  const cancelBtn = el('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = '取消';
  const saveBtn = el('button', 'primary');
  saveBtn.type = 'button';
  saveBtn.textContent = '保存';
  actions.appendChild(cancelBtn);
  actions.appendChild(saveBtn);
  dialog.appendChild(head);
  dialog.appendChild(fields);
  dialog.appendChild(status);
  dialog.appendChild(actions);
  document.body.appendChild(dialog);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    const session = dialog._session;
    if (session && !session.busy) cancelSession(session);
  });
  dialog.addEventListener('close', () => {
    if (dialog.dataset.dynamic === '1' && !dialog._session) {
      dialog.remove();
    }
  });
  return { dialog, title, fields, status, cancelBtn, saveBtn, closeBtn };
}

function staticParts() {
  return {
    dialog: refs.editDialog,
    title: refs.editTitle,
    fields: refs.editFields,
    status: refs.editStatus,
    cancelBtn: refs.editCancelBtn,
    saveBtn: refs.editSaveBtn,
    closeBtn: refs.editCloseBtn
  };
}

function closeSession(session) {
  if (!session || !session.alive) return;
  session.alive = false;
  const index = stack.indexOf(session);
  if (index >= 0) stack.splice(index, 1);
  const dialog = session.dialog;
  if (dialog._session === session) dialog._session = null;
  if (dialog.open) {
    // 记录是哪个 session 触发的 close：close 事件是异步派发的，
    // 若期间又用同一个 <dialog> 打开了新 session，旧事件不能误伤新 session。
    dialog._closingSession = session;
    dialog.close();
  }
  if (dialog.dataset.dynamic !== '1' && !stack.length) {
    clear(session.parts.fields);
    session.parts.status.textContent = '';
  }
}

function cancelSession(session) {
  if (!session || !session.alive) return;
  try {
    if (typeof session.onCancel === 'function') session.onCancel();
  } catch (err) {
    console.error(err);
  }
  closeSession(session);
}

/**
 * 打开一个编辑对话框。第一层复用 HTML 里的 #editDialog；嵌套时动态创建新的 <dialog>。
 * @param {{title:string, build:Function, onSave:Function, onCancel?:Function,
 *          saveLabel?:string, wide?:boolean}} options
 */
export function openDialog(options) {
  const {
    title = '编辑', build, onSave, onCancel = null,
    saveLabel = '保存', wide = false, statusText = ''
  } = options || {};
  const nested = stack.length > 0;
  const parts = nested ? buildDynamicDialog() : staticParts();
  const session = {
    parts,
    dialog: parts.dialog,
    title,
    build,
    onSave,
    onCancel,
    alive: true,
    busy: false
  };
  stack.push(session);
  parts.dialog._session = session;
  session.close = () => closeSession(session);

  parts.title.textContent = title;
  clear(parts.fields);
  parts.status.textContent = statusText || '';
  parts.saveBtn.textContent = saveLabel;
  parts.saveBtn.disabled = false;
  parts.cancelBtn.disabled = false;
  parts.dialog.classList.toggle('wide', !!wide);

  const setStatus = text => {
    if (!session.alive) return;
    parts.status.textContent = text || '';
  };
  session.setStatus = setStatus;

  build(parts.fields, setStatus, session);

  parts.dialog.onclick = null;
  parts.cancelBtn.onclick = () => cancelSession(session);
  parts.closeBtn.onclick = () => cancelSession(session);
  parts.saveBtn.onclick = async () => {
    if (!session.alive || session.busy) return;
    session.busy = true;
    parts.saveBtn.disabled = true;
    parts.cancelBtn.disabled = true;
    try {
      const result = await session.onSave(setStatus);
      if (result === false) {
        parts.saveBtn.disabled = false;
        parts.cancelBtn.disabled = false;
        return;
      }
      closeSession(session);
    } catch (err) {
      console.error(err);
      alert('保存失败：' + (err && err.message ? err.message : err));
      parts.saveBtn.disabled = false;
      parts.cancelBtn.disabled = false;
    } finally {
      session.busy = false;
    }
  };

  if (!parts.dialog.open) {
    parts.dialog.showModal();
  }
  // 聚焦第一个可编辑控件
  setTimeout(() => {
    if (!session.alive || !parts.dialog.open) return;
    const focusable = parts.fields.querySelector('input:not([type="checkbox"]):not([type="radio"]), textarea, select');
    if (focusable) {
      focusable.focus();
      if (typeof focusable.select === 'function' && focusable.tagName === 'INPUT') focusable.select();
    }
  }, 0);
  return session;
}

let dialogInit = false;

/** 一次性绑定 HTML 里的 #editDialog（静态第一层对话框）的 Esc / close 行为。 */
export function initDialogs() {
  if (dialogInit) return;
  dialogInit = true;
  const dialog = refs.editDialog;
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    const session = dialog._session;
    if (session && !session.busy) cancelSession(session);
  });
  dialog.addEventListener('close', () => {
    const closingSession = dialog._closingSession;
    dialog._closingSession = null;
    const session = dialog._session;
    if (!session) return;
    // 旧 session 的 close 事件晚到：此时 dialog 已承载新 session，不要清理它。
    if (closingSession && closingSession !== session) return;
    session.alive = false;
    const index = stack.indexOf(session);
    if (index >= 0) stack.splice(index, 1);
    dialog._session = null;
  });
}

/* ───────────────────────── 表单控件 ───────────────────────── */

function field(labelText, control, hint) {
  const wrap = el('div', 'field');
  if (labelText) wrap.appendChild(el('label', 'field-label', labelText));
  wrap.appendChild(control);
  if (hint) wrap.appendChild(el('div', 'hint', hint));
  return wrap;
}

/** 带内容模板按钮的字段：套用模板 / 存为模板。 */
function fieldWithTemplateActions(labelText, control, hint, actions) {
  const wrap = el('div', 'field');
  if (labelText) {
    const labelRow = el('div', 'field-label-row');
    labelRow.appendChild(el('label', 'field-label', labelText));
    const buttons = el('div', 'field-actions');
    actions.forEach(action => {
      const button = el('button', 'small template-field-btn', action.label);
      button.type = 'button';
      if (action.id) button.id = action.id;
      if (action.title) button.title = action.title;
      button.onclick = action.onclick;
      buttons.appendChild(button);
    });
    labelRow.appendChild(buttons);
    wrap.appendChild(labelRow);
  } else {
    const buttons = el('div', 'field-actions');
    actions.forEach(action => {
      const button = el('button', 'small template-field-btn', action.label);
      button.type = 'button';
      if (action.id) button.id = action.id;
      if (action.title) button.title = action.title;
      button.onclick = action.onclick;
      buttons.appendChild(button);
    });
    wrap.appendChild(buttons);
  }
  wrap.appendChild(control);
  if (hint) wrap.appendChild(el('div', 'hint', hint));
  return wrap;
}

/** 打开模板选择器，套用到某个 textarea（空则替换，非空可选追加）。 */
function applyTemplateToTextarea(scope, textarea) {
  if (isLocked()) return;
  runtime.openTemplatePicker({
    scopes: [scope, 'any'],
    currentText: textarea.value,
    title: scope === 'question' ? '套用问题模板' : '套用提示词模板',
    onApply(content, mode) {
      const current = textarea.value;
      textarea.value = mode === 'append' && current.trim()
        ? current.replace(/\s+$/, '') + '\n\n' + content
        : content;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.focus();
    }
  });
}

function saveFieldAsTemplate(scope, textarea) {
  if (isLocked()) return;
  runtime.saveTextAsTemplate({
    content: textarea.value,
    scope,
    nameHint: ''
  });
}

function textInput(value, placeholder) {
  const input = el('input');
  input.type = 'text';
  input.value = value == null ? '' : String(value);
  if (placeholder) input.placeholder = placeholder;
  return input;
}

function textArea(value, placeholder, cls) {
  const textarea = el('textarea', cls || '');
  textarea.value = value == null ? '' : String(value);
  if (placeholder) textarea.placeholder = placeholder;
  textarea.spellcheck = false;
  return textarea;
}

function numberInput(value, min, max) {
  const input = el('input');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.value = String(Number(value) || 0);
  return input;
}

function selectBox(options, value) {
  const select = el('select');
  options.forEach(option => {
    const [optValue, optLabel] = Array.isArray(option) ? option : [option.value, option.label];
    const node = el('option', null, optLabel);
    node.value = optValue;
    select.appendChild(node);
  });
  if (value !== undefined && value !== null) {
    const has = options.some(option => {
      const optValue = Array.isArray(option) ? option[0] : option.value;
      return String(optValue) === String(value);
    });
    select.value = has ? String(value) : '';
    if (!has && value !== '') select.value = '';
  }
  return select;
}

function checkRow(labelText, checked, value) {
  const row = el('label', 'check-row');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = !!checked;
  if (value !== undefined) input.value = String(value);
  row.appendChild(input);
  row.appendChild(document.createTextNode(labelText));
  return { row, input };
}

function radioRow(name, options, value) {
  const box = el('div', 'radio-row');
  const inputs = [];
  options.forEach(option => {
    const [optValue, optLabel, disabled] = option;
    const row = el('label', 'check-row');
    const input = el('input');
    input.type = 'radio';
    input.name = name;
    input.value = optValue;
    input.checked = optValue === value;
    input.disabled = !!disabled;
    row.appendChild(input);
    row.appendChild(document.createTextNode(optLabel));
    box.appendChild(row);
    inputs.push(input);
  });
  return { box, inputs };
}

function checkBoxGroup() {
  const box = el('div', 'check-box');
  const rows = [];
  return {
    box,
    rows,
    add(labelText, checked, value, subText) {
      const { row, input } = checkRow(labelText, checked, value);
      if (subText) row.appendChild(el('span', 'check-sub', subText));
      box.appendChild(row);
      rows.push(input);
      return input;
    }
  };
}

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 运行中禁止所有编辑类对话框。 */
function guardIdle(message) {
  if (isLocked()) {
    alert(message || '运行进行中，完成或停止后再编辑。');
    return false;
  }
  return true;
}

/* ───────────────────────── 任务编辑器 ───────────────────────── */

export function openTaskEditor(task) {
  if (!guardIdle()) return;
  const isNew = !task;
  const nameInput = textInput(task ? task.name : '', '任务名称');
  const descInput = textArea(task ? task.description || '' : '', '任务描述（会影响自动命名）', 'short');
  const taskTaxonomy = effectiveTaxonomy(task || {}, 'task');
  const roleSelect = selectBox([], taskTaxonomy.role);
  const seriesSelect = selectBox([], taskTaxonomy.series);
  roleSelect.id = 'taskRoleSelect';
  seriesSelect.id = 'taskSeriesSelect';
  fillRoleSelect(roleSelect, taskTaxonomy.role);
  fillSeriesSelect(seriesSelect, taskTaxonomy.series);
  const chosenTypes = normalizePresetTypes(task ? task.presetTypes : undefined);
  const typeInputs = new Map();
  const typeGrid = el('div', 'preset-type-grid');
  PRESET_TYPE_DEFS.forEach(def => {
    const label = el('label', 'preset-type-option');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = chosenTypes.includes(def.key);
    typeInputs.set(def.key, input);
    label.appendChild(input);
    label.appendChild(el('span', 'preset-type-name', def.label));
    label.appendChild(el('span', 'preset-type-hint', def.hint));
    typeGrid.appendChild(label);
  });

  openDialog({
    title: isNew ? '新建任务' : '编辑任务',
    build(container) {
      container.appendChild(field('名称', nameInput));
      container.appendChild(field('描述', descInput));
      const taxonomyRow = el('div', 'field-row');
      taxonomyRow.appendChild(field('角色 role', roleSelect));
      taxonomyRow.appendChild(field('分系 series', seriesSelect));
      container.appendChild(taxonomyRow);
      container.appendChild(field('可用预设类型', typeGrid,
        '只决定输入区和「预设」选择器里显示哪几类预设；不改变任务技能，也不改已有项目的快照。'));
      if (isNew) {
        container.appendChild(el('div', 'hint',
          '新建的任务还没有技能。保存后到右侧「技能图」添加技能节点。'));
      }
    },
    onSave() {
      const name = nameInput.value.trim();
      if (!name) { alert('请填写任务名称'); return false; }
      const description = descInput.value.trim();
      const role = roleSelect.value;
      const series = seriesSelect.value;
      const presetTypes = Array.from(typeInputs.entries())
        .filter(([, input]) => input.checked)
        .map(([key]) => key);
      if (isNew) {
        const created = {
          id: newId('task'),
          name,
          description,
          templateId: null,
          raw: false,
          role,
          series,
          presetTypes,
          rules: [],
          functions: [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        store.state.tasks.push(created);
        store.state.activeTaskId = created.id;
        store.state.activeProjectId = null;
        store.state.activeSideTab = 'tasks';
      } else {
        task.name = name;
        task.description = description;
        task.role = role;
        task.series = series;
        task.presetTypes = presetTypes;
        task.updatedAt = Date.now();
      }
      store.newPresetSel = new Set();
      store.projectPresetSel = new Map();
      save();
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 项目重命名 ───────────────────────── */

export function openProjectNameEditor(project) {
  if (!project || !guardIdle()) return;
  const input = textInput(project.name || '', '项目名称');
  openDialog({
    title: '重命名项目',
    build(container) {
      container.appendChild(field('项目名称', input));
    },
    onSave() {
      const name = input.value.trim();
      if (!name) { alert('请填写项目名称'); input.focus(); return false; }
      project.name = name;
      project.updatedAt = Date.now();
      save();
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 规则编辑器 ───────────────────────── */

export function openRuleEditor(rule, context) {
  if (!guardIdle()) return;
  const target = context || getGraphTarget();
  if (!target || !target.owner) return;
  if (target.readonly) { alert('内置结构只读，不能改规则。'); return; }
  const owner = target.owner;
  const isNew = !rule;
  const textInputEl = textArea(rule ? rule.text : '', '规则正文：一条能执行、能验证的硬规则', 'short');
  const idInput = textInput(rule ? rule.id : newId('r'), '规则 id（技能挂载用，建议保持简短）');

  openDialog({
    title: isNew ? '新增规则' : '编辑规则',
    build(container) {
      container.appendChild(field('规则 id', idInput, '规则 id 在' + (target.kind === 'template' ? '模板' : '任务') + '内唯一；改 id 会断开已有挂载。'));
      container.appendChild(field('规则文本', textInputEl));
    },
    onSave() {
      const text = textInputEl.value.trim();
      const id = idInput.value.trim();
      if (!text) { alert('请填写规则文本'); return false; }
      if (!id) { alert('请填写规则 id'); return false; }
      if (!Array.isArray(owner.rules)) owner.rules = [];
      if (owner.rules.some(item => item.id === id && item !== rule)) {
        alert('规则 id 已存在：' + id);
        return false;
      }
      if (isNew) {
        owner.rules.push({ id, text });
      } else {
        const oldId = rule.id;
        rule.id = id;
        rule.text = text;
        if (oldId !== id) {
          (owner.functions || []).forEach(fn => {
            fn.rules = (fn.rules || []).map(ruleId => ruleId === oldId ? id : ruleId);
          });
        }
      }
      save();
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 预设与分组 ───────────────────────── */

export function openPresetEditor(preset) {
  if (!guardIdle()) return;
  const isNew = !preset;
  const nameInput = textInput(preset ? preset.name : '', '预设名称（如：剧照）');
  const contentInput = textArea(preset ? preset.content : '', '预设内容（如：写实电影剧照）', 'short');
  const presetTaxonomy = effectiveTaxonomy(preset || {}, 'preset');
  const roleSelect = selectBox([], presetTaxonomy.role);
  const seriesSelect = selectBox([], presetTaxonomy.series);
  roleSelect.id = 'presetRoleSelect';
  seriesSelect.id = 'presetSeriesSelect';
  fillRoleSelect(roleSelect, presetTaxonomy.role);
  fillSeriesSelect(seriesSelect, presetTaxonomy.series);
  const groups = store.state ? store.state.presetGroups || [] : [];
  const groupSelect = selectBox(
    [['', '（未分组）']].concat(groups.map(group => [group.name, group.name + ' · ' + group.color])),
    preset ? preset.group || '' : ''
  );
  const newGroupInput = textInput('', '新建分组名（可留空）');
  const colorInput = el('input');
  colorInput.type = 'color';
  colorInput.value = '#6b8e23';
  const pinnedRow = checkRow('固定：新项目默认勾选', preset ? preset.pinned === true : false);

  openDialog({
    title: isNew ? '新建预设' : '编辑预设',
    build(container) {
      container.appendChild(field('名称', nameInput));
      container.appendChild(field('内容', contentInput, '预设只修饰“怎么说”，不改变流程结构。'));
      const taxonomyRow = el('div', 'field-row');
      taxonomyRow.appendChild(field('角色 role', roleSelect));
      taxonomyRow.appendChild(field('分系 series', seriesSelect));
      container.appendChild(taxonomyRow);
      container.appendChild(field('分组', groupSelect));
      const newGroupRow = el('div', 'field-row');
      newGroupRow.appendChild(field('新分组名', newGroupInput));
      newGroupRow.appendChild(field('新分组颜色', colorInput));
      container.appendChild(newGroupRow);
      const pinField = el('div', 'field');
      pinField.appendChild(pinnedRow.row);
      container.appendChild(pinField);
    },
    onSave() {
      const name = nameInput.value.trim();
      const content = contentInput.value.trim();
      if (!name) { alert('请填写预设名称'); return false; }
      let group = groupSelect.value || '';
      const newGroupName = newGroupInput.value.trim();
      if (newGroupName) {
        group = newGroupName;
        if (!store.state.presetGroups.some(item => item.name === newGroupName)) {
          store.state.presetGroups.push({ name: newGroupName, color: colorInput.value || '#6b8e23' });
        }
      }
      const now = Date.now();
      const role = roleSelect.value;
      const series = seriesSelect.value;
      if (isNew) {
        const created = {
          id: newId('pre'),
          name,
          content,
          group,
          role,
          series,
          pinned: pinnedRow.input.checked,
          createdAt: now,
          updatedAt: now
        };
        store.state.presets.push(created);
        store.selectedPresetId = created.id;
      } else {
        preset.name = name;
        preset.content = content;
        preset.group = group;
        preset.role = role;
        preset.series = series;
        preset.pinned = pinnedRow.input.checked;
        preset.updatedAt = now;
      }
      save();
      runtime.renderAll();
      return true;
    }
  });
}

export function openPresetGroupDialog(preset) {
  if (!store.state || !guardIdle()) return;
  const groups = store.state.presetGroups || [];
  const groupSelect = selectBox(
    [['', '（未分组）']].concat(groups.map(group => [group.name, group.name])),
    preset ? preset.group || '' : ''
  );
  const newNameInput = textInput('', '新建分组名');
  const colorInput = el('input');
  colorInput.type = 'color';
  colorInput.value = '#6b8e23';

  openDialog({
    title: preset ? '分组：' + preset.name : '新增分组',
    build(container) {
      if (preset) container.appendChild(field('归入已有分组', groupSelect));
      container.appendChild(field('或新建分组', newNameInput, '新建后会自动把预设归入该分组。'));
      container.appendChild(field('新分组颜色', colorInput, '颜色会显示在侧栏与预设 chip 的圆点上。'));
    },
    onSave() {
      const newName = newNameInput.value.trim();
      let group = groupSelect.value || '';
      if (newName) {
        group = newName;
        const existing = store.state.presetGroups.find(item => item.name === newName);
        if (!existing) store.state.presetGroups.push({ name: newName, color: colorInput.value || '#6b8e23' });
        else existing.color = colorInput.value || existing.color;
      } else if (!preset) {
        alert('请填写新分组名');
        return false;
      }
      if (preset) {
        preset.group = group;
        preset.updatedAt = Date.now();
      }
      save();
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 功能编辑器 ───────────────────────── */

function normalizeContext(context) {
  if (context && context.owner) return context;
  const target = getGraphTarget();
  if (!target) return null;
  return { kind: target.kind, owner: target.owner, readonly: target.readonly };
}

export function openFunctionEditor(fn, rawContext) {
  if (!guardIdle()) return;
  const context = normalizeContext(rawContext);
  if (!context || !context.owner) { alert('请先选择任务或模板。'); return; }
  if (context.readonly) { alert('只读上下文不能直接编辑技能。'); return; }
  const owner = context.owner;
  const isDraft = context.draft === true;
  const isNew = !fn;
  const draftId = isNew ? newId('fn') : fn.id;
  const baseFunctions = owner.functions || [];
  const otherFunctions = baseFunctions.filter(item => item.id !== draftId);

  const nameInput = textInput(fn ? fn.name : '', '技能名称');
  const kindSelect = selectBox([
    ['fanout', '发散 fanout'],
    ['panel', '合议 panel'],
    ['ask', '收敛 ask（默认）'],
    ['check', '校核 check']
  ], fn ? fn.kind : 'ask');
  const promptInput = textArea(fn ? fn.prompt : '', '系统提示词（可为空，但 prompt 与问题模板至少填一个）', 'tall');
  const questionInput = textArea(fn ? fn.question : '', '问题模板，可空。变量：{input} {user_input} {out:产物名} {step:N} {lens} {presets}', 'tall');
  const useProjectInputRow = checkRow('项目输入（useProjectInput）', fn ? fn.useProjectInput !== false : true);

  // 输入来源
  const inputsGroup = checkBoxGroup();
  inputsGroup.add('（项目输入由上面的开关控制）', false, '@project-disabled').disabled = true;
  otherFunctions.forEach(item => {
    inputsGroup.add(item.name, fn ? (fn.inputs || []).includes(item.id) : false, item.id,
      '〔' + (item.kind || 'ask') + '〕');
  });
  inputsGroup.rows.forEach(input => {
    if (input.value === '@project-disabled') return;
    input.addEventListener('change', () => refreshUpstream());
  });

  // 产物
  const writesInput = textInput(fn ? fn.writes : '', '产物名，可空，例如：镜头卡');
  const extractInput = textInput(fn ? fn.extract : '', '例如：【选定】');
  const readsGroup = checkBoxGroup();
  const knownNames = knownArtifactNames(baseFunctions, fn ? fn.id : '');
  const existingReads = fn ? (fn.reads || []).slice() : [];
  const readNames = Array.from(new Set(knownNames.concat(existingReads)));
  const readChecks = new Map();
  readNames.forEach(name => {
    const input = readsGroup.add(name, existingReads.includes(name), name);
    readChecks.set(name, input);
  });
  const customReadsInput = textInput(
    existingReads.filter(name => !readNames.includes(name)).join('，'),
    '其他产物名（中文逗号或英文逗号分隔）'
  );

  // 规则
  const rulesGroup = checkBoxGroup();
  const ownerRules = Array.isArray(owner.rules) ? owner.rules : [];
  const ruleChecks = new Map();
  ownerRules.forEach(rule => {
    const checked = fn ? (fn.rules || []).includes(rule.id) : false;
    const input = checkRow(rule.text, checked, rule.id);
    input.row.title = rule.id;
    rulesGroup.box.appendChild(input.row);
    ruleChecks.set(rule.id, input.input);
  });

  const decidesInput = textArea(fn ? fn.decides : '', '本步只决定什么（权限块）', 'short');
  const notDecidesInput = textArea(fn ? fn.notDecides : '', '本步不决定什么', 'short');
  const lensesInput = textArea(fn ? (fn.lenses || []).join('\n') : '', '一行一个入口，例如：\n只拍两只手：一只在给，一只在接。', 'tall');
  const fanoutField = field('发散的 lenses（一行一个入口）', lensesInput,
    '发散节点每路互斥，不要在 fanout 里规定输出格式。');
  const onFailSelect = selectBox([['', '不回跳']], fn && fn.onFail ? fn.onFail.goto : '');
  const retriesInput = numberInput(fn && fn.onFail ? fn.onFail.retries : 0, 0, 5);
  const onFailBox = el('div');
  const onFailRow = el('div', 'field-row');
  onFailRow.appendChild(field('校核不过回跳到（上游）', onFailSelect));
  onFailRow.appendChild(field('最多回跳次数（0–5）', retriesInput));
  onFailBox.appendChild(onFailRow);
  const checkField = field('校核回跳（仅在自动模式生效）', onFailBox,
    '只判过/不过；回跳目标必须是上游技能，默认 0 次（只报告不回跳）。');
  const reworkSelect = selectBox([['', '无']], fn && fn.reworkTargetId ? fn.reworkTargetId : '');
  const reworkField = field('向上重做目标（可选）', reworkSelect,
    '配置后，自动模式由流程控制器读输出决定 continue / rework(revise|redo) / stop，最多 3 次；逐步模式仍可中键手动重做。');
  const finalRow = checkRow('最终结果：优先取这个技能的输出 / 产物', fn ? fn.final === true : false);
  const modelInput = textInput(fn ? fn.model || '' : '', '如 deepseek-flash（留空用全局）');
  const maxTokensInput = numberInput(fn ? fn.maxTokens || 0 : 0, 0, 64000);

  function currentInputIds() {
    return inputsGroup.rows
      .filter(input => input.value !== '@project-disabled' && input.checked)
      .map(input => input.value);
  }

  function currentDraft() {
    return { id: draftId, inputs: currentInputIds() };
  }

  let lastRework = fn ? fn.reworkTargetId || '' : '';
  let lastOnFail = fn && fn.onFail ? fn.onFail.goto || '' : '';

  function refreshUpstream() {
    const draft = currentDraft();
    let candidates = [];
    try {
      candidates = inputGraphHasCycle(baseFunctions, draft) ? [] : upstreamCandidates(baseFunctions, draft);
    } catch (err) {
      candidates = [];
    }
    reworkSelect.innerHTML = '';
    const none = el('option', null, '无');
    none.value = '';
    reworkSelect.appendChild(none);
    candidates.forEach(item => {
      const option = el('option', null, '〔' + (item.kind || 'ask') + '〕' + item.name);
      option.value = item.id;
      reworkSelect.appendChild(option);
    });
    reworkSelect.value = candidates.some(item => item.id === lastRework) ? lastRework : '';
    lastRework = reworkSelect.value;

    onFailSelect.innerHTML = '';
    const noFail = el('option', null, '不回跳');
    noFail.value = '';
    onFailSelect.appendChild(noFail);
    candidates.forEach(item => {
      const option = el('option', null, '〔' + (item.kind || 'ask') + '〕' + item.name);
      option.value = item.id;
      onFailSelect.appendChild(option);
    });
    onFailSelect.value = candidates.some(item => item.id === lastOnFail) ? lastOnFail : '';
    lastOnFail = onFailSelect.value;
  }

  function syncKindFields() {
    const kind = kindSelect.value;
    fanoutField.classList.toggle('hidden', kind !== 'fanout');
    checkField.classList.toggle('hidden', kind !== 'check');
  }
  kindSelect.addEventListener('change', syncKindFields);
  syncKindFields();
  refreshUpstream();

  function applyAndSave() {
    const name = nameInput.value.trim();
    const prompt = promptInput.value.trim();
    const question = questionInput.value.trim();
    if (!name) { alert('请填写技能名称'); return false; }
    if (!prompt && !question) { alert('系统提示词与问题模板至少填一个'); return false; }
    const inputs = currentInputIds();
    const draft = { id: draftId, inputs };
    if (inputGraphHasCycle(baseFunctions, draft)) { alert('输入来源不能形成循环'); return false; }
    const ancestors = upstreamCandidates(baseFunctions, draft).map(item => item.id);
    const reworkTargetId = reworkSelect.value || null;
    if (reworkTargetId && !ancestors.includes(reworkTargetId)) {
      alert('向上重做目标必须是当前技能的上游');
      return false;
    }
    const kind = kindSelect.value;
    const onFailGoto = onFailSelect.value || '';
    if (kind === 'check' && onFailGoto && !ancestors.includes(onFailGoto)) {
      alert('校核回跳目标必须是当前技能的上游');
      return false;
    }
    const reads = [];
    readChecks.forEach((input, name) => { if (input.checked) reads.push(name); });
    customReadsInput.value.split(/[，,]/).map(text => text.trim()).filter(Boolean).forEach(name => {
      if (!reads.includes(name)) reads.push(name);
    });
    const rules = Array.from(ruleChecks.entries())
      .filter(([, input]) => input.checked)
      .map(([id]) => id);
    const lenses = kind === 'fanout'
      ? lensesInput.value.split('\n').map(text => text.trim()).filter(Boolean)
      : [];
    const onFail = kind === 'check' && onFailGoto
      ? { goto: onFailGoto, retries: Math.max(0, Math.min(5, Number(retriesInput.value) || 0)) }
      : null;
    const nextFunction = {
      id: draftId,
      key: fn ? fn.key || '' : '',
      name,
      kind,
      prompt,
      question,
      inputs,
      useProjectInput: useProjectInputRow.input.checked,
      writes: writesInput.value.trim(),
      reads,
      extract: extractInput.value.trim(),
      rules,
      decides: decidesInput.value.trim(),
      notDecides: notDecidesInput.value.trim(),
      lenses,
      onFail,
      reworkTargetId,
      final: finalRow.input.checked,
      model: modelInput.value.trim(),
      maxTokens: Math.max(0, Math.round(Number(maxTokensInput.value) || 0))
    };
    if (fn) Object.assign(fn, nextFunction);
    else owner.functions.push(nextFunction);
    if (isDraft) {
      if (typeof context.onChange === 'function') context.onChange();
    } else {
      if (owner.updatedAt !== undefined) owner.updatedAt = Date.now();
      if (context.kind === 'task') store.state.activeTaskId = owner.id;
      save();
      runtime.renderAll();
    }
    return true;
  }

  const session = openDialog({
    title: isNew ? '添加技能' : '编辑技能',
    wide: true,
    build(container) {
      container.appendChild(field('名称', nameInput));
      container.appendChild(field('经济类型（kind）', kindSelect,
        '发散：多入口并问；合议：按判据选一；收敛：搬运/压形（默认）；校核：只判过/不过。'));
      container.appendChild(fieldWithTemplateActions('系统提示词', promptInput, '',
        [
          {
            id: 'fnPromptTemplateBtn',
            label: '套用模板',
            title: '把内容模板的正文复制到系统提示词（不是引用）',
            onclick: () => applyTemplateToTextarea('prompt', promptInput)
          },
          {
            id: 'fnPromptSaveTemplateBtn',
            label: '存为模板',
            title: '把当前系统提示词另存为自定义内容模板',
            onclick: () => saveFieldAsTemplate('prompt', promptInput)
          }
        ]));
      container.appendChild(fieldWithTemplateActions('问题模板', questionInput,
        '可空；变量 {input}=合并输入，{user_input}=用户原文，{out:名}=产物，{step:N}=第 N 个技能输出，{lens}=本路入口，{presets}=预设内容。',
        [
          {
            id: 'fnQuestionTemplateBtn',
            label: '套用模板',
            title: '把内容模板的正文复制到问题模板（不是引用）',
            onclick: () => applyTemplateToTextarea('question', questionInput)
          },
          {
            id: 'fnQuestionSaveTemplateBtn',
            label: '存为模板',
            title: '把当前问题模板另存为自定义内容模板',
            onclick: () => saveFieldAsTemplate('question', questionInput)
          }
        ]));
      const projectField = el('div', 'field');
      projectField.appendChild(useProjectInputRow.row);
      container.appendChild(projectField);
      container.appendChild(field('输入来源（上游技能，可多选；服务端会自动补齐闭包）', inputsGroup.box,
        otherFunctions.length ? '' : '这是第一个技能，没有上游技能可选。'));

      const artifacts = el('div', 'dialog-subsection');
      artifacts.appendChild(el('div', 'dialog-subhead')).appendChild(el('strong', null, '产物'));
      container.appendChild(artifacts);
      container.appendChild(field('写出产物（writes）', writesInput, '写出后，下游可用 reads 或 {out:名称} 引用。'));
      container.appendChild(field('从答案中抽取（extract）', extractInput, '可空；例如 【选定】 只把该段收成产物。'));
      container.appendChild(field('读取产物（reads）', readsGroup.box,
        readNames.length ? '' : '还没有其他技能写出产物；可以手动填入产物名。'));
      container.appendChild(field('其他读取产物名', customReadsInput));

      const rulesField = el('div', 'dialog-subsection');
      rulesField.appendChild(el('div', 'dialog-subhead')).appendChild(el('strong', null, '规则挂载'));
      container.appendChild(rulesField);
      container.appendChild(field('挂载规则（只有挂载的技能才看得到）', rulesGroup.box,
        ownerRules.length ? '' : '规则库为空。可先在右侧规则库面板添加规则。'));

      container.appendChild(field('【本步只决定】（权限块）', decidesInput));
      container.appendChild(field('【本步不决定】（权限块）', notDecidesInput));
      container.appendChild(fanoutField);
      container.appendChild(checkField);
      container.appendChild(reworkField);
      const finalField = el('div', 'field');
      finalField.appendChild(finalRow.row);
      container.appendChild(finalField);

      const advanced = el('details', 'advanced-box');
      const summary = el('summary', null, '高级：单技能模型 / maxTokens');
      advanced.appendChild(summary);
      const advancedRow = el('div', 'field-row');
      advancedRow.appendChild(field('模型', modelInput, '留空用全局模型'));
      advancedRow.appendChild(field('maxTokens', maxTokensInput, '0 表示用全局设置'));
      advanced.appendChild(advancedRow);
      container.appendChild(advanced);

      if (fn) {
        const del = el('button', 'danger', '删除这个技能');
        del.type = 'button';
        del.style.alignSelf = 'flex-start';
        del.onclick = () => {
          if (!confirm('删除技能「' + fn.name + '」？引用它的输入、回跳与向上目标会被清理。')) return;
          detachFunction(owner, fn.id);
          if (isDraft) {
            if (typeof context.onChange === 'function') context.onChange();
          } else {
            save();
            runtime.renderAll();
          }
          if (session) closeSession(session);
        };
        const deleteWrap = el('div', 'dialog-subsection');
        deleteWrap.appendChild(del);
        container.appendChild(deleteWrap);
      }
    },
    onSave() {
      return applyAndSave();
    }
  });
  return session;
}

/* ───────────────────────── 复制技能 ───────────────────────── */

export function openCopyFunction(fn, rawContext) {
  if (!guardIdle()) return;
  const context = normalizeContext(rawContext);
  if (!context || !fn) return;
  const targets = store.state.tasks.filter(task => !(context.kind === 'task' && task.id === context.owner.id));
  if (!targets.length) {
    alert('没有其他任务可以复制。');
    return;
  }
  const select = selectBox(targets.map(task => [task.id, task.name + '（' + task.functions.length + ' 个技能）']), targets[0].id);

  openDialog({
    title: '复制技能到其他任务',
    build(container) {
      container.appendChild(el('div', 'hint', '只复制技能定义（提示词 / 问题 / 产物 / 规则），输入依赖清空，规则按目标任务规则库过滤。'));
      container.appendChild(field('复制到任务', select));
      container.appendChild(field('技能', textInput(fn.name, ''))) ;
      container.querySelector('.field:last-child input').disabled = true;
    },
    onSave() {
      const target = targets.find(task => task.id === select.value);
      if (!target) { alert('请选择目标任务'); return false; }
      const targetRuleIds = new Set((target.rules || []).map(rule => rule.id));
      const copy = deepCopy(fn);
      copy.id = newId('fn');
      copy.inputs = [];
      copy.useProjectInput = true;
      copy.reworkTargetId = null;
      copy.onFail = null;
      copy.rules = (copy.rules || []).filter(id => targetRuleIds.has(id));
      let name = copy.name;
      let counter = 0;
      while (target.functions.some(item => item.name === name)) {
        counter += 1;
        name = copy.name + '（副本' + (counter > 1 ? counter : '') + '）';
      }
      copy.name = name;
      target.functions.push(copy);
      target.updatedAt = Date.now();
      save();
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 步骤选择 ───────────────────────── */

export function openStepPicker(kind) {
  if (isLocked()) return;
  const isNew = kind !== 'project';
  const task = getActiveTask();
  const project = getActiveProject();
  const functions = isNew
    ? (task ? task.functions : [])
    : (project ? project.snapshot.functions : []);
  if (!functions.length) return;
  const current = isNew ? store.newStepSelection : store.projectStepSelection;
  const currentMode = isNew ? store.newMode : (project && project.activeRun ? 'step' : store.projectMode);
  const selected = new Set(current || functions.map(fn => fn.id));

  const { box: modeBox, inputs: modeInputs } = radioRow('wbRunMode', [
    ['auto', '自动执行'],
    ['step', '逐步模式（每层停下确认）']
  ], currentMode);
  const fnGroup = checkBoxGroup();
  const checkboxMap = new Map();
  functions.forEach(fn => {
    const input = fnGroup.add('〔' + (fn.kind || 'ask') + '〕' + fn.name, selected.has(fn.id), fn.id);
    checkboxMap.set(fn.id, input);
  });
  const controls = el('div', 'item-actions');
  const selectAll = el('button', 'small', '全选');
  selectAll.type = 'button';
  selectAll.onclick = () => checkboxMap.forEach(input => { input.checked = true; });
  const selectNone = el('button', 'small', '清空');
  selectNone.type = 'button';
  selectNone.onclick = () => checkboxMap.forEach(input => { input.checked = false; });
  controls.appendChild(selectAll);
  controls.appendChild(selectNone);

  openDialog({
    title: isNew ? '选择运行步骤' : '选择本轮运行步骤',
    build(container) {
      container.appendChild(field('执行方式', modeBox));
      container.appendChild(field('步骤（会自动补齐上游依赖）', fnGroup.box));
      container.appendChild(controls);
    },
    onSave() {
      const ids = functions.filter(fn => checkboxMap.get(fn.id).checked).map(fn => fn.id);
      if (!ids.length) { alert('请至少选择一个步骤'); return false; }
      const expanded = expandIds(functions, ids);
      const value = expanded.length === functions.length ? null : expanded;
      const mode = (modeInputs.find(input => input.checked) || modeInputs[0]).value;
      if (isNew) {
        store.newStepSelection = value;
        store.newMode = mode;
      } else {
        store.projectStepSelection = value;
        store.projectMode = mode;
      }
      runtime.renderAll();
      return true;
    }
  });
}

/* ───────────────────────── 中键重做 ───────────────────────── */

export function requestRerunFunction(functionOrId) {
  if (isLocked()) { alert('运行进行中，等当前运行结束后再重做。'); return; }
  const project = getActiveProject();
  const run = project && project.activeRun;
  if (!project || !run || !run.waiting) {
    alert('请先以逐步模式运行并等待确认，再中键点击技能卡片重做。');
    return;
  }
  if (isStepFinished(project)) {
    alert('全部步骤已完成：请点「完成」结束本次运行；需要重做请先完成后重新开始一轮。');
    return;
  }
  const functionId = typeof functionOrId === 'string'
    ? functionOrId
    : (functionOrId && functionOrId.id);
  const functions = project.snapshot.functions || [];
  const fn = functions.find(item => item.id === functionId);
  if (!fn) { alert('当前项目中没有这个技能。'); return; }
  const levelIndex = run.levels.findIndex(level => level.includes(fn.id));
  if (levelIndex < 0 || levelIndex >= run.nextLevel) { alert('该步骤尚未运行。'); return; }
  if (run.outputs[fn.id] === undefined) { alert('该步骤结果尚未就绪。'); return; }

  const upFn = fn.reworkTargetId ? functions.find(item => item.id === fn.reworkTargetId) : null;
  const upLevel = upFn ? run.levels.findIndex(level => level.includes(upFn.id)) : -1;
  const canUp = !!upFn && upLevel >= 0 && upLevel < run.nextLevel && run.outputs[upFn.id] !== undefined;

  const { box: targetBox, inputs: targetInputs } = radioRow('wbRerunTarget', [
    ['self', '当前步骤：' + fn.name],
    ['up', upFn ? ('向上重做：' + upFn.name + (canUp ? '' : '（尚未运行）')) : '向上重做（该技能未配置向上目标）', !canUp]
  ], canUp ? 'up' : 'self');
  const { box: modeBox, inputs: modeInputs } = radioRow('wbRerunMode', [
    ['redo', '完全重做'],
    ['revise', '带旧内容修改']
  ], 'redo');
  const feedbackInput = textArea('', canUp
    ? '补充意见；留空则只使用下游步骤的裁决结果作为意见'
    : '修改意见（必填）', 'short');

  openDialog({
    title: '重做步骤',
    build(container) {
      container.appendChild(el('div', 'muted', '逐步模式 · 项目：' + project.name));
      container.appendChild(field('重做对象', targetBox));
      container.appendChild(field('重做方式', modeBox, canUp
        ? '向上重做会把当前步骤的结果作为意见，重跑目标技能以及后续所有层级。'
        : '当前步骤可完全重做或带旧内容修改。'));
      container.appendChild(field('修改意见', feedbackInput));
    },
    onSave() {
      const targetValue = (targetInputs.find(input => input.checked) || targetInputs[0]).value;
      const mode = (modeInputs.find(input => input.checked) || modeInputs[0]).value === 'revise' ? 'revise' : 'redo';
      const feedback = feedbackInput.value.trim();
      if (targetValue === 'self' && !feedback) { alert('请填写修改意见'); return false; }
      const targetFn = targetValue === 'up' && upFn ? upFn : fn;
      runtime.runRerun({
        projectId: project.id,
        functionId: targetFn.id,
        mode,
        feedback,
        opinionStepId: targetValue === 'up' ? fn.id : null
      });
      return true;
    }
  });
}
