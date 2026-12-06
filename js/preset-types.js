/* 预设类型：任务声明自己用哪几类预设，输入区/选择器只显示这些类型。 */

export const PRESET_TYPE_DEFS = [
  { key: 'input', label: '输入标签', hint: '问题链式短修饰（剧照 / 古装 / 特写…）' },
  { key: 'style', label: '影视风格', hint: '完整画风段落：传统影视 / 动画CG / 拟人CG' },
  { key: 'style-set', label: '画风预设', hint: '整套画风正文：真人写实 / 国漫3D / 写实CG / 日式平涂…' },
  { key: 'process', label: '流程载体', hint: '情绪板 / 概念分镜 / 制作分镜等版式与验收排他' }
];

export const PRESET_TYPE_KEYS = PRESET_TYPE_DEFS.map(item => item.key);

export function normalizePresetTypes(value) {
  if (!Array.isArray(value)) return PRESET_TYPE_KEYS.slice();
  const seen = new Set();
  for (const item of value) {
    const key = String(item || '').trim();
    if (PRESET_TYPE_KEYS.includes(key)) seen.add(key);
  }
  return Array.from(seen);
}

export function presetTypeOf(preset) {
  if (!preset) return 'input';
  if (PRESET_TYPE_KEYS.includes(preset.kind)) return preset.kind;
  const group = String(preset.group || '');
  if (group === '问题链') return 'input';
  if (group === '画风预设') return 'style-set';
  if (group === '流程预设') return 'process';
  if (group.startsWith('影视风格')) return 'style';
  return 'input';
}

export function presetTypeLabel(preset) {
  const key = presetTypeOf(preset);
  const found = PRESET_TYPE_DEFS.find(item => item.key === key);
  return found ? found.label : '输入标签';
}

export function taskPresetTypes(task) {
  return normalizePresetTypes(task && task.presetTypes);
}

export function presetAllowed(preset, allowedTypes) {
  const list = normalizePresetTypes(allowedTypes);
  return list.includes(presetTypeOf(preset));
}
