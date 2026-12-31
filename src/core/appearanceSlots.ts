// ---- Canonical Appearance Slot Registry & Occlusion Rules (64 slots) ----

import type { AppearanceSlot, AppearanceSlotDef } from './types.ts';

export const APPEARANCE_SLOT_DEFS: readonly AppearanceSlotDef[] = [
  // Identity, Anatomy & Pose (order 10-160)
  { id: 'style', order: 10, exclusive: true, occlusionDepth: 0 },
  { id: 'subject', order: 20, exclusive: true, occlusionDepth: 0 },
  { id: 'age', order: 25, exclusive: true, occlusionDepth: 0 },
  { id: 'species', order: 30, exclusive: true, occlusionDepth: 0 },
  { id: 'size', order: 40, exclusive: true, occlusionDepth: 0 },
  { id: 'build', order: 50, exclusive: true, occlusionDepth: 0 },
  { id: 'skin', order: 60, exclusive: true, occlusionDepth: 0 },
  { id: 'hair_color', order: 70, exclusive: true, occlusionDepth: 0 },
  { id: 'hair_style', order: 80, exclusive: true, occlusionDepth: 0 },
  { id: 'eye_color', order: 90, exclusive: true, occlusionDepth: 0 },
  { id: 'eyes_state', order: 100, exclusive: true, occlusionDepth: 2, occludes: ['eye_color'] },
  { id: 'ears', order: 110, exclusive: true, occlusionDepth: 0 },
  { id: 'horns', order: 120, exclusive: true, occlusionDepth: 0 },
  { id: 'wings', order: 130, exclusive: true, occlusionDepth: 0 },
  { id: 'tail', order: 140, exclusive: true, occlusionDepth: 0 },
  { id: 'expression', order: 150, exclusive: true, occlusionDepth: 0 },
  { id: 'pose', order: 160, exclusive: true, occlusionDepth: 0 },

  // Under-layers & Intimate (order 164-195)
  { id: 'anatomy_chest', order: 164, exclusive: true, occlusionDepth: 0 },
  { id: 'anatomy_front', order: 166, exclusive: true, occlusionDepth: 0 },
  { id: 'anatomy_rear', order: 168, exclusive: true, occlusionDepth: 0 },
  { id: 'chest_under', order: 170, exclusive: true, occlusionDepth: 0 },
  { id: 'intimate_front', order: 172, exclusive: true, occlusionDepth: 0 },
  { id: 'intimate_rear', order: 174, exclusive: true, occlusionDepth: 0 },
  { id: 'underwear_top', order: 180, exclusive: true, occlusionDepth: 1, occludes: ['chest_under', 'anatomy_chest'] },
  { id: 'underwear_bottom', order: 185, exclusive: true, occlusionDepth: 1, occludes: ['intimate_front', 'intimate_rear', 'anatomy_front', 'anatomy_rear'] },
  {
    id: 'pelvis_gear',
    order: 195,
    exclusive: true,
    occlusionDepth: 2,
    occludes: ['underwear_bottom', 'intimate_front', 'intimate_rear', 'anatomy_front', 'anatomy_rear'],
  },

  // Legs & Feet (order 210-235; clothing ordered top-to-bottom for natural prose)
  { id: 'top', order: 220, exclusive: true, occlusionDepth: 2, occludes: ['underwear_top'] },
  { id: 'bottom', order: 225, exclusive: true, occlusionDepth: 3, occludes: ['pelvis_gear', 'underwear_bottom'] },
  { id: 'legs_armor', order: 228, exclusive: true, occlusionDepth: 3, occludes: ['legwear'] },
  { id: 'legwear', order: 230, exclusive: true, occlusionDepth: 0 },
  { id: 'ankles', order: 232, exclusive: true, occlusionDepth: 0 },
  { id: 'footwear', order: 235, exclusive: true, occlusionDepth: 2, occludes: ['ankles'] },

  // Upper Body, Torso, Full Outfit, Outerwear, Full Enclosure & Colors (order 245-292)
  { id: 'shoulders', order: 248, exclusive: true, occlusionDepth: 0 },
  { id: 'arms', order: 250, exclusive: true, occlusionDepth: 0 },
  { id: 'forearms', order: 252, exclusive: true, occlusionDepth: 0 },
  { id: 'hands', order: 254, exclusive: true, occlusionDepth: 0 },
  { id: 'torso_armor', order: 258, exclusive: true, occlusionDepth: 3, occludes: ['top', 'underwear_top'] },
  { id: 'waist', order: 260, exclusive: true, occlusionDepth: 0 },
  {
    id: 'full_outfit',
    order: 265,
    exclusive: true,
    occlusionDepth: 4,
    occludes: ['torso_armor', 'top', 'bottom', 'waist', 'shoulders', 'arms'],
  },
  { id: 'apron', order: 270, exclusive: true, occlusionDepth: 0 },
  { id: 'back', order: 275, exclusive: true, occlusionDepth: 0 },
  {
    id: 'outerwear',
    order: 280,
    exclusive: true,
    occlusionDepth: 5,
    occludes: ['full_outfit', 'torso_armor', 'top', 'bottom', 'waist', 'apron', 'shoulders', 'arms', 'back'],
  },
  {
    id: 'full_enclosure',
    order: 285,
    exclusive: true,
    occlusionDepth: 7,
    occludes: [
      'hood', 'outerwear', 'full_outfit', 'restraints_legs', 'legs_armor', 'footwear', 'ankles',
      'forearms', 'hands', 'neck_restraint', 'outfit_color', 'outfit_color_2', 'clothing_state',
    ],
  },
  { id: 'outfit_color', order: 290, exclusive: true, occlusionDepth: 0 },
  { id: 'outfit_color_2', order: 292, exclusive: true, occlusionDepth: 0 },

  // Head, Face, Mouth & Neck (order 300-338)
  { id: 'ears_accessory', order: 300, exclusive: true, occlusionDepth: 0 },
  { id: 'nose', order: 302, exclusive: true, occlusionDepth: 0 },
  { id: 'mouth_inner', order: 305, exclusive: true, occlusionDepth: 2, occludes: ['expression'] },
  { id: 'mouth_outer', order: 308, exclusive: true, occlusionDepth: 3, occludes: ['mouth_inner', 'expression'] },
  { id: 'eyewear', order: 312, exclusive: true, occlusionDepth: 3, occludes: ['eyes_state', 'eye_color'] },
  { id: 'headwear', order: 316, exclusive: true, occlusionDepth: 3, occludes: ['hair_style'] },
  { id: 'face_cover', order: 320, exclusive: true, occlusionDepth: 5, occludes: ['mouth_outer', 'nose', 'expression'] },
  {
    id: 'hood',
    order: 324,
    exclusive: true,
    occlusionDepth: 6,
    occludes: [
      'headwear', 'face_cover', 'eyewear', 'mouth_outer', 'hair_color', 'hair_style',
      'ears', 'ears_accessory', 'nose', 'expression',
    ],
  },
  { id: 'neck', order: 330, exclusive: true, occlusionDepth: 0 },
  { id: 'neck_accessory', order: 334, exclusive: true, occlusionDepth: 0 },
  { id: 'neck_restraint', order: 338, exclusive: true, occlusionDepth: 3, occludes: ['neck', 'neck_accessory'] },

  // Held Items & Restraints (order 350-374)
  { id: 'held_main', order: 350, exclusive: true, occlusionDepth: 0 },
  { id: 'held_off', order: 354, exclusive: true, occlusionDepth: 0 },
  { id: 'restraints_arms', order: 370, exclusive: true, occlusionDepth: 5, occludes: ['held_main', 'held_off'] },
  { id: 'restraints_waist', order: 372, exclusive: true, occlusionDepth: 0 },
  { id: 'restraints_legs', order: 374, exclusive: true, occlusionDepth: 5, occludes: ['legs_armor', 'bottom', 'legwear'] },

  // State, Markings, Surface, Aura, Device & Visibility (order 390-450)
  { id: 'clothing_state', order: 390, exclusive: true, occlusionDepth: 0 },
  { id: 'markings', order: 400, exclusive: true, occlusionDepth: 0 },
  { id: 'surface', order: 410, exclusive: true, occlusionDepth: 0 },
  { id: 'aura', order: 420, exclusive: true, occlusionDepth: 0 },
  {
    id: 'device',
    order: 440,
    exclusive: true,
    occlusionDepth: 8,
    occludes: ['restraints_arms', 'restraints_waist', 'restraints_legs', 'held_main', 'held_off'],
  },
  {
    id: 'visibility',
    order: 450,
    exclusive: true,
    occlusionDepth: 9,
    occludes: [
      'device', 'full_enclosure', 'hood', 'outerwear', 'full_outfit',
      'restraints_arms', 'restraints_waist', 'restraints_legs',
      'anatomy_chest', 'anatomy_front', 'anatomy_rear',
      'skin', 'markings', 'surface', 'ears', 'horns', 'wings', 'tail', 'held_main', 'held_off',
    ],
  },

  // Non-colliding catch-all (order 900)
  { id: 'other', order: 900, exclusive: false, occlusionDepth: 0 },
];

export const APPEARANCE_SLOT_MAP: Record<AppearanceSlot, AppearanceSlotDef> = APPEARANCE_SLOT_DEFS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<AppearanceSlot, AppearanceSlotDef>
);

export const APPEARANCE_SLOT_IDS: ReadonlySet<string> = new Set(APPEARANCE_SLOT_DEFS.map((d) => d.id));

export function isValidAppearanceSlot(slot: unknown): slot is AppearanceSlot {
  return typeof slot === 'string' && APPEARANCE_SLOT_IDS.has(slot);
}
