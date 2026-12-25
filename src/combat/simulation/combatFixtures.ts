/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3 Isolated Temporary Basic Attack Fixtures
 *
 * Explicitly separated from production RIDER_DATABASE and SKILL_DATABASE.
 * Used ONLY by temporary development enemy Villain Rider fixtures whose
 * production Basic Attack skill definitions have not yet been authored.
 */

import type { SkillDefinition } from '../../skillDatabase';

export const DEV_ENEMY_BASIC_ATTACK_FIXTURE_ID = 'dev_fixture_enemy_basic_attack';

export function createDevEnemyBasicAttackFixture(
  enemyId: string,
  displayName: string
): SkillDefinition {
  return {
    skillId: DEV_ENEMY_BASIC_ATTACK_FIXTURE_ID,
    riderId: enemyId,
    formId: 'dev_fixture_base',
    skillName: `${displayName} Strike`,
    skillType: 'BASIC_ATTACK',
    description:
      'Temporary development fixture Basic Attack (100% ATK). Isolated from production Skill Database.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  };
}
