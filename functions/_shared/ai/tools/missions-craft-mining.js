// VOLT AI — the mission, reputation, hauling, crafting and mining tools, in one list for tools/index.js.
// Order matters only for ties between fast rules (earlier wins).

import { rankPath } from './rank-path.js';
import { reputationRanks } from './reputation-ranks.js';
import { haulingContracts } from './hauling-contracts.js';
import { findMissions } from './find-missions.js';
import { missionDetails } from './mission-details.js';
import { craftShoppingList } from './craft-shopping-list.js';
import { blueprintInfo } from './blueprint-info.js';
import { materialUses } from './material-uses.js';
import { dismantleRules } from './dismantle-rules.js';
import { scanSignal } from './scan-signal.js';
import { bestRefinery } from './best-refinery.js';
import { miningMethod } from './mining-method.js';
import { mineralWhere } from './mineral-where.js';
import { miningLocation } from './mining-location.js';

export const MISSIONS_CRAFT_MINING_TOOLS = [
  rankPath, reputationRanks, haulingContracts, findMissions, missionDetails,
  craftShoppingList, blueprintInfo, materialUses, dismantleRules,
  scanSignal, mineralWhere, bestRefinery, miningMethod, miningLocation
];
