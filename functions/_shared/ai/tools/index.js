// VOLT AI — the tools the assistant has. To add one: write it in its own file in this folder with
// defineTool() (see registry.js and find-ship.js), then add it to the list below.
// Order matters only for ties: earlier tools win when two fast rules score the same.

import { createRegistry } from './registry.js';
import { findShip } from './find-ship.js';
import { siteHelp } from './site-help.js';
import { marketInfo, upcomingEvents, recentNotices } from './legacy.js';
import { reviewLoadout, reviewJourney } from './context.js';
// ships, ship parts, personal gear (tools-ships-gear)
import { recommendShips } from './ship-search.js';
import { compareShips } from './ship-compare.js';
import { shipCargo } from './ship-cargo.js';
import { shipLoadout } from './ship-loadout.js';
import { findParts } from './find-parts.js';
import { partInfo } from './part-info.js';
import { findWeapons } from './find-weapons.js';
import { findArmor } from './find-armor.js';
import { gearItem } from './gear-item.js';
// trade, places, fleet (tools-trade-places-fleet)
import { commodityPrice } from './commodity-price.js';
import { tradePlace } from './trade-place.js';
import { tradeRoutes } from './trade-routes.js';
import { shipsForBudget } from './ships-for-budget.js';
import { placeInfo } from './place-info.js';
import { placeRoute } from './place-route.js';
import { findPlaces } from './find-places.js';
import { fleetRoster } from './fleet-roster.js';
// missions, reputation, hauling, crafting, mining (tools-missions-craft-mining)
import { MISSIONS_CRAFT_MINING_TOOLS } from './missions-craft-mining.js';

export const TOOLS = [
  findShip,
  compareShips,
  recommendShips,
  shipCargo,
  shipLoadout,
  findParts,
  partInfo,
  findWeapons,
  findArmor,
  gearItem,
  commodityPrice,
  tradePlace,
  tradeRoutes,
  shipsForBudget,
  placeInfo,
  placeRoute,
  findPlaces,
  fleetRoster,
  ...MISSIONS_CRAFT_MINING_TOOLS,
  marketInfo,
  upcomingEvents,
  recentNotices,
  siteHelp,
  reviewLoadout,
  reviewJourney
];

export const registry = createRegistry(TOOLS);
