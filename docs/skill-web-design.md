# Skill web: design decisions

Status: design agreed, not yet implemented. Draft node content lives in the interactive mockup, [skill-web-mockup.html](skill-web-mockup.html). Treat every node name and number there as a proposal.

## Summary

Character classes are replaced by a **per-run, classless skill web** for a new roguelike mode. Every player spawns as a neutral survivor with guns only. Their **first level-up picks one of six starting skills**, which are today's six character abilities. Each later level gives one point to spend outward through that skill's sector of the web. A later "progression" mode with meta upgrades is out of scope for now.

## Decisions

### Scope
- **Roguelike mode only. No meta upgrades.** The web starts empty every run. Salvage-bought ability levels (`profile.levels`, `UPGRADE_COST`) are not used in this mode. What Salvage becomes is left for the progression mode.
- **Boons are absorbed into the web** as minor nodes. There is no separate boon pick.

### Run flow
- **Before the first level-up:** you spawn neutral, with a shared survivor look and no ability. Measured: the first level-up lands at a median of about 30–38s, with a range of 18–86s. That meets the 30–60s target.
- **First level-up = root pick.** You choose 1 of 6 starting skills, and it's final for the run. Your **look follows the root**: the character's existing colours and hat appear when you pick.
- **Each later level-up gives 1 web point.** Points bank on the existing `p.choices` queue.
- **Spending has two views:**
  - a **quick pick** (1/2/3 popup) offering reachable nodes on your recent path;
  - a **full web overlay** on a key, for planning.

  **The overlay shows only your own web.** At the first level-up it shows just the hub and the six starting skills. After the pick it shows only your skill's sector and its two border clusters, turned so the sector points straight up; other sectors are hidden entirely, not dimmed. The whole ring is a design view only. The mockup has a "Whole ring" toggle for this.

  Solo pauses while you pick; co-op doesn't. This matches current behaviour.
- **No refunds** within a run, for now.
- **The hidden +HP per level stays** (`LEVEL_HP`).
- **Upgrade Machine:** each purchase offers **+1 web point OR 1 of 2 Bargains**, at the existing rising price. Bargains are powerful trade-off effects, and the list is designed later with the map/POI overhaul.
- **Perk drinks** (Tough Brew, Quick Hands, Swift Step, Double Tap) stay as they are. They are flagged for later rebalancing because they stack with web stat nodes.

### Web structure
- **Central hub, with 6 skill sectors in a ring.** Clockwise: **Brick → Sparks → Volt → Rook → Mags → Doc → back to Brick**.
- **Sectors have hard walls.** You can only allocate in your own sector and in the two border clusters next to it.
- **Border clusters:** 3–5 nodes between each pair of neighbours. They are worded by **tag**, so they work for either owner.

| Border | Between | Theme |
|---|---|---|
| Engineering | Brick / Sparks | Deployables |
| Electrical | Sparks / Volt | Shock, stun |
| Ordnance | Volt / Rook | Explosions, area |
| Munitions | Rook / Mags | Grenades, ammo, weapon damage |
| Logistics | Mags / Doc | Pickups, sustain |
| Fortitude | Doc / Brick | Health, damage reduction |

- **Tags used by synergy nodes:**
  - **Deployable:** walls, turrets, supply bags
  - **Zone:** healing field, napalm, static field, burning ground
  - **Strike:** airstrike, lightning
  - **Pickup:** supply bags, scrap
  - **Stun:** a status from any source
- **Each sector is designed on its own terms.** There is no shared "Power / Tactics / Team" template, and tactical nodes may carry team benefits.
- **Minor nodes are themed to their sector** (Volt has Fleet Foot, Rook has Firepower and Deadeye). Each sector also has a few **off-theme** minors so unusual builds stay possible.

### Node types
| Type | Role |
|---|---|
| Minor | Small stat bump. These are the old boons. About a third are **conditional minors**: small, skill-flavoured conditions such as "+10% reload speed within 3m of your wall". The mockup marks them with a dot. |
| Notable | Adds or changes a behaviour. Should be interesting, not just stronger. |
| Signature choice | 3 equally strong options, pick 1, the rest are locked out. Sits **beside** the main path and is reachable by the **3rd point**. One option is today's level 5 effect. |
| Sidegrade fork | 2 options, pick 1, the other is locked out. Changes how the skill is delivered or used, and adds **one visible piece of gear**. |
| Capstone | A large, purely positive node at the end of a path. |

**No two big nodes may touch.** Notables, signatures, sidegrades and capstones are big nodes, and there must be at least one minor between any two of them. Shortcuts and crossings link minor to minor, so building a hybrid costs stat-only points.

**There's a crossroads at ring 6.** A single minor links the inner routes of the two outer lanes through the centre. A build can bring in a notable from the other lane for 3 points instead of 5 from the root. There is no outer ring, because that would make two capstones too cheap.

**The web comes first; XP gets tuned to fit it.** The measured budgets below are a reference, not a constraint.

### Sector layout (shared by all six)
- **Opening:**
  - **root → 1 minor → signature trio**, so the signature arrives at point 3;
  - **root → 1 minor → first notable** in each outer lane, also at point 3.
- **Minor spacing** between big nodes grows with depth: 1–2 near the root, 2–3 further out.
- **Braided routes.** Between a lane's notables there are two parallel 2-minor routes:
  - an **inner route**, themed to the skill, which leads to the crossroads;
  - an **outer route** (toughness, off-theme picks), which leads to the border.

  Picking a route is a small choice every few points.
- **Lane shape:** first notable → braid → second notable → braid → third notable, with a combo notable off the inner route → 2 minors → capstone.
- **Centre:**
  - the crossroads minor is the bottom of a **wheel** of 4 minors around the centre notable;
  - the **sidegrade pair** hangs off the top of the wheel;
  - then minors → centre notable → minor → centre capstone.
- **Rule check:** the mockup flags any two big nodes that touch.

| Milestone (cheapest route) | Point |
|---|---|
| Signature, first notable | 3 |
| Second lane notable | 6 |
| Centre notable (wheel) | 7 |
| Other lane's second notable, via crossroads | 8 |
| Sidegrade | 9 |
| Lane capstone | 12 |
| Centre capstone | 13 |
| Two capstones | about 20 |

**The web is purely beneficial.** Sidegrades change how a skill works but are not trade-offs. Trade-offs live in Bargains.

### Skills
- **Root strength is about today's level 4 numbers.** Today's level 5 signature effects become signature choices or sidegrades.
- **Today's passives are built into the root:** +25 HP, faster reloads, 2× revive speed, and so on.

| Skill | Lean | Signature choices | Sidegrade fork |
|---|---|---|---|
| Brick, Barricade | Balanced | Steel Walls (old L5) / Gatehouse / Rubble Field | Sandbag Ring / Long Line |
| Sparks, Sentry Turret | Mostly solo | Explosive Rounds (old L5) / Flame Sentry / Rail Sentry | Drone Mode / Emplacement |
| Volt, Chain Lightning | Solo | Overcharge (old L5) / Ball Lightning / Static Field | Conductor / Skybolt |
| Rook, Airstrike | Solo | Napalm (old L5) / Precision Strike / Creeping Barrage | Danger Close / Forward Observer |
| Mags, Supply Drop | Team | Mag Refill (old L5) / Special Rounds / Field Rations | Air Drop / Pack Mule |
| Doc, Healing Field | Team | Sanctuary (old L5) / Overflow / Adrenaline | Thrown Field / Field Aura |

- **What "lean" means:**
  - **Solo-leaning** sectors are about 70% self-buffs.
  - **Team-leaning** sectors are about 70% aura and ally effects, but keep enough self-benefit to work solo (for example, Doc's Self-Care).
- **Synergy mix:** mostly self-buffs plus your skill projecting auras onto allies, and about 2 cross-skill combo nodes per skill that react to tags.

### Size
Each sector has 49 nodes:
- 1 root
- 30 minors (about a third of them conditional)
- 10 notables (one is Brick's Warded Walls)
- 3 signature choices
- 2 sidegrade forks
- 3 capstones

Each border has 5 nodes. In total the web has 325 nodes, counting the hub.

**Point budget:** design targets, not measurements. Revised 2026-12-15 for the run structure (`docs/progression-design.md`); the original targets were 12 mid-run, 24 for a full run and 32 for a long run.

| Stage | Points |
|---|---|
| Around the second objective | 3: the signature |
| Finale, safe voting | about 14–15: signature, sidegrade, first capstone |
| Finale, risky voting | 4–6 more (about 18–21): a second capstone in reach |
| Overtime | about 20: the second capstone |

XP, machine prices and vote rewards get tuned to hit these.

**New third-tier lane notables (drafts):**

| Skill | Notables |
|---|---|
| Brick | Warded Walls, Barbed Wire |
| Sparks | Bulwark Mode, Overwatch |
| Volt | Slipstream, Magnetize |
| Rook | Bunker Buster, Tracer Rounds |
| Mags | Cook Off, Dead Drop |
| Doc | Stim Pack, House Call |

Dead Drop and House Call (remote revive) are aimed at the revive problem seen in playtests.

## Per-skill review decisions

### Brick
- **Steel Walls loses its spikes.** It is now pure toughness: 600 HP and 5 segments long. Spikes come only from the spike lane, so the three signatures stay equally strong.
- **Wall HP scales with the threat** (+10% per threat level), the same as every other skill's output (`scale` in `Sim.useAbility`). Today walls are the only ability that doesn't scale. This also means fewer wall-HP minor nodes are needed: Mortar Mix drops from 4 copies to 2.
- **New notable, Warded Walls:** Phantoms can't phase through your walls, Leapers can't jump them, and spit splashes harmlessly against them. It is the third notable in the left (Fortitude-side) lane. Leapers, Phantoms and Spitters were the zombies that made walls useless.
- **Last Line becomes a team capstone:** when an ally within 8m would go down, walls burst up around them and they're immune for 2s, once per wave per ally. It no longer overlaps Fortitude's Last Stand. It also targets a real problem: human playtests have struggled with reviving teammates.
- **Bastion is replaced by Splinter Burst:** a broken wall explodes for 200 damage and slows zombies within 3m for 2s. Nothing in the web may make walls unbreakable; that would undo the "never walled in" dismantle rule.
- **Kept as drafted:**
  - Spare Planks (+1 charge on a minor node, behind an off-theme detour);
  - the Sandbag Ring / Long Line sidegrade pair.

### Volt
- **The cooldown becomes charges: 2 charges, each recharging in 10s.** Damage per cast is unchanged. At level 4 a cast deals about 945 damage across 7 zombies; with 2 charges, sustained output is about 95 per second. The old 18s cooldown gave about 52, and a Sparks turret averages about 94. It reuses Brick's `charges` / `maxCharges` system.
- **Lightning Rod is replaced by Slipstream:** zombies you sprint past within 1.5m take 40 damage and are slowed. The mobility lane now rewards moving, not getting hit.
- **The "Storm Caller" sidegrade is renamed Skybolt,** because `Storm Caller` is already the map 5 tesla weapon.
- **Nodes reworked for charges:**
  - **Capacitor** (centre notable) now rewards holding: while both charges are full, your next cast deals +35% damage and stuns 0.5s longer. Its old kill refund would have kept the charges permanently full.
  - **Tempest** (capstone) gives +1 charge, for 3 in total, and arcs can hit the same zombie twice. This is the reward for spending fast.
  - **Kinetic Charge** now makes charges recharge 40% faster while sprinting, and Static Shoes gives +10% recharge speed while moving. The separate sprint meter is gone.
  - **Conductor** (sidegrade): each charge loads 6 chained gun shots instead of casting.
- **Design rule:** charge-based skills should offer both sides of the spend-or-hold choice somewhere in the sector.

### Doc
- **The instant revive stays in the root.** Every cast revives downed allies in range, which is today's level 3+ behaviour in `healField`. Doc is the team's answer to revives from the first minute, and the revive nodes build on it.
- **One field radius: 5m.** The cast pulse and the lingering zone share it, and Wide Field / Grand Field grow both. Today they differ: the pulse is 6.5m and the zone is a fixed `r: 4`.
- **House Call becomes a remote revive:** hold E on a downed ally from up to 8m away with line of sight, and keep moving while you do. It targets the playtest problem directly, which is having to stand still beside the body. A normal revive takes 4s of holding E within 2m (2s for Doc), and a downed player bleeds out after 45s.
- **The 33s recharge stays for now.** If playtesters feel stuck waiting, drop it to about 25s.

### Sparks
- **Turrets now outlast the recharge: each lasts 40s, the recharge is 22s, and up to 2 can be out.** Today a turret lasts 25s against a 30.5s recharge, so the level 4 "2 turrets at once" never happens, and Sentry Network's "+1 turret" would have done nothing. Per-shot damage drops from 36 to about 28 so total output stays near Volt's.
- **Placing a turret over the limit replaces your oldest one.** The replaced turret counts as expired, so Salvage and Recall still trigger. Today it is destroyed with no refund.
- **Turret HP grows +10% per threat level**, like walls and every skill's damage. Today only turret damage scales.
- **Emplacement has a time limit:** one turret that lasts 3× as long (2 minutes) with double HP, instead of lasting until destroyed. Nothing in the web may be permanently unbreakable, the same rule as Brick's walls.

### Rook
- **The recharge drops from 41.5s to 28s, with the barrage unchanged** (6 shells × 240). That was about two barrages per round instead of one, under the old round system. It stays a single recharge, not charges, because the strike is a finisher for a gun-first soldier. Air Superiority keeps the second charge as the capstone.
- **Danger Close is now a self-centred blast.** There is no targeting: the barrage erupts in a ring around Rook at once, and the blasts knock zombies away. The old text ("immune to your own shells") was a drawback that never existed, because player explosions can't hurt players (`explode` only hurts players when the source is a zombie).
- **Shell Shock and Concussion both stay in the left lane.** Two control nodes back to back let Rook spec into crowd control, which is a build worth having.
- **Idea for later: a passives-first tree.** Rook could get a sector built mostly from minor upgrades and passives instead of his skill. He would be the pick for casual players who just want to run and gun. For now Rook keeps the standard sector, and we work from it.

### Mags
- **New grab rule: anyone who would gain something from a bag can grab it.** That covers missing ammo, missing health (Field Rations), a grenade below max, being downed (Dead Drop), an ability on recharge (Strike Package), and so on. Today `grabSupply` only gives a bag to a living player who is short on ammo, which would have broken Field Rations, Dead Drop, Strike Package and Armory.
- **Solo Mags gets no help in the root.** Bags nobody grabs are a cost that the left lane pays down: Stockpile, Cook Off and Bait Bag. Mags stays the "Team" lean; Rook is the solo run-and-gun pick.
- **Supply Chain is now the right-lane capstone:** every drop also puts a bag at each ally's feet, wherever they are on the map. With Dead Drop on the same lane, that makes it a map-wide revive. It was the centre capstone ("each bag comes back once"), which overlapped Bulk Order (then called Overstock).
- **Bulk Order (was Overstock) moves to the centre capstone:** every ally can grab each bag once.

## Whole-web rules
- **Stacking.** Slows from different sources don't stack: only the strongest applies. Bonuses to damage taken (Kill Box, Ionize, Bait Bag, Overwatch, Target Painter and the like) add together. For example +20%, +25% and +20% make +65%, not ×1.8.
- **Threat scaling** (`threatScale`, once wave scaling). Anything that hurts zombies or soaks their damage grows +10% per threat level: skill damage, wall and turret HP, Doc's field burn, Cook Off, Splinter Burst, and so on. Healing, shields and ammo stay flat, because player health doesn't grow with the threat. Today Doc's `healField` doesn't receive `scale` at all, so the field burn needs it added.
- **Names are unique across the whole web,** and no sector reuses a prefix another sector already has. The whole-web pass renamed these nodes:

  | Old name | New name |
  |---|---|
  | Overclock | Spin Up |
  | Overload | Surge |
  | Overstock | Bulk Order |
  | Static Rounds | Shock Rounds |
  | Static Build-up | Amplifier |
  | Last Gasp | Death Rattle |
  | Supply Line | Field Dressing |
  | Mags's Grenade Belt | Deep Pockets (Munitions keeps Grenade Belt) |

- **Text must match the code.** Five of six sector reviews found a node whose text the code couldn't deliver: walls, turret count, Volt's cadence, Danger Close, and the bag grab rule. Every node needs a check in the feature tests when it's built.

## Point budget (measured, reference only)

These measurements predate the run structure: they're against the old 12 / 24 / 32 targets on the old maps, and step 7 of the progression rebuild measures again.

Measured with `npm run budget` (`scripts/budget.mjs`) on 2026-12-11, with the full skill web built.
- **The setup.** Seeded bots play endless mode for 25 minutes on all 5 maps, 2 seeds each, solo and 4-player. There are three tiers that differ in aim error and reaction time.
- **What's simplified.** The bots are invulnerable and their reserve ammo is topped up, since they don't loot. They start neutral and pick their starting skill at the first level-up, the same as players.
- **Points** are level-ups plus Upgrade Machine picks, counted as if half of the points earned went to the machine (all of them in brackets).
- **The stage times** come from the earlier story measurements: full run about 15 minutes solo and about 10 minutes co-op. Mid-run is half of that, and long run is about 1.7×.

| Bots | Mid-run (12) | Full run (24) | Long run (32) |
|---|---|---|---|
| weak, solo | 12 (14) at 7.5 min | 21 (24) at 15 min | 31 (35) at 25 min |
| average, solo | 13 (15) | 22 (26) | 34 (38) |
| strong, solo | 14 (16) | 24 (27) | 33 (38) |
| weak, 4-player | 12 (14) at 5 min | 19 (21) at 10 min | 22 (24) at 17 min |
| average, 4-player | 14 (15) | 20 (22) | 28 (31) |
| strong, 4-player | 14 (15) | 22 (24) | 26 (29) |

- **Co-op XP is shared by distance** (`TEAM_XP` and `teamXp` in `src/game/sim.js`). A teammate within 12m of a zombie someone else kills gets its full XP. The share fades in a straight line to 25% at 48m and stays there beyond. Bosses and minibosses give everyone full XP wherever they are.
  - Before this, a flat 25% share left co-op at about half of solo's points: about 7 / 12 / 17 at the three stages.
- **The XP curve stays `70 + 50 × rank`** (`xpForLevel` in `src/data/skills.js`). The best-fitting straight-line curve was `80 + 44 × rank`. It moved each stage by only about one point, which is less than the seed-to-seed noise, so the curve was left as it is.
- **Where it misses:**
  - The full run is 1–5 points short in co-op, because co-op runs are shorter.
  - The co-op long run tops out around 22–28: 4-player level-ups flatten after about 15 minutes.
  - The solo long run overshoots slightly.

## Open items
1. **The solo/co-op budget gap.** Mostly closed by distance-based co-op XP (see Point budget). Co-op still runs 1–5 points short at the full run. If playtests agree, the next levers are a co-op-only curve or a larger near-kill share. Machine prices also matter, because a player who saves up could buy more picks than the bot did.
2. **The Bargain list.** Designed later, with the POI overhaul.
3. **Perk drink rebalance.**
3b. **A passives-first Rook sector.** He may suit a unique sector built mostly from minor upgrades and passives instead of his skill, as the run-and-gun pick for casual players. He keeps the standard layout until this is tried (see Per-skill review decisions, Rook).
4. **Art workload:**
   - a neutral survivor look;
   - 6 root looks, which already exist;
   - 12 fork gear pieces.
5. **Number pass on every node.** The draft numbers in the mockup are unbalanced placeholders.
6. **Code areas affected:**
   - `src/data/characters.js` (becomes root definitions) and `src/data/boons.js` (becomes minor nodes);
   - new web data and allocation rules;
   - `Sim.gainXp`, `rollChoices` and `pickBoon`, the Upgrade Machine prompt;
   - `profile.js` (`levels` and `char` are unused in this mode);
   - HUD and pick UI;
   - character selection in the lobby;
   - net snapshot (`bo` becomes allocated nodes);
   - tests that assume characters or boons (`smoke`, `simtest`, `featuretest`, `coopstress`).

## Correction
The `boons.js` header comment ("Each level you pick 1 of 3") is out of date. Since commit e23931c, level-ups only add `LEVEL_HP`, and boon picks come only from the Upgrade Machine. The design above still holds: level-ups give web points again.
