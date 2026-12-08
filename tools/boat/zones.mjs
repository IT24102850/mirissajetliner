/**
 * Zone map for the 59 ft Jetliner (public/models/source/Mirissa_Jetliner_59ft.glb).
 * Shared by tools/boat/build.mjs (asset pipeline) and the tour runtime docs.
 *
 * Model axes: +X stern → bow (stern x≈0, bow x≈18.7), +Y up (waterline y=0),
 * Z across the beam (port −Z, suffix _P; starboard +Z, suffix _S).
 */

// First match wins, so specific prefixes come before general ones.
export const ZONES = [
  ['Z_Bow', ['Anchor_', 'Windlass_', 'BowRoller_', 'Stem_']],
  ['Z_Stairs', ['Foredeck_To_Flybridge_Stairs']],
  ['Z_Foredeck', ['Foredeck_']],
  ['Z_FBSeats', ['FB_Seat_']],
  ['Z_FBHelm', ['FB_Helm', 'FB_CaptainChair']],
  ['Z_Canopy', ['Canopy_']],
  ['Z_Mast', ['Mast_', 'Radar_', 'Searchlight_', 'GPS_', 'VHF_Antenna', 'Horn_', 'NavLight_', 'Stern_Light']],
  // the salon's outer shell is part of the boat's silhouette: it stays in the exterior
  // build (Z_Structure); Z_Salon is the furniture and fittings inside
  ['Z_Structure', ['Salon_SideWall', 'Salon_AftBulkhead', 'Salon_AftWindow', 'Salon_NavyStripe', 'Salon_Headliner', 'Salon_SlidingDoor', 'Salon_Door_Handle', 'Windshield_']],
  ['Z_Salon', ['Salon_']],
  ['Z_Galley', ['Galley_']],
  ['Z_LowerHelm', ['LowerHelm_']],
  ['Z_HeadP', ['Head_P_']],
  ['Z_HeadS', ['Head_S_']],
  ['Z_Cabin', ['FwdCabin_', 'Companionway_']],
  ['Z_Boarding', ['TransomLadder_', 'JetlinerSign_Frame', 'JetlinerSign_Header', 'JetlinerSign_Panel', 'JetlinerSign_Sub', 'JetlinerSign_Title', 'Banner_Stern']],
  ['Z_AftDeck', ['AftDeck_', 'AftLadder_', 'LifeJacket_', 'FireExtinguisher_', 'LifeRing_Stern']],
  ['Z_Props', ['Loose_']],
  ['Z_EngP', ['Engine_Port']],
  ['Z_EngS', ['Engine_Stbd']],
  ['Z_EngineRoom', ['Generator_', 'Battery_', 'FuelTank_', 'FuelLine_', 'Fuel_', 'FreshWater_', 'FireSuppression_', 'EngineRoom_', 'EngineHatch_', 'EngineBed_', 'BilgePump_', 'Seacock_', 'SeaStrainer_', 'Exhaust_', 'Bulkhead_EngineRoom', 'Drivetrain_', 'ShaftCoupling_', 'StuffingBox_']],
  ['Z_RunningGear', ['Propeller_', 'Prop_', 'Shaft_', 'ShaftLog_', 'Strut_', 'Rudder', 'TrimTab_', 'Steering_', 'Keel_', 'Spray_Strake', 'Anode_']],
  ['Z_Hull', ['Hull', 'JetlinerSign_WhaleTail', 'Banner_', 'RubRail', 'Fascia_']],
  ['Z_Rails', ['Flybridge_Rail', 'Flybridge_Stanchion', 'DeckRail', 'SternRail', 'LadderWell_', 'Cleat_', 'LifeRing_']],
];
export const zoneOf = (name) => {
  for (const [z, ps] of ZONES) if (ps.some((p) => name.startsWith(p))) return z;
  return 'Z_Structure';
};

/** Dropped from the exterior build (nothing of them shows from outside). */
export const INTERIOR = new Set(['Z_Salon', 'Z_Galley', 'Z_LowerHelm', 'Z_HeadP', 'Z_HeadS', 'Z_Cabin', 'Z_EngineRoom', 'Z_EngP', 'Z_EngS']);

/**
 * Source pivot nodes: kept with their transform (the hinge / axle is the node origin),
 * their meshes merged by material underneath them.
 */
export const PIVOTS = [
  /^EngineHatch_Hinge_\d+$/, /^Head_[PS]_Door_Hinge$/, /^Head_[PS]_Toilet_Lid_Hinge$/,
  /^(FB_Helm|LowerHelm)_Wheel_Pivot$/, /^(FB_Helm|LowerHelm)_ThrottleLever_Pivot_\d$/,
  /^Rudder_(Port|Stbd)_Pivot$/, /^Propeller_(Port|Stbd)_Blades$/,
];

/** Moving leaves with no source pivot: kept as their own named nodes. */
export const KEEP = [
  /^Radar_Dome$/, /^Engine_(Port|Stbd)_Pulley_\d$/, /^Engine_(Port|Stbd)_DriveBelt$/,
  /^Windshield_Wiper_\d$/, /^Canopy_Canvas_Cloth$/, /^Hull_Shell$/, /_Chartplotter$/, /^Salon_TV$/,
  /^LifeJacket_Locker_Lid$/, /^FwdCabin_HangingLocker_Door$/,
];

/** Moving parts made of several source leaves: gathered under one named group node. */
export const GROUPS = [
  ['Salon_SlidingDoor', /^Salon_SlidingDoor_(Glass|Frame\d)$/],
  ['Foredeck_HatchLid', /^Foredeck_Hatch_(Lid|Pull)$/],
  ['Galley_Fridge', /^Galley_Fridge(_Handle)?$/],
];

/** Glass with KHR_materials_transmission → plain alpha blend (opacity). */
export const GLASS = { Glass_Clear: 0.22, Glass_Tinted: 0.35, PET_Bottle: 0.45 };

/**
 * Hotspot features: id, title, node prefixes. Centre/size/anchor are measured from
 * the source by build.mjs; `anchor` is the centre of the top face (leader-line end).
 */
export const FEATURES = [
  ['bow', 'Bow: anchor, windlass, bow roller', ['Anchor_', 'Windlass_', 'BowRoller_', 'Stem_']],
  ['windlass', 'Anchor windlass', ['Windlass_']],
  ['foredeck', 'Foredeck lounge', ['Foredeck_Cushion', 'Foredeck_BackCushion', 'Foredeck_Teak']],
  ['foredeck_hatch', 'Foredeck hatch', ['Foredeck_Hatch']],
  ['stairs', 'Stairs to the upper deck', ['Foredeck_To_Flybridge_Stairs']],
  ['fb_seats', 'Upper-deck seating', ['FB_Seat_']],
  ['fb_helm', 'Upper helm', ['FB_Helm']],
  ['captain_chair', "Captain's chair", ['FB_CaptainChair']],
  ['fb_chartplotter', 'Chartplotter (upper helm)', ['FB_Helm_Chartplotter']],
  ['canopy', 'Shade canopy', ['Canopy_']],
  ['mast', 'Mast, radar & lights', ['Mast_', 'Radar_', 'GPS_', 'VHF_Antenna', 'Horn_']],
  ['radar', 'Radar', ['Radar_']],
  ['searchlight', 'Searchlight', ['Searchlight_']],
  ['gps', 'GPS antenna', ['GPS_']],
  ['vhf', 'VHF antennas', ['VHF_Antenna']],
  ['horn', 'Horn', ['Horn_']],
  ['nav_port', 'Port navigation light', ['NavLight_Port']],
  ['nav_stbd', 'Starboard navigation light', ['NavLight_Stbd']],
  ['life_ring_fb_0', 'Life ring', ['LifeRing_FB_2.6']],
  ['life_ring_fb_1', 'Life ring', ['LifeRing_FB_3.2']],
  ['life_ring_fb_2', 'Life ring', ['LifeRing_FB_7.0']],
  ['life_ring_fb_3', 'Life ring', ['LifeRing_FB_7.6']],
  ['life_ring_stern', 'Life ring (stern)', ['LifeRing_Stern']],
  ['salon', 'Salon', ['Salon_Settee', 'Salon_Dinette', 'Salon_CoffeeTable', 'Salon_TV', 'Salon_Cabinet']],
  ['salon_door', 'Salon sliding door', ['Salon_SlidingDoor']],
  ['salon_tv', 'TV', ['Salon_TV']],
  ['galley', 'Galley', ['Galley_']],
  ['galley_fridge', 'Fridge', ['Galley_Fridge']],
  ['lower_helm', 'Lower helm', ['LowerHelm_']],
  ['electrical_panel', 'Electrical panel', ['LowerHelm_ElectricalPanel', 'LowerHelm_SwitchPanel', 'LowerHelm_Breaker']],
  ['windshield', 'Windshield & wipers', ['Windshield_']],
  ['head_p', 'Washroom (port)', ['Head_P_']],
  ['head_s', 'Washroom (starboard)', ['Head_S_']],
  ['cabin', 'Forward cabin', ['FwdCabin_']],
  ['companionway', 'Companionway', ['Companionway_']],
  ['aft_deck', 'Aft deck', ['AftDeck_']],
  ['aft_ladder', 'Ladder to the upper deck', ['AftLadder_']],
  ['life_jacket_locker', 'Life-jacket locker', ['LifeJacket_']],
  ['fire_extinguishers', 'Fire extinguishers', ['FireExtinguisher_']],
  ['coolers', 'Coolers & water', ['Loose_Cooler', 'Loose_WaterBottle']],
  ['cooler', 'Cooler', ['Loose_Cooler']],
  ['transom_ladder', 'Transom boarding ladder', ['TransomLadder_']],
  ['stern_sign', 'Stern sign', ['JetlinerSign_', 'Banner_Stern']],
  ['engine_port', 'Port engine', ['Engine_Port']],
  ['engine_stbd', 'Starboard engine', ['Engine_Stbd']],
  ['engine_room', 'Engine room', ['Engine_Port', 'Engine_Stbd', 'Generator_', 'Battery_', 'FuelTank_', 'FreshWater_', 'FireSuppression_', 'EngineRoom_', 'BilgePump_', 'Seacock_', 'SeaStrainer_']],
  ['engine_hatches', 'Engine-room hatches', ['EngineHatch_']],
  ['generator', 'Generator', ['Generator_']],
  ['batteries', 'Batteries', ['Battery_']],
  ['fuel_tanks', 'Fuel tanks', ['FuelTank_']],
  ['fresh_water', 'Fresh-water tank', ['FreshWater_']],
  ['fire_suppression', 'Fire suppression', ['FireSuppression_']],
  ['bilge_pumps', 'Bilge pumps & sea strainers', ['BilgePump_', 'SeaStrainer_', 'Seacock_']],
  ['propellers', 'Twin propellers', ['Propeller_']],
  ['rudders', 'Twin rudders', ['Rudder_']],
  ['trim_tabs', 'Trim tabs', ['TrimTab_']],
  ['running_gear', 'Running gear', ['Propeller_', 'Shaft_', 'Strut_', 'Rudder_', 'TrimTab_', 'Steering_', 'Keel_', 'Spray_Strake']],
  ['hull_name', 'Hull name', ['HullName_']],
  ['hull_59', '59 ft length mark', ['HullLength59_']],
  ['whale_tail', 'Whale-tail sign', ['JetlinerSign_WhaleTail']],
  ['hull', 'Hull', ['Hull_Shell']],
];

/** Upper-deck seat leaves: FB_Seat_<row>_<nn> (legs, feet and beams excluded). */
export const SEAT = /^FB_Seat_(CentreP|CentreS|PortRail|StbdRail)_(\d+)$/;
