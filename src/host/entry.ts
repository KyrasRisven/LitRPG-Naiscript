import { INTERPRETER_VERSION, LIMITS, MEMORY_LIMIT_MB } from '../core/limits.ts';

declare const api: any;

export function getInterpreterMeta(): {
  version: string;
  memoryLimitMb: number;
  maxAstNodes: number;
  maxSnapshots: number;
} {
  return {
    version: INTERPRETER_VERSION,
    memoryLimitMb: MEMORY_LIMIT_MB,
    maxAstNodes: LIMITS.maxAstNodes,
    maxSnapshots: LIMITS.maxSnapshots,
  };
}

if (typeof api !== 'undefined' && api?.v1?.log) {
  const meta = getInterpreterMeta();
  api.v1.log(`[LitRPG-Naiscript] Bootstrapped v${meta.version} (memoryLimit=${meta.memoryLimitMb}MB)`);
}
