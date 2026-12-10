/** Input format compatibility for the one-click Bridge importer. Pure functions. */
import {
  validateLayoutPlan,
} from './blueprint-core.js';

/** A complete native import bundle can be generated from a blueprint + ordered edits. */
const NATIVE_BRIDGE_SCHEMA = 'xiumi-bridge/v4';

export function asNativePlan(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (value.schema !== NATIVE_BRIDGE_SCHEMA) return null;
  if (value.mode !== 'native-layout' || !value.nativeLayout) throw new Error('原生导入包缺少 nativeLayout');
  return validateLayoutPlan(value.nativeLayout);
}
