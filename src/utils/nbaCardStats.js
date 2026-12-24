/* NBA season lines for the Cards page. The core feed repeats each counting
   stat as a total, a per-game average, and a per-48 rate, all under the same
   abbreviation. Cards show the per-game averages. */

function byName(categories) {
  const stats = {};
  for (const cat of categories || []) {
    for (const stat of cat.stats || []) {
      if (stat?.name && stats[stat.name] == null) stats[stat.name] = stat.displayValue;
    }
  }
  return stats;
}

function madeAttempted(made, attempted) {
  if (made == null || attempted == null || made === '' || attempted === '') return null;
  return `${made}-${attempted}`;
}

export function nbaCardSeasonMap(categories) {
  const stats = byName(categories);
  return {
    MIN: stats.avgMinutes ?? null,
    PTS: stats.avgPoints ?? null,
    REB: stats.avgRebounds ?? null,
    AST: stats.avgAssists ?? null,
    STL: stats.avgSteals ?? null,
    BLK: stats.avgBlocks ?? null,
    TO: stats.avgTurnovers ?? null,
    FG: madeAttempted(stats.avgFieldGoalsMade, stats.avgFieldGoalsAttempted),
    '3PT': madeAttempted(stats.avgThreePointFieldGoalsMade, stats.avgThreePointFieldGoalsAttempted),
    FT: madeAttempted(stats.avgFreeThrowsMade, stats.avgFreeThrowsAttempted),
  };
}
