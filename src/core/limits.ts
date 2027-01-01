/**
 * Centralized guardrails & limits for the RulesetManifest v1.5 interpreter.
 * Keeps execution deterministic and within NovelAI's memoryLimit: 8 MB sandbox.
 */
export const INTERPRETER_VERSION = '0.1.111';
export const MANIFEST_SCHEMA_VERSION = 25;
export const MEMORY_LIMIT_MB = 8;

export const LIMITS = {
  maxAstNodes: 256,
  maxEvalStepsPerTurn: 5000,
  maxExplosions: 20,
  maxDiceCount: 50,
  maxDiceSides: 100000,
  maxBonusPenaltyDice: 5,
  maxHookDepth: 4,
  maxChargenLoopIterations: 1000,
  maxTableChainDepth: 8,
  maxSimDepth: 2,
  maxShardReadsPerTurn: 10,
  maxShardCache: 2,
  maxMemoRolls: 200,
  maxSnapshots: 30,
  maxAnCharsDefault: 1200,
  maxMemoryCharsDefault: 1800,
  maxVisibleListRowsDefault: 12,
  maxLogEntriesDefault: 3,
} as const;
