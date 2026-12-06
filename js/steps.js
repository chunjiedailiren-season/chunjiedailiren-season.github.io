/* 层级计算、选择展开与功能图校验（纯函数）。 */

/** 拓扑层级；有环时抛错。返回 FunctionDef[][]。 */
export function buildLevels(functions) {
  const list = Array.isArray(functions) ? functions.filter(fn => fn && fn.id) : [];
  const ids = new Set(list.map(fn => fn.id));
  const done = new Set();
  let remaining = list.slice();
  const levels = [];
  let guard = list.length + 2;
  while (remaining.length) {
    if (guard-- < 0) throw new Error('技能图存在循环依赖');
    const ready = remaining.filter(fn => (Array.isArray(fn.inputs) ? fn.inputs : [])
      .every(token => !ids.has(token) || done.has(token)));
    if (!ready.length) throw new Error('技能图存在循环依赖');
    levels.push(ready);
    ready.forEach(fn => done.add(fn.id));
    remaining = remaining.filter(fn => !done.has(fn.id));
  }
  return levels;
}

/** 每个功能的执行顺序（1 起，层内按定义顺序）。 */
export function orderIndexById(functions) {
  const map = new Map();
  let index = 0;
  try {
    buildLevels(functions).forEach(level => {
      level.forEach(fn => {
        index += 1;
        map.set(fn.id, index);
      });
    });
  } catch (err) {
    (functions || []).forEach((fn, at) => map.set(fn.id, at + 1));
  }
  return map;
}

/** 每个功能所在层号（0 起）。 */
export function levelIndexById(functions) {
  const map = new Map();
  try {
    buildLevels(functions).forEach((level, levelIndex) => {
      level.forEach(fn => map.set(fn.id, levelIndex));
    });
  } catch (err) {
    (functions || []).forEach(fn => map.set(fn.id, 0));
  }
  return map;
}

/** 展开选择：补齐全部上游依赖。返回选中 id 列表（按定义顺序）。 */
export function expandIds(functions, selectedIds) {
  const list = Array.isArray(functions) ? functions : [];
  if (!Array.isArray(selectedIds) || !selectedIds.length) return list.map(fn => fn.id);
  const byId = new Map(list.map(fn => [fn.id, fn]));
  const selected = new Set(selectedIds.filter(id => byId.has(id)));
  let changed = true;
  while (changed) {
    changed = false;
    Array.from(selected).forEach(id => {
      const fn = byId.get(id);
      (Array.isArray(fn.inputs) ? fn.inputs : []).forEach(dep => {
        if (byId.has(dep) && !selected.has(dep)) {
          selected.add(dep);
          changed = true;
        }
      });
    });
  }
  return list.filter(fn => selected.has(fn.id)).map(fn => fn.id);
}

/** 某功能（按 inputs 关系）的全部上游 id。 */
export function ancestorsOf(functions, targetId) {
  const byId = new Map((functions || []).map(fn => [fn.id, fn]));
  const target = byId.get(targetId);
  const result = new Set();
  if (!target) return result;
  const walk = id => {
    const fn = byId.get(id);
    if (!fn) return;
    (Array.isArray(fn.inputs) ? fn.inputs : []).forEach(dep => {
      if (dep === targetId || result.has(dep)) return;
      result.add(dep);
      walk(dep);
    });
  };
  walk(targetId);
  return result;
}

/** 用 draft 功能替换同 id（或追加）后，其上游集合。 */
export function ancestorsWithDraft(functions, draftFn) {
  const list = (functions || []).filter(fn => fn.id !== draftFn.id).concat([draftFn]);
  return ancestorsOf(list, draftFn.id);
}

/** 检测把 draftFn.inputs 应用后的图是否有环。 */
export function inputGraphHasCycle(functions, draftFn) {
  const list = (functions || []).filter(fn => fn.id !== draftFn.id).concat([draftFn]);
  try {
    buildLevels(list);
    return false;
  } catch (err) {
    return true;
  }
}

/** 上游候选（用于 onFail.goto / reworkTargetId 下拉）。 */
export function upstreamCandidates(functions, draftFn) {
  const ancestors = ancestorsWithDraft(functions, draftFn);
  return (functions || []).filter(fn => fn.id !== draftFn.id && ancestors.has(fn.id));
}

/** 删除功能后清理所有引用。返回是否真有删除。 */
export function detachFunction(owner, functionId) {
  if (!owner || !Array.isArray(owner.functions)) return false;
  const before = owner.functions.length;
  owner.functions = owner.functions.filter(fn => fn.id !== functionId);
  owner.functions.forEach(fn => {
    fn.inputs = (Array.isArray(fn.inputs) ? fn.inputs : []).filter(id => id !== functionId);
    if (fn.reworkTargetId === functionId) fn.reworkTargetId = null;
    if (fn.onFail && fn.onFail.goto === functionId) fn.onFail = null;
  });
  return owner.functions.length !== before;
}

/** 已知产物名：其他功能写了什么 + 已有读取名。 */
export function knownArtifactNames(functions, exceptId) {
  const names = new Set();
  (functions || []).forEach(fn => {
    if (fn.id === exceptId) return;
    if (fn.writes) names.add(fn.writes);
    (fn.reads || []).forEach(name => names.add(name));
  });
  return Array.from(names).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

/** 一层里的功能名标签。 */
export function levelLabels(functions) {
  try {
    return buildLevels(functions).map(level => level.map(fn => '〔' + (fn.kind || 'ask') + '〕' + fn.name));
  } catch (err) {
    return [];
  }
}

export function expandFunctionIds(functions, selectedIds) {
  return expandIds(functions, selectedIds);
}
