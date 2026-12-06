/* 跨层动作注册表：由 main.js 注入，避免视图模块反向 import 入口。 */

const noop = () => {};

export const runtime = {
  renderAll: noop,
  renderFunctions: noop,
  renderRules: noop,
  renderProjectLive: noop,
  openTaskEditor: noop,
  openPresetEditor: noop,
  openPresetGroupDialog: noop,
  openFunctionEditor: noop,
  openCopyFunction: noop,
  openRuleEditor: noop,
  openProjectNameEditor: noop,
  openStepPicker: noop,
  requestRerunFunction: noop,
  runStart: noop,
  runContinue: noop,
  runRerun: noop,
  runStop: noop,
  openProject: noop,
  deleteProject: noop,
  switchSideTab: noop,
  setStatus: noop,
  save: noop,
  refreshState: noop,
  flashStatus: noop,

  /* 内容模板相关快捷动作（记录用户状态、字段套用、存为模板） */
  openTemplatePicker: noop,
  saveTextAsTemplate: noop,

  /* 风格快速选择器 */
  openStylePicker: noop,
  closeStylePicker: noop
};
