// The skill web: every run starts at the hub, the first level-up picks one of six starting
// skills (root nodes), and each later point is spent inside that skill's sector or the two
// border clusters next to it. Design and decisions: docs/skill-web-design.md.
//
// This file is the single source of truth for the web. Sim and client both import it, and
// scripts/mockup.js rebuilds docs/skill-web-mockup.html from it.
//
// Layout data below is written compactly, the same way the mockup does:
//   SLOTS  the shared sector skeleton: [slot, kind, ring, angle within wedge (-1..1), parents]
//   BSLOTS the border-cluster skeleton; "<x" and ">x" are parents in the left/right sector
//   SECT   per-sector content, in SLOTS order. An entry is a MIN key ("vigor", "haste/o" for
//          off-theme) or [name, desc, flag, kindOverride] where flag is "o", C (conditional) or a tag.
//   BORD   per-border content, in BSLOTS order.
import { SKILLS } from './skills.js';
// Kinds: H hub, R root (starting skill), M minor, N notable, S signature (pick 1 of 3),
// F sidegrade fork (pick 1 of 2), C capstone.
const WEDGE=22,BSPREAD=6.5,RAD=r=>30+r*42;
const SZ={H:20,R:15,C:14,N:10,S:11,F:9,M:7};
const BIG=new Set(["N","S","F","C"]);
const KIND={H:"Start",R:"Starting skill",M:"Minor",N:"Notable",S:"Signature choice · pick 1 of 3",F:"Sidegrade · pick 1 of 2",C:"Capstone"};
const MIN={vigor:["Vigor","+15 max health"],breath:["Second Breath","Health starts regenerating sooner and 20% faster"],aegis:["Aegis","+20 shield that recharges after 5s without damage"],thick:["Thick Skin","5% less damage taken"],thorns:["Thorns","Zombies that hit you take 15 damage"],power:["Firepower","+6% weapon damage"],trigger:["Hair Trigger","+6% fire rate"],hands:["Nimble Hands","+10% reload speed"],haste:["Fleet Foot","+5% move speed"],crit:["Deadeye","+5% chance to deal double damage"],band:["Bandolier","+15% max reserve ammo"],nade:["Grenadier","+15% grenade damage"],greed:["Scavenger","+10% points earned"],vamp:["Bloodthirst","Heal 2 HP per kill"],focus:["Focus","6% faster ability recharge"]};
// Shared sector skeleton: slot, kind, ring, angle within wedge (-1..1), parents.
// Lanes braid (inner route a / outer route b) between notables; the crossroads X links the two inner routes through a wheel of minors around the centre notable.
const SLOTS=[["root","R",1,0,""],["c2","M",2,0,"root"],["sA","S",3.6,-.4,"c2"],["sB","S",3.9,0,"c2"],["sC","S",3.6,.4,"c2"],
["l2","M",2,-.6,"root"],["l3","N",3,-.82,"l2"],["la4","M",4,-.64,"l3"],["la5","M",5,-.52,"la4"],["lb4","M",4,-.97,"l3"],["lb5","M",5,-.95,"lb4"],
["L6","N",6,-.74,"la5 lb5"],["lc7","M",7,-.55,"L6"],["lc8","M",8,-.55,"lc7"],["ld7","M",7,-.92,"L6"],["ld8","M",8,-.92,"ld7"],
["L9","N",9,-.75,"lc8 ld8"],["lx","N",9.4,-.4,"lc8"],["l10","M",10,-.7,"L9"],["l11","M",11,-.68,"l10"],["Lcap","C",12,-.62,"l11"],
["r2","M",2,.6,"root"],["r3","N",3,.82,"r2"],["ra4","M",4,.64,"r3"],["ra5","M",5,.52,"ra4"],["rb4","M",4,.97,"r3"],["rb5","M",5,.95,"rb4"],
["R6","N",6,.74,"ra5 rb5"],["rc7","M",7,.55,"R6"],["rc8","M",8,.55,"rc7"],["rd7","M",7,.92,"R6"],["rd8","M",8,.92,"rd7"],
["R9","N",9,.75,"rc8 rd8"],["rx","N",9.4,.4,"rc8"],["r10","M",10,.7,"R9"],["r11","M",11,.68,"r10"],["Rcap","C",12,.62,"r11"],
["X","M",5.8,0,"la5 ra5"],["Wl","M",6.7,-.24,"X"],["Wr","M",6.7,.24,"X"],["Wt","M",7.6,0,"Wl Wr"],["Fm","N",6.7,0,"X Wl Wr Wt"],
["F1","F",8.5,-.27,"Wt"],["F2","F",8.5,.27,"Wt"],["c9","M",8.7,0,"Wt"],["c10","M",9.7,0,"c9"],["Tm","N",10.6,0,"c10"],["c11","M",11.4,0,"Tm"],["Cc","C",12.3,0,"c11"]];
const BSLOTS=[["e1","M",6,-.6,"<rb5"],["e2","M",6,.6,">lb5"],["core","N",7.3,0,"e1 e2"],["t1","M",8.6,0,"core"],["t2","N",9.9,0,"t1"]];
const C="c"; // marks a conditional minor
const WALL=["Mortar Mix","+10% wall HP"],STAKES=["Sharpened Stakes","+20% spike damage"],CAL=["Calibration","+8% turret damage"],PLATE=["Armor Plating","+20% turret HP"],QD=["Quick Deploy","6% faster turret recharge"],LONG=["Long Shift","+5s turret duration"],VOLT=["Voltage","+8% lightning damage"],STUN=["Long Stun","+0.2s stun"],CHAIN=["Long Arc","+1 chain"],PAY=["Payload","+8% shell damage"],BR=["Blast Radius","+10% blast radius"],LIFE=["Shelf Life","+5s bag life"],POT=["Potency","+8% healing"],DUR=["Long Field","+1.5s field duration"],WIDE=["Wide Field","+10% field radius"];
// Content per sector, in SLOTS order: root, c2, sA, sB, sC, left lane (l2..Lcap), right lane (r2..Rcap), centre (X..Cc).
const SECT=[
{k:"br",name:"Brick",skill:"Barricade",lean:"Balanced",col:"#e8933a",nodes:[
["Barricade","Build wooden walls zombies must smash through. 460 HP (+10% per threat level, like every skill), 4 charges, 18.5s recharge, up to 4 walls standing. Built in: +25 max health. Look: hard hat and orange work shirt."],WALL,
["Steel Walls","Walls become reinforced steel: 600 HP instead of 460, and 5 segments long instead of 3."],
["Gatehouse","Every wall has a gate in its middle. You and your allies walk through it freely; zombies can't."],
["Rubble Field","Broken walls leave rubble for 8s that slows zombies crossing it 50%. Building a wall on your rubble clears it and gives back half a charge."],
// left lane: bodyguard, toward Fortitude
"vigor",["Cover","You and allies within 3m of your walls take 20% less damage."],
["Shoulder to Shoulder","5% less damage taken for each ally within 4m",C],"focus","thick","aegis",
["Hold Position","After standing still for 1s within 3m of one of your walls: +15% weapon damage and reload speed."],
["Sentry Duty","You and allies within 3m of your walls reload 10% faster",C],"vigor","breath","trigger/o",
["Warded Walls","Phantoms can't blink past your walls, and zombie spit and other projectiles that hit them do no damage."],
["Shelter","Allied Zones that touch your walls last 50% longer and grow 25%.","Zone"],
["Rally Point","You and allies within 3m of your walls regenerate 1 HP/s",C],"vigor",
["Last Line","When you or an ally within 8m would go down, they stay up at 1 HP, walls burst up around them for 6s and they're immune for 2s. Once per objective for each player."],
// right lane: spikes, toward Engineering
"thorns",["Spiked Barricades","Zombies that hit your walls take 26 damage per hit."],
STAKES,WALL,"power/o",["Spare Planks","+1 Barricade charge"],
["Kill Box","Zombies attacking your walls are marked for 2s: everyone deals +20% damage to them."],
["Bloodied Stakes","Zombies hurt by your spikes take +10% damage from you for 3s",C],STAKES,"crit/o",["Splinters","Spikes also slow attackers 20% for 1s",C],
["Barbed Wire","Zombies within 1.5m of your walls are slowed 30%."],
["Fortified Position","Deployables within 5m of your walls take 30% less damage, your walls included.","Deployable"],
STAKES,"thorns",
["Splinter Burst","When one of your walls breaks, it explodes: 200 damage (+10% per threat level) and a 40% slow for 2s to zombies within 3m."],
// centre: crossroads wheel, sidegrades, Tremor
"focus",["Busy Hands","Building a wall reloads 25% of your magazine",C],["Footing","5% less damage taken while touching a wall",C],["Spare Nails","8% faster Barricade recharge"],
["Foreman","When one of your walls breaks, you get half a charge back."],
["Sandbag Ring","Barricade builds a ring of short walls around you instead of a line, corners left open. Look: sandbag satchel."],
["Long Line","Barricade builds one wall twice as long, placed at your crosshair (up to 14m away). Look: sledgehammer on the back."],
"vigor","focus",["Tremor","Placing a wall knocks zombies beside it back 1.5m and stuns them for 1s (bosses stand firm)."],
["Groundwork","Walls placed in the last 5s take 25% less damage",C],
["Fortress","+2 walls standing. Walls that haven't been hit for 4s regenerate 2% of their HP per second."]]},
{k:"sp",name:"Sparks",skill:"Sentry Turret",lean:"Mostly solo",col:"#4f9be8",nodes:[
["Sentry Turret","Deploy an automated turret that shoots nearby zombies. 28 damage, 3.2 shots/s, lasts 40s, 400 HP (+10% per threat level), up to 2 out at once, 22s recharge. Placing a third replaces your oldest, which counts as expired. Built in: reload 15% faster. Look: goggles and blue overalls."],CAL,
["Explosive Rounds","Turret shots explode, splashing zombies within 1.3m for 40% of the shot's damage."],
["Flame Sentry","The turret becomes a 6m flamethrower: each burst hits every zombie in a 40° cone for half damage and sets it burning (half damage a second for 3s), and it leaves burning ground (a Zone) once a second."],
["Rail Sentry","The turret fires one piercing rail shot every 1.2s for 4× damage, hitting every zombie in a line (20% less for each one it passes through)."],
// left lane: tinkering and toughness, toward Engineering
"hands",["Spin Up","Placing a turret gives you +25% fire rate for 6s."],
["Hot Swap","Placing a turret gives you +10% reload speed for 6s",C],QD,PLATE,"vigor/o",
["Ammo Feed","Placing a turret tops up your magazine from reserve. You and allies within 4m of your turrets reload 25% faster."],
LONG,["Field Repairs","Placing a turret gives you and allies within 4m of it a 15 shield. Within 4m of your turret, you and allies gain 3 shield per second, up to 30",C],PLATE,"breath/o",
["Bulwark Mode","Zombies within 6m of your turret attack it instead (bosses ignore it), and it takes 25% less damage."],
["Shared Frame","Your turrets repair other Deployables within 4m, yours and allies', for 4% of their HP per second.","Deployable"],
PLATE,["Spite Circuits","Turrets deal +20% damage while below half HP",C],
["Death Rattle","A turret at 0 HP overloads: it can't be hurt and fires twice as fast for 5s, then explodes for 10× a shot's damage within 3m."],
// right lane: precision, toward Electrical
"crit",["Shared Targeting","Your turrets fire at the zombie you're aiming at (within 1.5m of your crosshair), if it's in their range."],
"trigger",CAL,"vamp/o",["Wide Sweep","+15% turret range"],
["Recall","Press Ability within 2m of one of your turrets to pick it up: the share of its time left comes back as that share of a charge."],
["Spotter","Zombies your turret has hit take +8% damage from you (not your turrets)",C],"crit","trigger",["Shock Rounds","Turret hits have a 10% chance to stun for 0.5s",C],
["Overwatch","Your turrets shoot zombies attacking you or allies first, and deal +30% damage to them."],
["Stun Lock","Your turrets deal +40% damage to stunned or slowed zombies, whoever stunned them.","Stun"],
CAL,["Twin Feed","Turrets fire 10% faster while two or more are out",C],
["Twin Barrels","Turrets fire two shots at once: the second at the next closest zombie, or the same one."],
// centre
QD,"hands",CAL,LONG,
["Salvage","When a turret expires or breaks it drops scrap for 15s: grab it for 30% of a charge back and a full magazine."],
["Drone Mode","The turret becomes a drone that follows you: it holds still while you're within 5m and trails after you when you go further. It deals 30% less damage. Look: drone controller backpack."],
["Emplacement","Only one turret, but it lasts 3× as long (2 minutes) and has double HP. Look: welding mask."],
PLATE,["Paint Marker","Your turrets fire 15% faster at zombies you've shot in the last 3s",C],
["Target Painter","Zombies your turret hits take +15% damage from you (not your turrets) for 3s."],CAL,
["Sentry Network","+1 turret out at once. Turrets within 10m of each other are linked by an arc that deals a turret shot's damage per second to zombies crossing it."]]},
{k:"vo",name:"Volt",skill:"Chain Lightning",lean:"Solo",col:"#a77cf0",nodes:[
["Chain Lightning","Lightning arcs between zombies and stuns them. 200 damage, chains to 7, 1.3s stun. 2 charges, each recharging in 10s. Built in: move 8% faster. Look: wild hair and purple lab coat."],VOLT,
["Overcharge","Every cast fires a second arc that starts from a different zombie, and both chain one extra time."],
["Ball Lightning","Cast launches a slow orb at your crosshair's direction: for 4s it zaps every zombie within 4m for 10% damage every 0.5s, then bursts for 60% damage within 3m, stunning."],
["Static Field","Every zombie your lightning hits leaves electrified ground (a Zone, 1.5m, 4s) that stuns each zombie entering it for 0.5s."],
// left lane: mobility, toward Electrical
"haste",["Flicker Step","Casting blinks you 4m in the direction you're moving (not when standing still)."],
["Afterimage","For 2s after a blink you take 15% less damage",C],"focus","aegis","band/o",
["Kinetic Charge","While sprinting (moving for 1s without stopping), your charges recharge 40% faster."],
"haste",["Static Shoes","+10% recharge speed while moving",C],"haste","vigor/o",
["Slipstream","While sprinting (moving for 1s without stopping), zombies you pass within 1.5m take 40 damage and are slowed 30% for 1s (once a second each)."],
["Arc Relay","When no zombie is in reach, your arcs jump through a Deployable within 8m (anyone's) to find one, without using up a chain.","Deployable"],
VOLT,["Storm Front","+10% lightning damage while moving",C],
["Thunderhead","While you move, a bolt hits the nearest zombie within 10m every 1.5s for 60 damage."],
// right lane: control, toward Ordnance
STUN,["Short Circuit","Zombies killed by your lightning burst, dealing 40 damage to zombies within 2m and stunning them 0.5s."],
CHAIN,VOLT,"power/o",["Grounding","Zombies you stun deal 20% less damage for 3s after the stun ends",C],
["Arc Leap","Allies within 1.5m of your lightning's path move 15% faster for 4s."],
STUN,["Conductive","Zombies standing in any Zone take +10% lightning damage",C],CHAIN,"crit/o",
["Magnetize","Lightning pulls every zombie it hits (not bosses) up to 1.5m toward the first target, bunching them up."],
["Ionized Ground","Your lightning stuns zombies standing in a Zone twice as long and electrifies the Zone: each zombie entering it is stunned 0.5s.","Zone"],
STUN,["Arc Flash","The first zombie hit takes +30% damage",C],
["Superconductor","No chain limit: lightning keeps jumping while a zombie is within 6m, losing 15% damage per jump."],
// centre
"focus",VOLT,STUN,CHAIN,
["Capacitor","While all your charges are full, your next cast deals +35% damage and stuns 0.5s longer."],
["Conductor","Each charge loads your gun with 6 charged shots instead of casting: each shot's first hit arcs on to 2 more zombies for 40% of your lightning damage, stunning half as long."],
["Skybolt","Lightning strikes from the sky at the zombie nearest your crosshair (within 3m) and chains outward from there."],
"focus",["Ion Trail","Zombies you stun stay 20% slower for 2s after the stun ends",C],
["Ionize","Zombies you stun take +25% damage from everyone while stunned."],VOLT,
["Tempest","+1 charge (3 in total), and arcs can hit the same zombie twice."]]},
{k:"ro",name:"Rook",skill:"Airstrike",lean:"Solo",col:"#9bb653",nodes:[
["Airstrike","Call a mortar barrage on a target. 6 shells, 240 damage each, 3.3m blasts, 28s recharge. Built in: +10% weapon damage. Look: helmet and olive fatigues."],PAY,
["Napalm","8 shells, and each leaves burning ground (a Zone, 2m) for 4s that deals 15% of a shell's damage per second."],
["Precision Strike","A quick-fire cannon: 3 charges, each one heavy shell (plus any Extra Shells) that hits the target 0.3s after you call it for 3× damage. 9s recharge per charge."],
["Creeping Barrage","Shells land in a line from 2m in front of you to the target, one after another over 3s, clearing a lane."],
// left lane: artillery, toward Ordnance
"power",["Shell Shock","Zombies that survive a shell are slowed 40% for 3s."],
BR,PAY,"breath/o","thick",
["Concussion","Shells stun zombies for 0.6s."],
BR,["Fire Mission","Shells landing within 3m of where another of your shells landed in the last 2s deal +15% damage",C],PAY,"vigor/o",
["Bunker Buster","Shells deal double damage to armored zombies and minibosses."],
["Incendiary","A shell landing in any Zone sets it ablaze: zombies inside burn for 20 damage per second (and for 1s after leaving).","Zone"],
PAY,["Shell Fragments","Shells throw shrapnel that hits zombies up to 5m away (in sight) for 20 damage",C],
["Gunship","Each Airstrike brings a gunship that circles you for 8s, shooting the nearest zombie within 12m every 0.3s for 25 damage."],
// right lane: marksmanship, toward Munitions
"crit",["Suppressive Fire","Hold the trigger for 2s and your fire rate rises 20% until you let go."],
"trigger","power","greed/o","nade",
["Resupply Run","Each Airstrike gives you a grenade (up to your max)."],
"crit",["Steady Aim","+10% crit chance while standing still",C],"trigger",["Trigger Discipline","Reloads started within 3s of a kill are 15% faster",C],
["Tracer Rounds","Your bullets mark zombies for 4s. Your next Airstrike sends one shell after each marked zombie within 8m of the target, landing on it."],
["Coordinated Fire","Turrets (anyone's) inside your strike area fire 50% faster for 5s.","Deployable"],
"crit",["Headhunter","Critical hits take 0.2s off the Airstrike recharge",C],
["Marksman","Critical hits deal 3× damage instead of 2×, and slow zombies 30% for 2s."],
// centre
PAY,"power",BR,["Extra Shell","+1 shell"],
["Veteran","Weapon kills take 0.4s off the Airstrike recharge."],
["Danger Close","No targeting: the shells burst at once in a ring 3.5m around you, throwing zombies (not bosses) 3m away from you."],
["Forward Observer","Spotter shells: each shell steers onto the nearest zombie within 3m of where it would land, so none are wasted on empty ground."],
PAY,["Danger Pay","+10% weapon damage for 5s after calling a strike",C],
["Covering Fire","From calling an Airstrike until its last shell lands, you and allies within 10m get +20% weapon damage."],BR,
["Air Superiority","Airstrike gets a second charge."]]},
{k:"ma",name:"Mags",skill:"Supply Drop",lean:"Team",col:"#f2c14e",nodes:[
["Supply Drop","Drop supply bags around you; anyone who would gain something from one can grab it. 3 bags, each a full ammo restock and +1 grenade, bags last 30s, 41s recharge. Built in: +25% max reserve ammo. Look: beanie and tan vest."],"band",
["Mag Refill","Bags also refill magazines."],
["Special Rounds","Grabbing one of your bags gives 12s of incendiary rounds: bullets set zombies burning for 12 damage a second for 3s."],
["Field Rations","Bags also heal 35 HP and give a 25 shield."],
// left lane: ordnance and stockpiles, toward Munitions
"nade",["Grenade Crate","Bags hold one more grenade."],
LIFE,"focus","haste/o",["Deep Pockets","+1 max grenade"],
["Stockpile","Bags that expire with nobody grabbing them give back 40% of the recharge, shared between them (all 3: 40%)."],
"nade",["Spare Pins","Grenades thrown within 5s of a drop deal +25% damage",C],"band","power/o",
["Cook Off","Bags that expire unopened explode for 150 damage within 3m."],
["Feed the Guns","A drop tops up Deployables within 5m (anyone's): turrets get +10s, walls repair 100 HP.","Deployable"],
"nade",LIFE,
["Armory","Every third drop includes a weapon crate: whoever grabs it gets a Thumper launcher in place of the gun in hand for 20s."],
// right lane: support, toward Logistics
"greed",["Fair Share","Ammo you pick up is shared: allies within 8m get half of it too."],
"band",LIFE,"vigor/o","hands",
["Bait Bag","Your bags pull in zombies within 8m (unless a player is within 3m of them), and zombies within 4m of a bag take +20% damage."],
"greed",["Rationing","Allies who grab your bag heal 10 HP",C],"band",["Runner","+10% move speed for 4s after a drop",C],
["Dead Drop","Downed allies can grab your bags: they get back up with 30 HP."],
["Strike Package","Grabbing your bag takes 4s off the grabber's ability recharge.","Pickup"],
"greed",["Thrifty","Grabbing your own bag gives back 10% of the recharge",C],
["Supply Chain","Every drop also puts a bag at each ally's feet, wherever they are on the map."],
// centre
"focus","nade","greed",LIFE,
["Quartermaster's Cut","When an ally grabs your bag, you earn 50 points and they get +10% weapon damage for 10s."],
["Air Drop","Bags land around your crosshair, up to 30m away, instead of around you."],
["Pack Mule","No bags: you carry the supplies. You and allies within 5m regain 3% reserve ammo per second, and Ability gives you and every ally within 8m a full restock."],
"band",["Cheer","Allies within 6m of you reload 5% faster",C],
["Morale","Allies within 6m of you get +10% reload speed and fire rate."],"focus",
["Bulk Order","Every player can grab each bag once, instead of the first grab using it up."]]},
{k:"dc",name:"Doc",skill:"Healing Field",lean:"Team",col:"#eeeae0",nodes:[
["Healing Field","Heal allies within 5m for 70 and instantly revive any downed ally in range, then leave a 5m field for 7s that heals 10 HP/s and burns zombies for 18/s. 33s recharge. Built in: revive teammates twice as fast. Look: white coat and red-cross cap."],POT,
["Sanctuary","Cast heals 85 instead of 70 and makes everyone in range invulnerable for 1.5s."],
["Overflow","Your healing beyond full health becomes a shield, up to 50."],
["Adrenaline","Anyone your heals reach (the field too) gets +20% move speed and fire rate for 5s."],
// left lane: triage, toward Logistics
"vamp",["Triage","Your heals are 50% stronger on anyone below 40% health."],
POT,DUR,"crit/o","greed",
["Leech Field","Zombies that die in your field heal everyone inside for 5."],
DUR,["Bedside Manner","Healing an ally below 30% health also gives them a 15 shield",C],"vamp","hands/o",
["Stim Pack","Your field puts out burning, and anyone inside it takes no damage from acid or fire pools."],
["Combat Medic","Deployables inside your field (anyone's) are repaired 20 HP/s.","Deployable"],
POT,["Quick Fix","Reviving someone inside your field is 25% faster",C],
["Grand Field","Field radius +40%, and it lasts twice as long."],
// right lane: self-reliance and protection, toward Fortitude
"vigor",["Self-Care","Your heals restore 30% more to you, and you regenerate 2 HP/s more inside your own field."],
"breath","focus","aegis","trigger/o",
["Antiseptic","Field damage to zombies is doubled, and zombies inside are slowed 25%."],
WIDE,["Sterile Zone","Zombies inside your field deal 10% less damage",C],"vigor","thick",
["House Call","Revive downed allies from up to 8m away, as long as you can see them."],
["Shared Remedy","You and allies standing in any other Zone (anyone's napalm, static or field) heal at half your field's rate.","Zone"],
WIDE,["Lingering Care","Anyone in your field also regenerates 3 HP/s, and keeps it for 3s after leaving",C],
["Lifeline","Tether to the most hurt ally within 12m (lowest share of health): they regenerate 4 HP/s and take 15% less damage."],
// centre
POT,DUR,WIDE,"focus",
["Field Surgeon","Downed allies inside your field get back up on their own after 3s there."],
["Thrown Field","The cast and the field land at your crosshair, up to 15m away. Look: bandolier of medkit canisters."],
["Field Aura","The field stays on you as a moving aura for its whole duration. Look: glowing canister backpack."],
POT,["Steady Hands","Revives are 15% faster",C],
["Second Wind","Allies you revive come back at full health with +30% move speed for 3s."],"vigor",
["Miracle","Once per objective, an ally who would go down inside your field is revived on the spot instead."]]}];
const BORD=[
{name:"Engineering",nodes:[["Reinforced Frames","+15% HP for your Deployables"],["Quick Assembly","6% faster recharge for Deployable skills"],["Shock Plating","Zombies that hit your Deployables take 15 damage (+10% per threat level) and are slowed 30% for 1s."],["Reinforced Frames","+15% HP for your Deployables"],["Scrap Recovery","When one of your Deployables is broken, gain a grenade and 20% of a charge back."]]},
{name:"Electrical",nodes:[["Amplifier","+8% ability damage"],["Insulation","+20 shield that recharges after 5s without damage"],["Tesla Coil","Your ability's hits (turret shots, chain lightning) arc to one more zombie within 5m for 50% damage."],["Charged Rounds","+8% chance to deal double damage to stunned or slowed zombies",C],["Surge","Every fourth use of your ability deals double damage."]]},
{name:"Ordnance",nodes:[["Wide Blasts","+10% area for your Strikes and Zones"],"nade",["Aftershock","1s after your ability lands, a smaller pulse hits the same spot for 30% damage: where Chain Lightning first hit (2.5m), or each Strike shell (70% of its size)."],["Concussive","Your explosions stun for 0.4s",C],["Cluster Grenades","Grenades throw out 3 bomblets that burst 2m away 0.4s later, each for 30% of the grenade's damage within 2m."]]},
{name:"Munitions",nodes:[["Hollow Points","+6% weapon damage"],"band",["Hot Brass","Reloading an empty magazine gives +20% fire rate for 4s after the reload."],["Grenade Belt","+1 max grenade"],["Ammo Discipline","Every fourth shot costs no ammo."]]},
{name:"Logistics",nodes:["greed","focus",["Care Package","Your bags and Zones also restore 15% ammo and 15 HP (a Zone once per ally)."],["Field Kit","Reviving an ally gives you both a 25 shield",C],["Field Dressing","Each time you use your ability, allies within 10m regain 10% of their health."]]},
{name:"Fortitude",nodes:["vigor","thick",["Hold the Line","You and allies within 6m of you take 8% less damage."],"breath",["Last Stand","Once per run, get back up on your own when you go down."]]}];

// ------------------------------------------------------------ what each node does
// Stat minors add numbers into p.mods (summed across every node you hold). Every other node
// names a behaviour (fx) that the sim implements by name. A node is takeable only once it is
// built: stat minors and roots always are, fx nodes once their name is in BUILT.
//
// Mod keys (all "+x", summed):
//   maxHp  regen (faster, sooner)  shield  dmgTaken (less)  thorns  weaponDmg  fireRate  reload
//   moveSpeed  crit  reserve  grenadeDmg  pointGain  killHeal  recharge (faster)  reviveSpeed
//   abilityDmg  spikeDmg  structHp  duration (seconds)  area  range  charges  chains  stun (s)
//   shells  healing  maxGrenades
export const MINOR_MODS = {
  vigor: { maxHp: 15 }, breath: { regen: 0.2 }, aegis: { shield: 20 }, thick: { dmgTaken: 0.05 },
  thorns: { thorns: 15 }, power: { weaponDmg: 0.06 }, trigger: { fireRate: 0.06 }, hands: { reload: 0.1 },
  haste: { moveSpeed: 0.05 }, crit: { crit: 0.05 }, band: { reserve: 0.15 }, nade: { grenadeDmg: 0.15 },
  greed: { pointGain: 0.1 }, vamp: { killHeal: 2 }, focus: { recharge: 0.06 },
};
// Named stat minors. Skill-specific ones ("+8% lightning damage") map to generic keys, because
// a run only ever has one skill.
export const NAMED_MODS = {
  'Mortar Mix': { structHp: 0.1 }, 'Sharpened Stakes': { spikeDmg: 0.2 }, 'Calibration': { abilityDmg: 0.08 },
  'Armor Plating': { structHp: 0.2 }, 'Quick Deploy': { recharge: 0.06 }, 'Long Shift': { duration: 5 },
  'Voltage': { abilityDmg: 0.08 }, 'Long Stun': { stun: 0.2 }, 'Long Arc': { chains: 1 },
  'Payload': { abilityDmg: 0.08 }, 'Blast Radius': { area: 0.1 }, 'Shelf Life': { duration: 5 },
  'Potency': { healing: 0.08 }, 'Long Field': { duration: 1.5 }, 'Wide Field': { area: 0.1 },
  'Spare Nails': { recharge: 0.08 }, 'Spare Planks': { charges: 1 }, 'Wide Sweep': { range: 0.15 },
  'Deep Pockets': { maxGrenades: 1 }, 'Grenade Belt': { maxGrenades: 1 }, 'Extra Shell': { shells: 1 },
  'Reinforced Frames': { structHp: 0.15 }, 'Quick Assembly': { recharge: 0.06 }, 'Amplifier': { abilityDmg: 0.08 },
  'Insulation': { shield: 20 }, 'Wide Blasts': { area: 0.1 }, 'Hollow Points': { weaponDmg: 0.06 },
};
// Behaviours the sim implements. A node whose fx is not listed here shows as "not built yet".
export const BUILT = new Set([
  // Brick sector
  'steelWalls', 'gatehouse', 'rubbleField', 'cover', 'shoulderToShoulder', 'holdPosition', 'sentryDuty', 'wardedWalls',
  'shelter', 'rallyPoint', 'lastLine', 'spikedBarricades', 'killBox', 'bloodiedStakes', 'splinters', 'barbedWire',
  'fortifiedPosition', 'splinterBurst', 'busyHands', 'footing', 'foreman', 'sandbagRing', 'longLine', 'tremor',
  'groundwork', 'fortress',
  // Engineering border (Brick / Sparks)
  'shockPlating', 'scrapRecovery',
  // Sparks sector
  'explosiveRounds', 'flameSentry', 'railSentry', 'spinUp', 'hotSwap', 'ammoFeed', 'fieldRepairs', 'bulwarkMode',
  'sharedFrame', 'spiteCircuits', 'deathRattle', 'sharedTargeting', 'recall', 'spotter', 'shockRounds', 'overwatch',
  'stunLock', 'twinFeed', 'twinBarrels', 'salvage', 'droneMode', 'emplacement', 'paintMarker', 'targetPainter',
  'sentryNetwork',
  // Electrical border (Sparks / Volt)
  'teslaCoil', 'chargedRounds', 'surge',
  // Volt sector
  'overcharge', 'ballLightning', 'staticField', 'flickerStep', 'afterimage', 'kineticCharge', 'staticShoes', 'slipstream',
  'arcRelay', 'stormFront', 'thunderhead', 'shortCircuit', 'grounding', 'arcLeap', 'conductive', 'magnetize',
  'ionizedGround', 'arcFlash', 'superconductor', 'capacitor', 'conductor', 'skybolt', 'ionTrail', 'ionize', 'tempest',
  // Ordnance border (Volt / Rook)
  'aftershock', 'concussive', 'clusterGrenades',
  // Rook sector
  'napalm', 'precisionStrike', 'creepingBarrage', 'shellShock', 'concussion', 'fireMission', 'bunkerBuster', 'incendiary',
  'shellFragments', 'gunship', 'suppressiveFire', 'resupplyRun', 'steadyAim', 'triggerDiscipline', 'tracerRounds',
  'coordinatedFire', 'headhunter', 'marksman', 'veteran', 'dangerClose', 'forwardObserver', 'dangerPay', 'coveringFire',
  'airSuperiority',
  // Munitions border (Rook / Mags)
  'hotBrass', 'ammoDiscipline',
  // Mags sector
  'magRefill', 'specialRounds', 'fieldRations', 'grenadeCrate', 'stockpile', 'sparePins', 'cookOff', 'feedTheGuns',
  'armory', 'fairShare', 'baitBag', 'rationing', 'runner', 'deadDrop', 'strikePackage', 'thrifty', 'supplyChain',
  'quartermastersCut', 'airDrop', 'packMule', 'cheer', 'morale', 'bulkOrder',
  // Logistics border (Mags / Doc)
  'carePackage', 'fieldKit', 'fieldDressing',
  // Doc sector
  'sanctuary', 'overflow', 'adrenaline', 'triage', 'leechField', 'bedsideManner', 'stimPack', 'combatMedic', 'quickFix',
  'grandField', 'selfcare', 'antiseptic', 'sterileZone', 'houseCall', 'sharedRemedy', 'lingeringCare', 'lifeline',
  'fieldSurgeon', 'thrownField', 'fieldAura', 'steadyHands', 'secondWind', 'miracle',
  // Fortitude border (Doc / Brick)
  'holdTheLine', 'lastStand',
]);

// ------------------------------------------------------------ build the graph
export const SKILL_OF = { br: 'brick', sp: 'sparks', vo: 'volt', ro: 'rook', ma: 'mags', dc: 'doc' };
export const SKILL_ORDER = SECT.map((s) => SKILL_OF[s.k]); // ring order, clockwise from the top
const camel = (s) => s.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean)
  .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join('');
const pol = (r, deg) => { const a = (deg * Math.PI) / 180; return [r * Math.cos(a), r * Math.sin(a)]; };

function entry(c) {
  if (typeof c === 'string') {
    const [k, f] = c.split('/');
    return { name: MIN[k][0], desc: MIN[k][1], off: f === 'o', cond: false, tag: '', kind: '', mods: MINOR_MODS[k] };
  }
  const f = c[2] || '';
  return { name: c[0], desc: c[1], off: f === 'o', cond: f === C, tag: f && f !== 'o' && f !== C ? f : '', kind: c[3] || '', mods: NAMED_MODS[c[0]] };
}

/** id -> node. Ids are "<sector key>.<slot>" ("br.L6"), "b<border>.<slot>" ("b0.core") and "hub". */
export const NODES = new Map();
NODES.set('hub', { id: 'hub', kind: 'H', name: 'Survivor', desc: 'Where every run starts.', x: 0, y: 0, sector: -1, border: -1, parents: [], group: '' });
SECT.forEach((s, i) => {
  s.th = -90 + i * 60;
  SLOTS.forEach(([slot, kind, r, a, par], j) => {
    const e = entry(s.nodes[j]);
    const [x, y] = pol(RAD(r), s.th + a * WEDGE);
    const k = e.kind || kind;
    const node = {
      id: `${s.k}.${slot}`, kind: k, name: e.name, desc: e.desc, off: e.off, cond: e.cond, tag: e.tag, x, y,
      sector: i, border: -1, skill: SKILL_OF[s.k],
      group: kind === 'S' ? `${s.k}.sig` : kind === 'F' ? `${s.k}.fork` : '',
      parents: slot === 'root' ? ['hub'] : par.split(' ').map((p) => `${s.k}.${p}`),
    };
    if (k === 'R') node.root = SKILL_OF[s.k];
    else if (e.mods && k === 'M' && !e.cond) node.mods = e.mods;
    else node.fx = camel(e.name);
    NODES.set(node.id, node);
  });
});
BORD.forEach((b, i) => {
  const th = -90 + i * 60 + 30, L = SECT[i], R = SECT[(i + 1) % 6];
  b.th = th;
  BSLOTS.forEach(([slot, kind, r, bb, par], j) => {
    const e = entry(b.nodes[j]);
    const [x, y] = pol(RAD(r), th + bb * BSPREAD);
    const k = e.kind || kind;
    const node = {
      id: `b${i}.${slot}`, kind: k, name: e.name, desc: e.desc, off: e.off, cond: e.cond, tag: e.tag, x, y,
      sector: -1, border: i, group: '',
      parents: par.split(' ').map((p) => (p[0] === '<' ? `${L.k}.${p.slice(1)}` : p[0] === '>' ? `${R.k}.${p.slice(1)}` : `b${i}.${p}`)),
    };
    if (e.mods && k === 'M' && !e.cond) node.mods = e.mods;
    else node.fx = camel(e.name);
    NODES.set(node.id, node);
  });
});

/** id -> neighbour ids (edges are undirected) */
export const ADJ = new Map([...NODES.keys()].map((id) => [id, []]));
export const EDGES = [];
for (const n of NODES.values()) for (const p of n.parents) { EDGES.push([p, n.id]); ADJ.get(p).push(n.id); ADJ.get(n.id).push(p); }
export const ROOT_ID = Object.fromEntries(SECT.map((s) => [SKILL_OF[s.k], `${s.k}.root`]));
export const SECTOR_INDEX = Object.fromEntries(SECT.map((s, i) => [SKILL_OF[s.k], i]));

// ------------------------------------------------------------ rules
export const isBuilt = (n) => n.kind === 'H' || n.kind === 'R' || !!n.mods || BUILT.has(n.fx);

/** Can this node be part of a build whose starting skill sits in sector `si`? */
export const inReach = (n, si) => si >= 0 && (n.sector === si || n.border === si || n.border === (si + 5) % 6);

/**
 * Why a node can or can't be taken right now. `held` is the Set of node ids already taken
 * (with or without 'hub'); `skill` the run's starting skill or null; `points` unspent points.
 * Returns '' when it can be taken, otherwise a short reason a player can read.
 */
export function blockReason(held, skill, points, id) {
  const n = NODES.get(id);
  if (!n || n.kind === 'H') return 'Not a node';
  if (held.has(id)) return 'Already taken';
  if (points <= 0) return 'No points to spend';
  if (n.kind === 'R') return skill ? 'You already have a starting skill' : '';
  if (!skill) return 'Pick a starting skill first';
  if (!inReach(n, SECTOR_INDEX[skill])) return 'Outside your sector';
  if (n.group) for (const h of held) if (NODES.get(h)?.group === n.group) return 'You took ' + NODES.get(h).name;
  if (!ADJ.get(id).some((m) => m === 'hub' || held.has(m))) return 'Not connected yet';
  if (!isBuilt(n)) return 'Not built yet';
  return '';
}

/** Every node that could be taken right now (ignoring points). */
export function takeable(held, skill) {
  const out = [];
  for (const id of NODES.keys()) if (!blockReason(held, skill, 1, id)) out.push(id);
  return out;
}

/** Sum the stat mods of every held node. */
export function sumMods(held) {
  const m = {};
  for (const id of held) {
    const mods = NODES.get(id)?.mods;
    if (mods) for (const k in mods) m[k] = (m[k] || 0) + mods[k];
  }
  return m;
}

/** A run's full stat bonuses: every held node plus the starting skill's built-in passive. */
export function modsFor(skill, held) {
  const m = sumMods(held);
  if (skill) for (const [k, v] of Object.entries(SKILLS[skill].mods)) m[k] = (m[k] || 0) + v;
  return m;
}

/** Compact wire form: node ids <-> indices in NODES order (stable while the data is unchanged). */
export const NODE_IDS = [...NODES.keys()];
export const NODE_INDEX = new Map(NODE_IDS.map((id, i) => [id, i]));
/** The held set (hub included, oldest first) from a snapshot's index list. */
export const heldFromWire = (wb) => new Set(['hub', ...(wb || []).map((i) => NODE_IDS[i]).filter(Boolean)]);

export { WEDGE, BSPREAD, RAD, SZ, BIG, KIND, SLOTS, BSLOTS, SECT, BORD };
