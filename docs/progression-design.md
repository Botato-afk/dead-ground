# Run structure rethink: maps, objectives, waves

**Status:** design agreed on 2026-12-11. Steps 1–6 of the build order (under Decisions) are built; step 7, the budget harness and tuning, is next.

## Why
Today's structure is a five-map story campaign plus an endless mode. It isn't replayable:
- **Layouts never change.** Each map is generated from a seed fixed per map.
- **The difficulty jumps between maps instead of climbing within a run.** Map 1 stays too easy and map 5 is fiendishly hard.

The per-run skill web (`docs/skill-web-design.md`) assumes a roguelike run that starts easy and climbs, and the current maps don't provide one.

## What exists today (facts, 2026-12-11)
- **Modes.** There are two, story and endless. Story wins when its last step is done. Both modes are lost when no player is up.
- **Maps.** There are five: farm, city, fort, snow and lab. They are 96–128 m across, and each has its own zombie pool, miniboss and boss.
  - Zombie stats are the same on every map. Maps differ only in crowd size (×1.0 to ×1.4), the zombie types in the pool, and the length of the run.
  - Weapons unlock by map.
- **Objectives.** Story steps come in ten types: collect, activate, survive, defend, boss, extract, souls, hunt, deliver and escort. They run alongside the numbered rounds rather than driving them.
- **Rounds.** There's an 8 s break before the first and 10 s between rounds.
  - Spawn count, spawn rate and the cap on zombies alive all grow with the round number and the player count.
  - Zombie HP grows +16% per round, damage +4% (up to ×2), and speed +2.5% (up to +45%).
- **Points.** They pay for doors (750–1250), perks (2000–3000), the mystery box (950), the forge (maps 3–5 only) and the Upgrade Machine (1500, then +1000 per purchase).
- **Finale.** This is a cutscene after the map 5 story win, with no gameplay.
- **What each old map offers as an area:**
  - **Farm:** farmhouse with a radio, barn with silos, crop field, orchard, pond, graveyard, windmill, tool shed behind debris, helipad.
  - **City:** a grid of street blocks with a plaza and fountain, police station, two substations, subway and bunker behind a security gate, gas station, park. It is dark, with rain.
  - **Fort:** river and bridge with two pylons, APC on the far bank, walled base with towers, barracks, hangar, command center behind debris with a forge, container yard, tent camp.
  - **Snow:** generator shed, fenced research compound (lab with centrifuge, dorm), garage with a snowcat, ice field with a hive, cabins, a wreck.
  - **Lab:** a 3x3 grid of rooms, three reactors, a central lab, a sealed elevator, two debris doors. It is very dark, with embers.
- **Engine facts for a bigger map:**
  - **One theme per world.** Ground colour, trees, particles and darkness apply to the whole map, so areas with their own biome need per-area theming.
  - **Maps are code.** They're placed with absolute coordinates in `maps.js`, and there are no building prefabs. A region can be ported by offsetting its coordinates.
  - **Points of interest built as chunks (Q7)** would need prefab-style builders.
  - **At 256x256 nothing breaks, but several things get slower:**
    - Zombie pathing goes stale for about half a second (the field is rebuilt over 25–40 ticks).
    - The pre-painted ground canvas reaches about 268 MB while loading.
    - The renderer scans every row south of the camera each frame.
    - Snapshots carry every container, with no distance culling.
  - **Spawning already stays local to the players** on any map size.

## Decisions
- **Run length:** a full, winning run takes 20–25 minutes, the same for solo and co-op.
- **Skill points per run (decided 2026-12-15; replaces the skill web's 12 / 24 / 32):** targets are milestones in a build, and a range by route, not one number:
  - **Signature** (3 points) around the second objective.
  - **At the finale, playing safe:** about 14–15. That's the signature, a sidegrade and the first capstone: a clear build, with most of the sector still untaken.
  - **At the finale, playing risky:** 4–6 more (about 18–21), from danger offers and boss hunts, which always include a skill point. A second capstone comes into reach, but risk doesn't buy a whole extra capstone.
  - **Overtime:** the second capstone (about 20) on a safe route too.
  - **What counts (decided 2026-12-15):** levels and vote rewards. Any offer may still carry a skill point. Upgrade Machine picks are left out of the target until the economy rethink, and come on top.
  - **Playtested pace (decided 2026-12-16):** with the flatter XP curve a winning solo run (16½ minutes, 9 objectives, safe-ish route plus 4 Upgrade Machine buys) ended at level 19 with 27 points, the starting skill coming at 0:34. That pace felt right, so it stands over the milestones above, which were set before the curve changed: re-measure with `npm run budget` and move the targets to match, rather than slowing levelling back down.
  - **Run length, measured by bots (decided 2026-12-15):** 15–18 minutes to escape. Bots don't loot, shop or die, so real runs should land at 20–25.
- **Sources of variety, first pass:**
  - route choice: pick what comes next from options that show their reward;
  - an objective pool;
  - build variety from the skill web;
  - the enemy mix and bosses drawn per run;
  - run modifiers, through Bargains.

  Generated layouts are wanted, but later.
- **How a run ends:** a clear win at the end, then optional overtime where you keep going for score and more points, and can still die. Overtime is where the second capstone comes (see the skill point targets above).
- **Meta progression:** out of scope. The design should leave room for light unlocks later (new areas, objectives, modifiers or Bargains bought with Salvage), never raw power.
- **Story mode:** folded into the new mode. Today's story step types become the objective pool.
- **Run shape: one new, larger map with points of interest.** It brings together as much of the five old maps as possible, as areas of one world.
  - **Every area is designed carefully.** Each should be fun to fight through and host as many objective types as make sense for that place.
  - **Objectives pick new destinations every run.** For example, a delivery's pickup and drop-off points move from run to run.
- **Difficulty: progress plus time.** Each finished objective raises the threat a step, and the threat also creeps up slowly with time so stalling isn't free. Threat is the same scale everywhere.
- **No numbered rounds.**
  - Zombies spawn continuously, scaled by threat.
  - Objectives (defend, survive, carrying a delivery and so on) trigger hordes, and there are occasional roaming waves.
  - After each objective, about **15 seconds pass before spawns resume**. It's simply downtime to regroup, sort rewards and spend points; the game doesn't name it or show a timer.
- **End of the run: a final objective with a boss.**
  - Killing the boss **unlocks evac at once**; there's no hold timer.
  - An **extra objective** also appears, to give a reason to stay. Leaving through evac wins the run; staying is overtime.
  - **Overtime is a chain.** Each bonus objective done spawns a harder one, and evac stays open the whole time.
- **Salvage is the score.** It's shown arcade-style during the run: a running total, with pop-ups as it's earned and multipliers called out. Overtime links pay extra Salvage.
- **Geography: a soft gradient.** Runs start in the outskirts, and the inner areas mostly host later objectives and the finale. There's no hard gating.
- **The final boss is drawn per run** from the five (harvester, abomination, general, hivequeen, patient zero). Its home area hosts the final objective.
- **Choosing objectives: a team vote between three offers.** After each objective the team votes on the next:
  - **left:** always in the area you're already in;
  - **middle:** in a neighbouring area;
  - **right:** in one of the most dangerous areas.

  Only one objective is active at a time, so the team isn't pulled in several directions, and no two runs take the same path through the map.
- **The map: nine areas in a 3×3 layout**, each a condensed version of the best of one old map, about 64–80 m across. Danger tier is in brackets:

  ```
  Frozen Wilds [3]       │ Whiteout Station [3]   │ Fort Ironside [3]
  Woods & Graveyard [1]  │ Ground Zero [4]        │ Riverside [2]
  Farmstead [1]          │ Downtown [2]           │ Subway & Substations [2]
  ```

  - Areas that share an edge are neighbours, which drives the middle vote slot. Tiers 3–4 are the "most dangerous areas" for the right slot.
  - Ground Zero's elevator stays sealed except as patient zero's finale.
- **Built to be rearranged.** The layout must survive areas being moved, added or rearranged later:
  - Areas, neighbours and tiers are data, not code.
  - **Points of interest are as small as possible and independent of their area** (a barn, a substation, a reactor room). Each is built in its own local coordinates, so it can be reused as a module and later placed by a generator.
- **Size and engine:** about 216 m across, with three fixes:
  - zombie pathing limited to a range around the players;
  - ground painted lazily, area by area;
  - snapshot contents culled by distance.
- **Each area keeps its own look** (ground, trees, weather, darkness), blending across borders. The renderer moves from one theme per map to one per area.
- **Run flow:**
  - Spawn in a random tier 1 area; the first vote happens right away.
  - From objective 5 on, the finale is a **fourth vote option**; it's forced after objective 8.
  - Votes: majority wins, a tie is picked at random between the tied options, and with no votes after about 10 s the left option wins. In solo the pick is instant.
- **The other four bosses appear as rare "hunt" objectives** in their home areas, with top rewards.
- **Objectives per area.** Each area hosts at least 5 objective types, renamed to fit the place.
  - **Every slot role an area uses has at least 3 candidate spots**, so destinations change between runs.
  - Each area's zombie pool is its old map's pool.

  | Area | Objectives (where each can go) |
  |---|---|
  | Farmstead | Collect radio parts (farmhouse, barn, fields, shed). Deliver fuel (barn, silo or tractor → radio or generator). Activate the radio or well pump. Defend the farmhouse. Hunt runners. Boss: Harvester at the barn. |
  | Woods & Graveyard | Souls at the graveyard. Escort a survivor (camp → windmill or farm edge). Collect lost supplies (camp, windmill, well, orchard). Activate the windmill. Survive at the camp. |
  | Downtown | Defend the police station. Deliver medicine (gas station or police → plaza or park). Escort a drone across the blocks. Collect supplies from shops. Survive at the plaza. Hunt bloaters. Boss: Abomination at the plaza. |
  | Subway & Substations | Activate both substations against the clock. Souls in the subway. Defend the subway entrance. Deliver fuses between the substations. Hunt crawlers. |
  | Riverside | Collect charges, then activate them on the pylons. Defend the APC. Deliver the detonator (container yard → bridge). Escort across the bridge. Hunt armored zombies. |
  | Fort Ironside | Collect charges (barracks, hangar, command center). Defend a tower or the gate. Survive in the yard. Hunt armored zombies. Miniboss: Juggernaut at the hangar. Boss: General at the yard. |
  | Whiteout Station | Activate the generator. Defend the centrifuge. Collect samples. Deliver samples to the lab. Escort the snowcat. Hunt screamers. |
  | Frozen Wilds | Escort to the hive. Survive at the wreck. Collect samples (cabins, wreck, ice). Souls at the hive. Hunt leapers. Boss: Hivequeen at the hive. |
  | Ground Zero | Activate: shut down the reactors. Collect vials. Defend the central lab. Deliver the cure. Hunt phantoms. Boss: Patient Zero at the central lab, then evac by the elevator. |

  A new type, **Rescue** (find a survivor at a random spot, then escort them out), comes later. It fits every area.
- **How the map is built:**
  - **A point-of-interest module** (barn, substation, reactor room …) is a builder in its own local coordinates. It declares its footprint, its doorways or edges, **tagged slots** (pickup, drop-off, station, defend zone, boss arena, loot, perk, box) and an optional theme.
  - **An area** is data: module placements, filler, theme, tier and zombie pool.
  - **The map** is data: area placements and the neighbour graph.
  - Objectives look up slots only by tag, never by name. The old maps are ported module by module.
- **Economy placement (light; the economy items themselves get a full rethink later):**
  - one perk machine of each type, in different areas;
  - about 5 mystery box spots map-wide;
  - 3 Upgrade Machines (outskirts, middle, inner);
  - 2 forges (Fort, Whiteout Station).

  **Debris doors are removed entirely.** The placement rules are the part expected to outlive this pass.
- **Threat T** rises one step per objective and creeps up over time. It drives:
  - zombie HP, damage and speed (today's per-round formulas, using T);
  - spawn rate and the cap on zombies alive;
  - the elite and special mix;
  - box rarity.

  The skill web's `waveScale` becomes `threatScale(T)`, at the same +10% per step, and "once per wave" nodes (Miracle, Last Line) become **once per objective**.
- **Loot:** every item can drop anywhere, rarer the lower the area's danger tier.
  - **Which weapon:** each weapon has an **origin tier** from its old map (farm 1, city 2, fort 3, snow 3, lab 4). With **L = area tier + T ÷ 4**, its weight is its base weight × **0.35^max(0, origin − L)**. Weapons one step above L appear 35% as often, two steps 12%, and never zero.
  - **Which rarity:** `rollRarity` luck = **(area tier − 1) × 0.5 + T × 0.15**.
  - These constants are tuning knobs for the budget harness.
- **Endless mode is dropped**; overtime replaces it. **The finale cutscene plays after a win against patient zero.**
- **Rewards:** every objective gives points and XP. Each offer also shows **two** featured rewards, drawn from: skill point, weapon cache, perk, Bargain, supplies.

- **Downed players:**
  - **No bleed-out timer.** Zombies ignore downed players, as they do today.
  - You **crawl** at about 25% of walking speed.
  - **No shooting, grenades or ability.** You don't count toward objectives, and you drop anything you're carrying. Teammates revive you as today, and skill nodes like Field Surgeon and Dead Drop still work.
  - **Giving up:** hold a key for 2 s (shown while downed). You're dead until you respawn.
  - **Going down costs your perks.** Max-HP bonuses from levels and the skill web are kept, through death and respawn too.
  - **Losing:** if every player is down or dead, the run is lost. Solo keeps its one automatic self-revive (Second Wind).
- **Respawn:**
  - **When:** whichever comes first, the end of the current objective or 60 s after giving up.
  - **Where:** a spot between the living players.
  - **Gun:** a random one, from the loot formula anchored to the outskirts.
    - Weapon: L = 1 + T ÷ 4.
    - Rarity: luck = T × 0.1, capped at rare.
    - Full reserve, a few seconds of spawn protection, no perks.

    Late respawns stay viable, and dying can never reroll you into a better gun.
- **Overtime (provisional; not fully thought through and subject to change):**
  - Bonus objectives come through the normal three-option vote, with evac always offered as an extra option.
  - Every third link is a hunt of one of the other bosses.
  - Each link raises a Salvage multiplier.
- **Salvage and score:** shown arcade-style. The numbers are a first pass, open to rework in tuning (`SCORE` in `src/game/run.js`):
  - **Kills:** the zombie's points ÷ 20 (a walker is 3).
  - **Bosses and minibosses:** their points ÷ 5, with a pop-up naming them.
  - **Objectives:** 60 × the area's tier.
  - **Escape:** 500.
  - Each is × `threatScale(T)` × the overtime multiplier at the moment it's earned, so late and overtime play is worth more.
  - It's the team's score: everyone banks the same total. A running counter with pop-ups, and a breakdown table on the end screen.
- **Lobby and menus:**
  - A single "start run" button and the co-op lobby. Map selection, mode tabs and map unlocks go away.
  - The seed is shown at the end of the run and can be replayed.
  - The profile keeps Salvage totals, best score and runs played.
- **Build order** (each step ends playable with tests passing):
  1. **Engine for a big map:** pathing limited to a range around players, lazy ground painting, snapshots culled by distance, themes per area.
  2. **Module system:** module, area and map data, tagged slots, and one old map ported to prove it.
  3. **Threat and continuous spawning,** plus `threatScale` and "once per objective" in the skill web. Includes the downed and respawn rules, since respawning used to happen at round starts. **Built:** `THREAT` in `sim.js` holds its constants (creep, calm, ambient share, roaming packs, respawn wait).
  4. **Objectives on tags, the vote, and run flow:** start, finale offer, boss, evac, overtime. **Built**, as a "Run (preview)" lobby mode on Harvest Farm (its two areas):
     - `src/game/run.js` holds the run flow and its constants (`RUN`, `REWARDS`); each area's objective templates and home boss are in `src/data/areas.js`.
     - Rewards for now: skill point, weapon cache (a gun at each survivor's feet), free perk, supplies. Bargains wait for the economy rethink. The right ("danger") offer and boss hunts always include a skill point.
     - A run's hunt counts kills inside its area only, and points a team that's elsewhere to the area.
     - While a vote is open, number keys vote (not weapon slots or quick picks).
  5. **The other areas, ported:** the nine-area map. **Built**, as map 6, "The Quarantine Zone" (216 m, played as a run; the lobby's Run tab picks it):
     - Each area is one file pair: modules in `src/data/modules/<set>.js`, areas in `src/data/areas/<set>.js` (Harvest Farm's are in `src/data/areas.js`). A module or area key defined twice is an error at load.
     - `node scripts/check-area.mjs [--map] <area…>` checks one area against the contract (72 × 72, gateways clear and reachable from each other, 3+ slots per role, every objective template generates, every module builds in all 8 orientations) and can print it as an ASCII map.
     - The middle 12 m of every edge shared with a neighbour stays clear 4 m deep (`GATE` in `modules.js`), and nothing random grows in front of a module's doorway.
     - Zombies rise from the pool of the area they spawn in. A map can have several forges and Upgrade Machines.
     - Evac is at the final boss's home if it has a way out, else the nearest one. Ground Zero's elevator (`only: 'patientzero'`) opens only when Patient Zero was the final boss, and that win plays the old finale cutscene.
     - Harvest Farm (map 1) is now the Woods (north) and Farmstead (south), 72 × 144. The story maps 2–5 keep their old builds until step 6.
  6. **Salvage score UI, loot formula, lobby and menus,** and removing endless, story and debris doors. **Built:**
     - The game ships one map, the Quarantine Zone (now map 1). Maps 2–5, their stories, map unlocks and debris doors are gone.
     - **Modes:** `run`, and a hidden `sandbox` (no objectives, no bosses of its own) for tests and the perf harness. No menu reaches it.
     - **Tests** play a two-area copy of Harvest Farm (`src/harness/testmaps.js`, map 91, registered by `dist/testkit.mjs`) or the real map. Empty square maps (`plainMap(size)`) stand in where a test needs open ground. Objective steps are tested by scripting them onto a sandbox game (`scripted()` in `test/helpers.mjs`).
     - **Loot:** weapons carry an origin `tier` (1–4), and `LOOT` / `lootLevel` / `lootLuck` / `gunWeight` in `src/data/weapons.js` hold the formula above. Containers and the box read the tier of the area they're in.
     - **Lobby:** the nine areas by tier, a seed box (the host's; guests see it), and Start Run. The end screen shows the Salvage breakdown and the seed, with New Run and Replay Seed.
     - **Profile:** Salvage total, best run, runs played. The finale cutscene's lobby button unlocks on a Patient Zero win (or an old profile that beat Ground Zero's story).
     - The trailer recorder is deleted. The finale recorder (`--finale`) lives in `src/finalerec.js`.
     - `scripts/budget.mjs` still plays the old stories and has nothing to play until step 7 rebuilds it.
  7. **Budget harness on the new mode,** and tuning to the 20–25 minute run and the skill point milestones above. The harness reports points at the signature, the finale and overtime, for safe and risky voting. **In progress:**
     - `npm run budget` (`scripts/budget.mjs`): seeded bots play whole runs on the map (solo and 4-player, three aim tiers, safe and risky voting, 3 seeds). They walk to objectives along a path field, deal with zombies in their way, break a boss's drain, play 3 overtime objectives and leave. They're invulnerable, top up ammo, and find one gun per objective instead of looting; they don't use the forge, box, perks or machine. A run that doesn't finish reports what it was stuck on.
     - **Structure (decided):** the finale is offered from the 7th objective and forced at the 10th (`RUN`); threat rises 0.75 per objective (`THREAT.step`).
     - **Objective length:** `OBJ` in `src/game/run.js` scales the templates' numbers: defend timers ×2 (60-120 s; cut from ×3.5 after playtests found them too long and relentless), +10% for each overtime objective, activate time limits ×3.5, station holds ×1.6 solo plus ×0.8 per extra player (about 10 s a station alone, 24 s for a team of 4 that splits up; ×4 for everyone made 3 stations a 72 s slog solo), hunt kills ×3, soul kills ×2, collections ×2.5 (no more than the area has places), escorts at 0.6 speed, and kill counts +35% per player past the first. Template texts say `{count}`, `{time}`, `{limit}`, `{trips}` and `{places}`, filled from the scaled numbers.
     - **Multi-part objectives (decided):** deliveries are 3 trips (`OBJ.trips`) to one drop-off, each from its own pickup. The single-station repairs (Farmstead, Woods, Whiteout, the Wilds' fires) are three stations.
     - **XP:** `XP_CURVE` in `src/data/skills.js`: the first level costs 100 XP (about 8 walkers), each one after it 100 more (100, 200, 300 ...). It was 200 + 145 a level until playtests found levelling slow and level-ups coming mostly from objectives; the flatter curve gives about 4 more levels by the finale, so the point targets need measuring again. A kill's XP is divided by 1 + 0.3 per player past the first (`TEAM_XP.split`), so co-op levels as fast as solo. An objective's XP rises with its area's tier: 100 + 250 per tier above 1 (`RUN.xp`).
     - **Risky voting pays in XP (decided 2026-12-15):** a kill's XP is multiplied by the danger tier of the area it's in (`AREA_XP` in `sim.js`): ×1 in tier 1, ×1.1 in tier 2, ×1.8 in tier 3, ×2.2 at Ground Zero. Vote rewards are unchanged.
     - **Measured (2026-12-15, medians over 3 seeds):** at the finale, about 15 points voting safe (solo 14–16, 4-player 12–16; target 14–15), and about 5 more voting risky (+3 to +7; target 4–6). After 3 overtime objectives, 22–28 safe and 26–30 risky (target about 20). The finale comes at 7–13 minutes. Objective 2 is at 3–9 points, not 3: with vote rewards as they are (2 by then) and XP coming in at a steady rate, 3 would need early levels dearer than late ones.
     - **Open:** runs are about 25% short of 15–18 minutes to escape, partly because bots don't use the economy (weaker guns, but no time spent shopping either). Boss hunts take 30–40 seconds; giving bosses +10% HP per threat level made solo boss fights unwinnable for bots without the economy, so it was reverted. Revisit both once bots shop, or after playtests.

  Steps 1 and 2 can run in parallel.

## Deliberately left for later
- **Overtime's details.** The structure above is provisional.
- **Salvage scoring:** tuning the first-pass numbers.
- **The economy items themselves:** perks, box, forge, Upgrade Machine. Only their placement rules are set.
- **The Bargain list.** It's a reward type and a machine option; its contents get designed with the economy rethink.
- **The Rescue objective type.**
- **Generated layouts:** the module system is built so a generator can place modules later.
- **Meta progression:** Salvage gets something to buy, light unlocks only.
- **Counter zombies for overpowered builds (idea, 2026-12-16).** Strong builds are welcome: fun comes before strict balance, as long as every skill can reach one. If one ever stops being fun, challenge it with the enemy roster rather than weakening the build, so the build still feels strong against everything else. Seen so far: Drone Mode + Bulwark Mode took 0 damage from regular zombies even at a Ground Zero defend, and only bosses (which ignore the taunt) got through. Possible counters:
  - **Taunt-proof zombies:** ignore Bulwark Mode and Bait Bags the way bosses and minibosses already do (the `!z.boss && !z.mini` checks in `updateZombies`), e.g. a `def.ignoreTaunt` flag.
  - **Deployable hunters:** go for turrets, drones and walls first (wreckers, saboteurs), so a build that hides behind its Deployables has to defend them.
  - **More generally,** for each sector's strongest pattern a zombie that answers it without hard-countering it: one that reaches you past walls, shrugs off stuns or slows, or punishes standing still. Show up rarely and in higher threat or tier areas, so the strong build still gets most of the game.
