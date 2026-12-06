/* DOM 引用与纯前端小工具。 */

export const $ = id => document.getElementById(id);

export const refs = {
  brand: $('brand'),
  modelSelect: $('modelSelect'),
  statusText: $('statusText'),

  /* 左栏 */
  sideTabTasks: $('sideTabTasks'),
  sideTabSkills: $('sideTabSkills'),
  sideTabGroups: $('sideTabGroups'),
  sideTabTemplates: $('sideTabTemplates'),
  sideTabPresets: $('sideTabPresets'),
  sidePanelTasks: $('sidePanelTasks'),
  addTaskBtn: $('addTaskBtn'),
  taskList: $('taskList'),
  sidePanelSkills: $('sidePanelSkills'),
  skillSideSummary: $('skillSideSummary'),
  sidePanelGroups: $('sidePanelGroups'),
  groupSideSummary: $('groupSideSummary'),
  sidePanelTemplates: $('sidePanelTemplates'),
  addTemplateBtn: $('addTemplateBtn'),
  templateSearch: $('templateSearch'),
  templateCategoryList: $('templateCategoryList'),
  templateCountHint: $('templateCountHint'),
  templateRailImportBtn: $('templateRailImportBtn'),
  sidePanelPresets: $('sidePanelPresets'),
  addPresetBtn: $('addPresetBtn'),
  presetSearch: $('presetSearch'),
  presetGroupList: $('presetGroupList'),
  presetCountHint: $('presetCountHint'),
  addPresetGroupBtn: $('addPresetGroupBtn'),

  /* 任务页 */
  taskView: $('taskView'),
  taskTitle: $('taskTitle'),
  taskMeta: $('taskMeta'),
  taskActions: $('taskActions'),
  taskActionExtra: $('taskActionExtra'),
  taskRoleFilter: $('taskRoleFilter'),
  taskSeriesFilter: $('taskSeriesFilter'),
  taskTaxonomyBadges: $('taskTaxonomyBadges'),
  taskFilterHint: $('taskFilterHint'),
  projectGrid: $('projectGrid'),
  projectEmpty: $('projectEmpty'),
  newProjectInput: $('newProjectInput'),
  newPresetChips: $('newPresetChips'),
  newStyleSummary: $('newStyleSummary'),
  openStylePickerBtn: $('openStylePickerBtn'),
  openInputTemplateBtn: $('openInputTemplateBtn'),
  newRunBtn: $('newRunBtn'),
  newStatus: $('newStatus'),
  newPickStepsBtn: $('newPickStepsBtn'),
  newModeSelect: $('newModeSelect'),
  newRunHint: $('newRunHint'),
  composerSplitter: $('composerSplitter'),

  /* 项目详情 */
  projectDetailView: $('projectDetailView'),
  backBtn: $('backBtn'),
  detailName: $('detailName'),
  detailMeta: $('detailMeta'),
  detailStatus: $('detailStatus'),
  deleteProjectBtn: $('deleteProjectBtn'),
  detailTaskLabel: $('detailTaskLabel'),
  stopRunBtn: $('stopRunBtn'),
  messages: $('messages'),
  finalBox: $('finalBox'),
  finalText: $('finalText'),
  copyShelfBtn: $('copyShelfBtn'),
  artifactPanel: $('artifactPanel'),
  artifactList: $('artifactList'),
  warningBox: $('warningBox'),
  projectInput: $('projectInput'),
  projectPresetChips: $('projectPresetChips'),
  projectOpenStylePickerBtn: $('projectOpenStylePickerBtn'),
  projectOpenInputTemplateBtn: $('projectOpenInputTemplateBtn'),
  projectAppliedPresets: $('projectAppliedPresets'),
  projectRunBtn: $('projectRunBtn'),
  projectStatus: $('projectStatus'),
  projectPickStepsBtn: $('projectPickStepsBtn'),
  projectModeSelect: $('projectModeSelect'),
  projectRunHint: $('projectRunHint'),
  projectComposerSplitter: $('projectComposerSplitter'),

  /* 技能库（技能页） */
  skillView: $('skillView'),
  skillHeroTitle: $('skillHeroTitle'),
  skillHeroSub: $('skillHeroSub'),
  skillToolbar: $('skillToolbar'),
  skillSearch: $('skillSearch'),
  skillNewBtn: $('skillNewBtn'),
  skillCountHint: $('skillCountHint'),
  skillRail: $('skillRail'),
  skillList: $('skillList'),
  skillDetail: $('skillDetail'),
  skillDetailTitle: $('skillDetailTitle'),
  skillDetailMeta: $('skillDetailMeta'),
  skillDetailBadges: $('skillDetailBadges'),
  skillDetailContent: $('skillDetailContent'),
  skillEditBtn: $('skillEditBtn'),
  skillCopyBtn: $('skillCopyBtn'),
  skillAddToTaskBtn: $('skillAddToTaskBtn'),
  skillDeleteBtn: $('skillDeleteBtn'),
  skillEditor: $('skillEditor'),
  skillNameInput: $('skillNameInput'),
  skillRoleSelect: $('skillRoleSelect'),
  skillSeriesSelect: $('skillSeriesSelect'),
  skillKindSelect: $('skillKindSelect'),
  skillDescInput: $('skillDescInput'),
  skillPromptTextarea: $('skillPromptTextarea'),
  skillQuestionTextarea: $('skillQuestionTextarea'),
  skillSaveBtn: $('skillSaveBtn'),
  skillCancelBtn: $('skillCancelBtn'),

  /* 编排（任务组页） */
  groupView: $('groupView'),
  groupHeroTitle: $('groupHeroTitle'),
  groupHeroSub: $('groupHeroSub'),
  groupNewBtn: $('groupNewBtn'),
  groupCountHint: $('groupCountHint'),
  groupList: $('groupList'),
  groupDetail: $('groupDetail'),
  groupDetailTitle: $('groupDetailTitle'),
  groupSeriesSelect: $('groupSeriesSelect'),
  groupDescInput: $('groupDescInput'),
  groupStages: $('groupStages'),
  groupStageAddBtn: $('groupStageAddBtn'),
  groupSaveBtn: $('groupSaveBtn'),
  groupExportBtn: $('groupExportBtn'),
  groupCopyRunbookBtn: $('groupCopyRunbookBtn'),
  groupDeleteBtn: $('groupDeleteBtn'),
  groupOrchestrationPreview: $('groupOrchestrationPreview'),

  /* 内容模板库（模板页） */
  templateView: $('templateView'),
  templateHero: $('templateHero'),
  templateHeroTitle: $('templateHeroTitle'),
  templateHeroSub: $('templateHeroSub'),
  templateNewBtn: $('templateNewBtn'),
  templateImportBtn: $('templateImportBtn'),
  templateRailImportBtn: $('templateRailImportBtn'),
  templateBuiltinFilter: $('templateBuiltinFilter'),
  templateRoleFilter: $('templateRoleFilter'),
  templateSeriesFilter: $('templateSeriesFilter'),
  templateSortSelect: $('templateSortSelect'),
  templateLibrary: $('templateLibrary'),
  templateListPane: $('templateListPane'),
  templateList: $('templateList'),
  templateEmpty: $('templateEmpty'),
  templateDetailPane: $('templateDetailPane'),
  templateDetailTitle: $('templateDetailTitle'),
  templateDetailMeta: $('templateDetailMeta'),
  templateTaxonomyBadges: $('templateTaxonomyBadges'),
  templateDetailActions: $('templateDetailActions'),
  templateEditBtn: $('templateEditBtn'),
  templateCopyBtn: $('templateCopyBtn'),
  templateDeleteBtn: $('templateDeleteBtn'),
  templateExportBtn: $('templateExportBtn'),
  templateDetailContent: $('templateDetailContent'),
  templateDetailExample: $('templateDetailExample'),
  templateVariables: $('templateVariables'),
  templateEditor: $('templateEditor'),
  templateNameInput: $('templateNameInput'),
  templateDescInput: $('templateDescInput'),
  templateCategoryInput: $('templateCategoryInput'),
  templateScopeSelect: $('templateScopeSelect'),
  templateRoleSelect: $('templateRoleSelect'),
  templateSeriesSelect: $('templateSeriesSelect'),
  templateContentTextarea: $('templateContentTextarea'),
  templateExampleTextarea: $('templateExampleTextarea'),
  templateSaveBtn: $('templateSaveBtn'),
  templateCancelBtn: $('templateCancelBtn'),

  /* 内容模板选择器 */
  templatePickerDialog: $('templatePickerDialog'),
  templatePickerTitle: $('templatePickerTitle'),
  templatePickerSearch: $('templatePickerSearch'),
  templatePickerCategory: $('templatePickerCategory'),
  templatePickerList: $('templatePickerList'),
  templatePickerMeta: $('templatePickerMeta'),
  templatePickerPreview: $('templatePickerPreview'),
  templatePickerVariables: $('templatePickerVariables'),
  templatePickerHint: $('templatePickerHint'),
  templatePickerReplaceBtn: $('templatePickerReplaceBtn'),
  templatePickerAppendBtn: $('templatePickerAppendBtn'),
  templatePickerCancelBtn: $('templatePickerCancelBtn'),
  templatePickerCloseBtn: $('templatePickerCloseBtn'),

  /* 风格库（预设页） */
  presetView: $('presetView'),
  presetHero: $('presetHero'),
  presetHeroTitle: $('presetHeroTitle'),
  presetHeroSub: $('presetHeroSub'),
  presetStats: $('presetStats'),
  presetNewBtn: $('presetNewBtn'),
  presetMultiToggle: $('presetMultiToggle'),
  presetRoleFilter: $('presetRoleFilter'),
  presetSeriesFilter: $('presetSeriesFilter'),
  presetSortSelect: $('presetSortSelect'),
  styleBands: $('styleBands'),
  presetEmpty: $('presetEmpty'),
  presetSelectionBar: $('presetSelectionBar'),
  presetSelectionCount: $('presetSelectionCount'),
  presetBulkPin: $('presetBulkPin'),
  presetBulkUnpin: $('presetBulkUnpin'),
  presetBulkGroup: $('presetBulkGroup'),
  presetBulkDelete: $('presetBulkDelete'),
  presetBulkClear: $('presetBulkClear'),

  /* 风格快速选择器 */
  stylePickerPopover: $('stylePickerPopover'),
  stylePickerTitle: $('stylePickerTitle'),
  stylePickerHint: $('stylePickerHint'),
  stylePickerSearch: $('stylePickerSearch'),
  stylePickerBody: $('stylePickerBody'),
  stylePickerClearBtn: $('stylePickerClearBtn'),
  stylePickerDoneBtn: $('stylePickerDoneBtn'),
  stylePickerPinBtn: $('stylePickerPinBtn'),
  stylePickerCloseBtn: $('stylePickerCloseBtn'),

  /* 任务页右栏 */
  flowSplitter: $('flowSplitter'),
  addFunctionBtn: $('addFunctionBtn'),
  functionGraph: $('functionGraph'),
  flowLegend: $('flowLegend'),
  ruleToggleBtn: $('ruleToggleBtn'),
  rulesPanel: $('rulesPanel'),
  rulesList: $('rulesList'),
  addRuleBtn: $('addRuleBtn'),

  /* 对话框与菜单 */
  editDialog: $('editDialog'),
  editTitle: $('editTitle'),
  editFields: $('editFields'),
  editStatus: $('editStatus'),
  editSaveBtn: $('editSaveBtn'),
  editCancelBtn: $('editCancelBtn'),
  editCloseBtn: $('editCloseBtn'),

  contextMenu: $('contextMenu'),
  projectContextMenu: $('projectContextMenu'),
  presetContextMenu: $('presetContextMenu'),
  fatal: $('fatal')
};

/* ── 元素与基础工具 ── */

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function clear(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

export function newId(prefix = 'id') {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function stop(event) {
  if (!event) return;
  event.stopPropagation();
  if (typeof event.preventDefault === 'function') event.preventDefault();
}

export function debounce(fn, wait = 250) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, wait);
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    timer = null;
    fn(...args);
  };
  return wrapped;
}

export function formatTime(ts) {
  const date = new Date(Number(ts) || Date.now());
  const pad = n => String(n).padStart(2, '0');
  return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

export function formatFullTime(ts) {
  const date = new Date(Number(ts) || Date.now());
  const pad = n => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

export function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

/* ── 领域着色 ── */

export const KINDS = ['fanout', 'panel', 'ask', 'check'];

export const KIND_META = {
  fanout: { label: '发散', color: '#ff8a65', text: '#8a3b1e' },
  panel: { label: '合议', color: '#ba68c8', text: '#6a2a76' },
  ask: { label: '收敛', color: '#64b5f6', text: '#1d4f7a' },
  check: { label: '校核', color: '#ffb74d', text: '#7a5200' }
};

export const STATUS_META = {
  idle: { label: '空闲', color: '#bdbdbd' },
  running: { label: '运行中', color: '#1a73e8' },
  waiting: { label: '等待确认', color: '#f0a400' },
  done: { label: '完成', color: '#2e9e4f' },
  error: { label: '出错', color: '#d64545' },
  stopped: { label: '已停止', color: '#9aa3ad' }
};

export function kindMeta(kind) {
  return KIND_META[kind] || KIND_META.ask;
}

export function statusMeta(status) {
  return STATUS_META[status] || STATUS_META.idle;
}

/** `〔发散〕` 前缀徽标。 */
export function kindBadge(kind) {
  const meta = kindMeta(kind);
  const badge = el('span', 'kind-badge', '〔' + meta.label + '〕');
  badge.style.background = meta.color;
  badge.style.color = meta.text;
  badge.dataset.kind = kind || 'ask';
  return badge;
}

export function statusBadge(status, extraText) {
  const meta = statusMeta(status);
  const node = el('span', 'status-badge ' + (STATUS_META[status] ? status : 'idle'));
  node.textContent = extraText || meta.label;
  node.dataset.status = status || 'idle';
  return node;
}

/* ── 文本 / 复制 ── */

export function truncate(text, limit) {
  const source = String(text == null ? '' : text);
  if (source.length <= limit) return source;
  return source.slice(0, Math.max(0, limit - 1)) + '…';
}

export async function copyText(text) {
  const value = String(text == null ? '' : text);
  if (!value) return false;
  try {
    if (navigator.clipboard && window.isSecureContext !== false) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (err) { /* 走兜底 */ }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, value.length);
    const ok = document.execCommand && document.execCommand('copy');
    document.body.removeChild(area);
    return !!ok;
  } catch (err) {
    return false;
  }
}

export function artifactShelfText(artifacts) {
  const entries = Object.entries(artifacts && typeof artifacts === 'object' ? artifacts : {})
    .filter(([name, text]) => name && typeof text === 'string');
  if (!entries.length) return '';
  const lines = ['━━━━━━━━ 产物架 · 可整段复制进下一次输入 ━━━━━━━━'];
  entries.forEach(([name, text]) => {
    lines.push('【产物·' + name + '】');
    lines.push(text);
    lines.push('');
  });
  lines.push('━━━━━━━━ 产物架结束 ━━━━━━━━');
  return lines.join('\n');
}
