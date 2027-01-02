/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Card Asset Import Manifest (Master Batch 04-R2 Rev.)
 *
 * Explicit mapping per user directive: ALL 6 supplied user-authorized Card artworks
 * are assigned to the 6 General R Cards (`R-ATK-001` through `R-SUP-002`).
 * Signature Rider Cards retain `PROCEDURAL_PIXEL_TEMP` minimal pixel emblems until
 * dedicated Signature Card artwork is supplied.
 */

export interface MappedCardAssetEntry {
  readonly cardId: string;
  readonly referenceCode: string;
  readonly assetPath: string;
  readonly sourceFilename: string;
  readonly verifiedSubject: string;
  readonly artStatus: 'FINAL';
  readonly notes: string;
}

export interface UnassignedSuppliedCardAssetEntry {
  readonly assetPath: string;
  readonly sourceFilename: string;
  readonly identifiedSubject: string;
  readonly status: 'PENDING_ASSIGNMENT';
  readonly reason: string;
}

/** All 6 supplied artworks mapped directly to the 6 General R Cards. */
export const MAPPED_CARD_ASSET_MANIFEST: readonly MappedCardAssetEntry[] = Object.freeze([
  Object.freeze({
    cardId: 'card_r_atk_001',
    referenceCode: 'R-ATK-001',
    assetPath: '/assets/aistudio/71340DD7-B32A-40BF-916A-0F548F568943_6cf41b2e.jpeg',
    sourceFilename: '71340DD7-B32A-40BF-916A-0F548F568943_6cf41b2e.jpeg',
    verifiedSubject: 'Kamen Rider Kuuga (Mighty Form) — Thumbs-Up Pose',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Attacker Card R-ATK-001 (Fighting Spirit) per user instruction.',
  }),
  Object.freeze({
    cardId: 'card_r_atk_002',
    referenceCode: 'R-ATK-002',
    assetPath: '/assets/aistudio/0AAB3FB9-E3AA-44F8-AFB4-EDC362EE1764_a4a190e8.jpeg',
    sourceFilename: '0AAB3FB9-E3AA-44F8-AFB4-EDC362EE1764_a4a190e8.jpeg',
    verifiedSubject: 'Kamen Rider OOO (TaToBa) — Ride Vendor Rush',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Attacker Card R-ATK-002 (Power Strike) per user instruction.',
  }),
  Object.freeze({
    cardId: 'card_r_def_001',
    referenceCode: 'R-DEF-001',
    assetPath: '/assets/aistudio/A7BE3BF6-CFEF-472E-B332-55EB0A4322B0_75ed442f.jpeg',
    sourceFilename: 'A7BE3BF6-CFEF-472E-B332-55EB0A4322B0_75ed442f.jpeg',
    verifiedSubject: 'Kamen Rider Garren — Wall Cover Scene',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Defender Card R-DEF-001 (Iron Guard) per user instruction.',
  }),
  Object.freeze({
    cardId: 'card_r_def_002',
    referenceCode: 'R-DEF-002',
    assetPath: '/assets/aistudio/0D550207-674A-442F-BB0C-005A640DFBFB_f9201bff.jpeg',
    sourceFilename: '0D550207-674A-442F-BB0C-005A640DFBFB_f9201bff.jpeg',
    verifiedSubject: 'Kamen Rider Build (RabbitTank) — Corner Fullbottle Check',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Defender Card R-DEF-002 (Last Stand) per user instruction.',
  }),
  Object.freeze({
    cardId: 'card_r_sup_001',
    referenceCode: 'R-SUP-001',
    assetPath: '/assets/aistudio/4BC542F3-78B3-464C-9A62-D5A92607DE60_31e5b789.jpeg',
    sourceFilename: '4BC542F3-78B3-464C-9A62-D5A92607DE60_31e5b789.jpeg',
    verifiedSubject: 'Kamen Rider W (CycloneJoker) — Grass Reclining Scene',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Supporter Card R-SUP-001 (Healing Light) per user instruction.',
  }),
  Object.freeze({
    cardId: 'card_r_sup_002',
    referenceCode: 'R-SUP-002',
    assetPath: '/assets/aistudio/C9A0CC1E-F564-4569-8DAC-D212BE27CE96_1dac832a.jpeg',
    sourceFilename: 'C9A0CC1E-F564-4569-8DAC-D212BE27CE96_1dac832a.jpeg',
    verifiedSubject: 'Momotaros (Kamen Rider Den-O) — Office Chair Break',
    artStatus: 'FINAL',
    notes: 'Assigned to General R Supporter Card R-SUP-002 (Swift Aid) per user instruction.',
  }),
  // Phase 04-R2-B: 6 Verified General SR Card Artworks (UUID .jpeg uploads mapped 1:1 to spec IDs)
  Object.freeze({
    cardId: 'card_sr_gen_atk_001',
    referenceCode: 'SR-ATK-001',
    assetPath: '/assets/aistudio/D25DF4B1-EE6D-4400-942D-6131A4E4E806_5014ec1b.jpeg',
    sourceFilename: 'D25DF4B1-EE6D-4400-942D-6131A4E4E806_5014ec1b.jpeg',
    verifiedSubject: 'Kamen Rider Gatack — ZECT Calibur Slash',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Attacker Card sr_atk_001 / SR-ATK-001 (Opening Edge). Spec filename: sr_atk_001.png.',
  }),
  Object.freeze({
    cardId: 'card_sr_gen_atk_002',
    referenceCode: 'SR-ATK-002',
    assetPath: '/assets/aistudio/C4711D39-439A-4D91-8A8D-2561DDA426FA_93e4a77f.jpeg',
    sourceFilename: 'C4711D39-439A-4D91-8A8D-2561DDA426FA_93e4a77f.jpeg',
    verifiedSubject: 'Kamen Rider Skull — Fedora Tip Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Attacker Card sr_atk_002 / SR-ATK-002 (Crimson Momentum). Spec filename: sr_atk_002.png.',
  }),
  Object.freeze({
    cardId: 'card_sr_gen_def_001',
    referenceCode: 'SR-DEF-001',
    assetPath: '/assets/aistudio/9F647F2D-124B-4BF9-9CC3-18FABABA6DCA_5b771fa7.jpeg',
    sourceFilename: '9F647F2D-124B-4BF9-9CC3-18FABABA6DCA_5b771fa7.jpeg',
    verifiedSubject: 'Kamen Rider Ryuga — Crimson Visor Silhouette',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Defender Card sr_def_001 / SR-DEF-001 (Unbroken Fortress). Spec filename: sr_def_001.png.',
  }),
  Object.freeze({
    cardId: 'card_sr_gen_def_002',
    referenceCode: 'SR-DEF-002',
    assetPath: '/assets/aistudio/00CE0934-4FC0-47CA-89F0-5CEDBA24D315_2831b9f8.jpeg',
    sourceFilename: '00CE0934-4FC0-47CA-89F0-5CEDBA24D315_2831b9f8.jpeg',
    verifiedSubject: 'Kamen Rider G3-X — Tactical Armor Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Defender Card sr_def_002 / SR-DEF-002 (Guardian’s Resolve). Spec filename: sr_def_002.png.',
  }),
  Object.freeze({
    cardId: 'card_sr_gen_sup_001',
    referenceCode: 'SR-SUP-001',
    assetPath: '/assets/aistudio/C3A48CA6-DA2B-49A3-A227-9937E2CB738B_ecb6ebfe.jpeg',
    sourceFilename: 'C3A48CA6-DA2B-49A3-A227-9937E2CB738B_ecb6ebfe.jpeg',
    verifiedSubject: 'Kamen Rider Meteor — Cosmic Star Suit Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Supporter Card sr_sup_001 / SR-SUP-001 (Merciful Light). Spec filename: sr_sup_001.png.',
  }),
  Object.freeze({
    cardId: 'card_sr_gen_sup_002',
    referenceCode: 'SR-SUP-002',
    assetPath: '/assets/aistudio/688A4C30-48F0-4F78-A40D-D09CCA1B54AD_e238ac1b.jpeg',
    sourceFilename: '688A4C30-48F0-4F78-A40D-D09CCA1B54AD_e238ac1b.jpeg',
    verifiedSubject: 'Kamen Rider Ex-Aid (Level 1) — Chibi Support Scene',
    artStatus: 'FINAL',
    notes: 'Mapped to General SR Supporter Card sr_sup_002 / SR-SUP-002 (Tactical Link). Spec filename: sr_sup_002.png.',
  }),
  // Phase 04-R2-C: 6 Verified General SSR Card Artworks (UUID .jpeg uploads mapped 1:1 to spec IDs)
  Object.freeze({
    cardId: 'card_ssr_gen_atk_001',
    referenceCode: 'SSR-ATK-001',
    assetPath: '/assets/aistudio/857CBB9E-E83B-4249-BB54-5389525A4344_153dec0e.jpeg',
    sourceFilename: '857CBB9E-E83B-4249-BB54-5389525A4344_153dec0e.jpeg',
    verifiedSubject: 'Kamen Rider Cronus — Pause Judgment Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Attacker Card ssr_atk_001 / SSR-ATK-001 (Final Verdict). Spec filename: ssr_atk_001.png.',
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_atk_002',
    referenceCode: 'SSR-ATK-002',
    assetPath: '/assets/aistudio/F1808E79-66EB-472F-A952-88A16C11E30A_ca69b9df.jpeg',
    sourceFilename: 'F1808E79-66EB-472F-A952-88A16C11E30A_ca69b9df.jpeg',
    verifiedSubject: 'Night Rogue — Tactical Focus Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Attacker Card ssr_atk_002 / SSR-ATK-002 (Absolute Precision). Spec filename: ssr_atk_002.png.',
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_def_001',
    referenceCode: 'SSR-DEF-001',
    assetPath: '/assets/aistudio/8F137490-D75D-4214-B72D-7DFC3CC23CE3_68c2a9f7.jpeg',
    sourceFilename: '8F137490-D75D-4214-B72D-7DFC3CC23CE3_68c2a9f7.jpeg',
    verifiedSubject: 'Kamen Rider Genm (Dangerous Zombie) — Gashat Guard Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Defender Card ssr_def_001 / SSR-DEF-001 (Eternal Aegis). Spec filename: ssr_def_001.png.',
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_def_002',
    referenceCode: 'SSR-DEF-002',
    assetPath: '/assets/aistudio/ECC414CE-3156-407D-A338-8188C8E7D032_8a576dcd.jpeg',
    sourceFilename: 'ECC414CE-3156-407D-A338-8188C8E7D032_8a576dcd.jpeg',
    verifiedSubject: 'Kamen Rider Rogue — Cracked Armor Resolve Portrait',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Defender Card ssr_def_002 / SSR-DEF-002 (Titan’s Will). Spec filename: ssr_def_002.png.',
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_sup_001',
    referenceCode: 'SSR-SUP-001',
    assetPath: '/assets/aistudio/257862A2-50EB-46A1-ACBE-4523568D1997_7cd99c1b.jpeg',
    sourceFilename: '257862A2-50EB-46A1-ACBE-4523568D1997_7cd99c1b.jpeg',
    verifiedSubject: 'Kamen Rider Zangetsu Shin — Sonic Arrow Draw',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Supporter Card ssr_sup_001 / SSR-SUP-001 (Radiant Covenant). Spec filename: ssr_sup_001.png.',
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_sup_002',
    referenceCode: 'SSR-SUP-002',
    assetPath: '/assets/aistudio/9E619495-A62D-4269-A5C2-EEF4E422E2C8_c3df474b.jpeg',
    sourceFilename: '9E619495-A62D-4269-A5C2-EEF4E422E2C8_c3df474b.jpeg',
    verifiedSubject: 'Kamen Rider Zolda — Tactical Visor Aim',
    artStatus: 'FINAL',
    notes: 'Mapped to General SSR Supporter Card ssr_sup_002 / SSR-SUP-002 (Battle Symphony). Spec filename: ssr_sup_002.png.',
  }),
]);

export const MAPPED_CARD_ASSET_BY_CARD_ID: Readonly<Record<string, MappedCardAssetEntry>> =
  Object.freeze(Object.fromEntries(MAPPED_CARD_ASSET_MANIFEST.map((e) => [e.cardId, e])));

/** All 18 supplied images (6 General R + 6 General SR + 6 General SSR) are mapped — zero pending unassigned assets. */
export const UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST: readonly UnassignedSuppliedCardAssetEntry[] =
  Object.freeze([]);

export function getMappedCardAssetPath(cardId: string): string | null {
  return MAPPED_CARD_ASSET_BY_CARD_ID[cardId]?.assetPath ?? null;
}

export const CARD_ASSET_MANIFEST_STATS = Object.freeze({
  totalSuppliedInBatch04R2: 6,
  totalSuppliedInBatch04R2B: 6,
  totalSuppliedInBatch04R2C: 6,
  totalSuppliedAllBatches:
    MAPPED_CARD_ASSET_MANIFEST.length + UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST.length,
  successfullyImportedCount: MAPPED_CARD_ASSET_MANIFEST.length,
  unassignedPendingCount: UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST.length,
});
