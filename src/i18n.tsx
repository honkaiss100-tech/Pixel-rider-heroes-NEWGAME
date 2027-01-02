/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { RiderAttribute, RiderClassId } from './riderDatabase';
import type {
  PassiveTriggerType,
  SkillEffectType,
  SkillSlotKey,
  SkillTargetType,
  StatusId,
} from './skillDatabase';

export type Language = 'en' | 'th';

export const LANGUAGE_STORAGE_KEY = 'prh_language_v1';

export function loadLanguage(): Language {
  if (typeof window === 'undefined') {
    return 'en';
  }
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'th' ? 'th' : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(lang: Language): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors safely.
  }
}

interface LanguageContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(loadLanguage);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    saveLanguage(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Language = prev === 'en' ? 'th' : 'en';
      saveLanguage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

/** Compact static TH | EN switcher styled in Dark Premium Pixel RPG tokens. */
export function LanguageToggle({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLanguage();
  return (
    <div
      className={`inline-flex shrink-0 items-center border border-[#303642] bg-[#0C0E12] ${className}`}
      role="group"
      aria-label="Language"
    >
      <button
        type="button"
        onClick={() => setLang('th')}
        aria-pressed={lang === 'th'}
        className={`h-[30px] px-2 text-[10px] font-bold tracking-[0.04em] cursor-pointer ${
          lang === 'th'
            ? 'bg-[#D4B477] text-[#0C0E12]'
            : 'bg-transparent text-[#9299A6] hover:text-[#E8E9ED]'
        }`}
      >
        TH
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`h-[30px] px-2 text-[10px] font-bold tracking-[0.04em] cursor-pointer ${
          lang === 'en'
            ? 'bg-[#D4B477] text-[#0C0E12]'
            : 'bg-transparent text-[#9299A6] hover:text-[#E8E9ED]'
        }`}
      >
        EN
      </button>
    </div>
  );
}

// =============================================================================
// EXACT THAI SKILL DESCRIPTIONS (HEISEI RIDER BATCH 01)
// =============================================================================

export const SKILL_DESCRIPTION_TH: Readonly<Record<string, string>> = {
  // 01. Kuuga — Mighty Form
  skill_heisei_01_kuuga_mighty_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK',
  skill_heisei_01_kuuga_mighty_active:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 250% ATK และมีโอกาส 60% ทำให้เป้าหมายติดสถานะ Burn เป็นเวลา 6 วินาที',
  skill_heisei_01_kuuga_mighty_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 500% ATK หากเป้าหมายติดสถานะ Burn จะสร้างความเสียหายเพิ่มขึ้น 20%',
  skill_heisei_01_kuuga_mighty_passive:
    'ทุกครั้งที่ใช้ความสามารถโจมตีสำเร็จ จะเพิ่ม ATK ของตนเอง 5% สะสมได้สูงสุด 5 Stack รวมเป็น 25% โดยผลจะคงอยู่จนจบการต่อสู้ การโจมตีหลาย Hit นับเป็นการสะสมเพียง 1 Stack ต่อการใช้ความสามารถ และความเสียหายต่อเนื่องไม่นับรวม',

  // 02. Agito — Ground Form
  skill_heisei_02_agito_ground_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK',
  skill_heisei_02_agito_ground_active:
    'สร้างโล่ป้องกันให้ตนเองเท่ากับ 20% ของ Max HP เป็นเวลา 8 วินาที พร้อมทำให้ศัตรูทั้งหมดติดสถานะ Taunt เป็นเวลา 5 วินาที โดยมีโอกาสพื้นฐาน 100% ก่อนคำนวณการต้านทานสถานะ',
  skill_heisei_02_agito_ground_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 300% DEF พร้อมลดความเสียหายที่สมาชิกทีมทุกคนได้รับลง 20% เป็นเวลา 8 วินาที',
  skill_heisei_02_agito_ground_passive:
    'เมื่อ HP ของตนเองต่ำกว่า 50% จะได้รับ DEF เพิ่มขึ้น 25% ตราบใดที่ HP ยังต่ำกว่าเกณฑ์ดังกล่าว และเมื่อ HP ต่ำกว่า 50% เป็นครั้งแรก จะฟื้นฟู HP ให้ตนเอง 15% ของ Max HP โดยสามารถฟื้นฟูด้วยความสามารถนี้ได้เพียง 1 ครั้งต่อการต่อสู้',

  // 03. Ryuki — Base Form
  skill_heisei_03_ryuki_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK',
  skill_heisei_03_ryuki_base_active:
    'เรียก Dragreder ออกมาโจมตีศัตรูทั้งหมด สร้างความเสียหาย 150% ATK ต่อเป้าหมาย และมีโอกาส 70% ทำให้ศัตรูแต่ละตัวติดสถานะ Burn เป็นเวลา 6 วินาที',
  skill_heisei_03_ryuki_base_ultimate:
    'โจมตีศัตรูเป้าหมายหลัก สร้างความเสียหาย 420% ATK พร้อมสร้างความเสียหาย 150% ATK แก่ศัตรูตัวอื่นทั้งหมด',
  skill_heisei_03_ryuki_base_passive:
    'เมื่อโจมตีศัตรูที่ติดสถานะ Burn จะสร้างความเสียหายโดยตรงเพิ่มขึ้น 15% โดยไม่เพิ่มความเสียหายต่อเนื่องจาก Burn',

  // 04. Faiz — Base Form
  skill_heisei_04_faiz_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK',
  skill_heisei_04_faiz_base_active:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 230% ATK โดยการโจมตีครั้งนี้จะได้รับ CRIT Rate เพิ่มขึ้น 25 จุดเปอร์เซ็นต์',
  skill_heisei_04_faiz_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 480% ATK โดยไม่สนใจค่า DEF ของเป้าหมาย 25%',
  skill_heisei_04_faiz_base_passive:
    'เมื่อโจมตีโดยตรงติดคริติคอล จะเพิ่ม SPD ของตนเอง 15% เป็นเวลา 5 วินาที ผลของความสามารถนี้ไม่สามารถสะสมได้ แต่สามารถรีเฟรชระยะเวลาเมื่อโจมตีติดคริติคอลอีกครั้ง',

  // 05. Blade — Base Form
  skill_heisei_05_blade_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK',
  skill_heisei_05_blade_base_active:
    'โจมตีศัตรู 1 ตัว จำนวน 2 Hit โดยแต่ละ Hit สร้างความเสียหาย 120% ATK รวมเป็น 240% ATK และมีโอกาส 50% ต่อการใช้สกิล ทำให้เป้าหมายติดสถานะ Shock เป็นเวลา 5 วินาที',
  skill_heisei_05_blade_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายพื้นฐาน 400% ATK และเพิ่มตัวคูณความเสียหายอีก 40% ATK ต่อ Rouse Stack ที่มีอยู่ สูงสุด 600% ATK เมื่อสะสมครบ 5 Stack หลังจากโจมตีสำเร็จจะใช้ Rouse Stack ทั้งหมด โดยสามารถใช้ท่าไม้ตายได้แม้ไม่มี Stack',
  skill_heisei_05_blade_base_passive:
    'ทุกครั้งที่ใช้ Basic Attack หรือ Active Skill โจมตีสำเร็จ จะได้รับ Rouse Stack จำนวน 1 หน่วย สะสมได้สูงสุด 5 หน่วย โดยการโจมตีหลาย Hit จะได้รับเพียง 1 Stack ต่อการใช้ความสามารถ และ Stack จะคงอยู่จนกว่าจะถูกใช้หรือจบการต่อสู้',

  // 06. Hibiki — Base Form
  skill_heisei_06_hibiki_base_basic:
    'โจมตีศัตรู 1 ตัวด้วยอาวุธ Ongekibou สร้างความเสียหาย 100% ATK',
  skill_heisei_06_hibiki_base_active:
    'ปล่อยคลื่นเสียงชำระล้าง ฟื้นฟู HP ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Hibiki) เท่ากับ 15% ของ Max HP ของ Hibiki ต่อเป้าหมาย ไม่เกิน Max HP และไม่ชุบชีวิตผู้ที่พ่ายแพ้',
  skill_heisei_06_hibiki_base_ultimate:
    'โจมตีศัตรูทั้งหมดด้วยคลื่นเสียงสร้างความเสียหาย 200% ATK ต่อเป้าหมาย และเพิ่ม DEF ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Hibiki) 25% เป็นเวลา 10 วินาที',
  skill_heisei_06_hibiki_base_passive:
    'เพิ่มโบนัสการฟื้นฟู (Healing Bonus) ของ Hibiki ขึ้น 20 จุดเปอร์เซ็นต์ตลอดการต่อสู้ขณะที่สกิลติดตัวทำงาน (ไม่ทับซ้อนซ้ำ)',

  // 07. Kabuto — Rider Form
  skill_heisei_07_kabuto_base_basic:
    'ต่อยศัตรู 1 ตัวอย่างรุนแรง สร้างความเสียหาย 100% ATK',
  skill_heisei_07_kabuto_base_active:
    'เคลื่อนที่ความเร็วสูงโจมตีศัตรู 1 ตัว สร้างความเสียหาย 220% ATK และเพิ่ม SPD ของ Kabuto ขึ้น 40% เป็นเวลา 8 วินาที',
  skill_heisei_07_kabuto_base_ultimate:
    'ใช้ท่า Rider Kick โจมตีศัตรู 1 ตัว สร้างความเสียหาย 480% ATK และเร่งความพร้อมการโจมตีปกติครั้งถัดไปของ Kabuto ขึ้น 30% ของรอบแอคชั่น',
  skill_heisei_07_kabuto_base_passive:
    'สร้างความเสียหายโดยตรงเพิ่มขึ้น 20% แก่ศัตรูที่มี Effective SPD ต่ำกว่า Kabuto (ไม่นับกรณี SPD เท่ากัน และไม่มีผลต่อ DoT)',

  // 08. Den-O — Sword Form
  skill_heisei_08_den_o_base_basic:
    'ฟันศัตรู 1 ตัวด้วย DenGasher โหมดดาบ สร้างความเสียหาย 100% ATK',
  skill_heisei_08_den_o_base_active:
    'ปลุกกำลังใจทีม เพิ่ม ATK ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Den-O) 25% เป็นเวลา 10 วินาที (ไม่สร้างความเสียหาย)',
  skill_heisei_08_den_o_base_ultimate:
    'ฟันศัตรู 1 ตัว สร้างความเสียหาย 400% ATK จากนั้นเพิ่ม CRIT Rate ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Den-O) 20 จุดเปอร์เซ็นต์ เป็นเวลา 10 วินาที',
  skill_heisei_08_den_o_base_passive:
    'ออร่าทีม: เพิ่มความเสียหายที่สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Den-O) สร้างได้ 10% ตราบใดที่ Den-O ยังมีชีวิต',

  // 09. Kiva — Kiva Form
  skill_heisei_09_kiva_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 100% ATK และอาจกระตุ้น Fangire Blood',
  skill_heisei_09_kiva_base_active:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหาย 230% ATK และพยายามทำให้เป้าหมายที่รอดชีวิตติด Bleeding 2 Stack เป็นเวลา 10 วินาที (โอกาสพื้นฐาน 100%)',
  skill_heisei_09_kiva_base_ultimate:
    'สร้างความเสียหาย 420% ATK แก่ศัตรู 1 ตัว และแรงขึ้น 8% ต่อ Bleeding Stack บนเป้าหมาย (สูงสุด +40% / 588% ATK ที่ 5 Stack) โดยไม่ใช้หรือล้าง Bleeding',
  skill_heisei_09_kiva_base_passive:
    'การโจมตีปกติที่สำเร็จต่อศัตรูที่รอดชีวิตมีโอกาสพื้นฐาน 50% ทำให้ติด Bleeding 1 Stack เป็นเวลา 10 วินาที (สูงสุด 1 ครั้งต่อการโจมตีปกติ)',

  // 10. Decade — Base Form
  skill_heisei_10_decade_base_basic:
    'ฟันศัตรู 1 ตัวด้วย Ride Booker โหมดดาบ สร้างความเสียหาย 100% ATK ตามธาตุที่กำหนดของ Decade (COSMIC) ไม่ได้รับ Rider Card',
  skill_heisei_10_decade_base_active:
    'ฟันข้ามมิติสร้างความเสียหาย 280% ATK โดยใช้ธาตุที่ได้เปรียบต่อเป้าหมายที่ล็อคไว้ (1.20×) และได้รับ Rider Card 1 ใบเมื่อโจมตีสำเร็จ (Decade ยังคงเป็น COSMIC)',
  skill_heisei_10_decade_base_ultimate:
    'สร้างความเสียหาย 550% ATK แก่ศัตรู 1 ตัว ไม่สนใจ DEF 30% โดยใช้ธาตุ COSMIC แต่ละ Rider Card เพิ่มความเสียหาย 10% (สูงสุด +30% / 715% ATK ที่ 3 ใบ) และใช้ Card ทั้งหมดเมื่อจบการโจมตี',
  skill_heisei_10_decade_base_passive:
    'สะสม Rider Card 1 ใบ (สูงสุด 3 ใบ) เมื่อใช้ Attack Ride: Dimension Slash สำเร็จ เพิ่มพลังให้ Final Attack Ride: Decade ใบละ 10% และใช้ทั้งหมดเมื่อท่าไม้ตายทำงาน',

  // 11. W — CycloneJoker
  skill_heisei_11_w_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_11_w_base_active:
    'เพิ่ม SPD ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม W) 25% เป็นเวลา 8 วินาที (ไม่สร้างความเสียหาย)',
  skill_heisei_11_w_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 420% ATK จากนั้นพยายามทำให้ติดสถานะ DEF Down (-30%) เป็นเวลา 10 วินาที (โอกาสพื้นฐาน 100%)',
  skill_heisei_11_w_base_passive:
    'ออร่าทีม: ตราบใดที่ W ยังมีชีวิต เพิ่ม Effect Hit Rate ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม W) 20 จุดเปอร์เซ็นต์',

  // 12. OOO — TaToBa Combo
  skill_heisei_12_ooo_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 100% ATK และได้รับ Core Medal 1 เหรียญ (สูงสุด 3) เมื่อโจมตีสำเร็จ',
  skill_heisei_12_ooo_base_active:
    'โจมตีศัตรู 1 ตัว จำนวน 3 Hit Hit ละ 90% ATK (รวม 270% ATK) แยกคำนวณคริติคอลและบล็อกแต่ละ Hit หยุดเมื่อเป้าหมายพ่ายแพ้ และได้รับ Core Medal สูงสุด 1 เหรียญต่อการใช้สกิล',
  skill_heisei_12_ooo_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 450% ATK แต่ละ Core Medal เพิ่ม CRIT DMG +15 จุดเปอร์เซ็นต์เฉพาะการโจมตีนี้ (สูงสุด +45 จุด / 160–205% เฉพาะคริติคอล) และใช้ Core Medal ทั้งหมดหลังโจมตีสำเร็จ',
  skill_heisei_12_ooo_base_passive:
    'ได้รับ Core Medal 1 เหรียญ (สูงสุด 3) จากการใช้โจมตีปกติหรือสกิลใช้งานสำเร็จ (ไม่รวมท่าไม้ตายและ DoT) เพื่อเสริม CRIT DMG ให้ท่าไม้ตาย (ทรัพยากรชั่วคราวเฉพาะในการต่อสู้)',

  // 13. Fourze — Base States
  skill_heisei_13_fourze_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_13_fourze_base_active:
    'สร้างโล่ป้องกันแยกให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Fourze) เท่ากับ 15% ของ Max HP ของ Fourze เป็นเวลา 8 วินาที',
  skill_heisei_13_fourze_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 350% DEF จากนั้นพยายามทำให้ศัตรูที่ยังมีชีวิตทั้งหมดติดสถานะ Taunt เป็นเวลา 5 วินาที (โอกาสพื้นฐาน 100%)',
  skill_heisei_13_fourze_base_passive:
    'ออร่าทีม: ตราบใดที่ Fourze ยังมีชีวิต เพิ่ม DEF ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Fourze) 15%',

  // 14. Wizard — Flame Style
  skill_heisei_14_wizard_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_14_wizard_base_active:
    'ฟื้นฟู HP ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Wizard) เท่ากับ 12% ของ Max HP ของ Wizard และล้างดีบัฟที่ลบได้ 1 สถานะแยกจากกัน (ไม่ชุบชีวิต; แม้ HP เต็มก็ยังล้างดีบัฟ)',
  skill_heisei_14_wizard_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 400% ATK จากนั้นเพิ่ม Effect Resistance ให้สมาชิกทีมที่ยังมีชีวิตทุกคน (รวม Wizard) 30 จุดเปอร์เซ็นต์ เป็นเวลา 10 วินาที',
  skill_heisei_14_wizard_base_passive:
    'ป้องกันความตาย (ใช้ร่วมกันทั้งทีม 1 ครั้งต่อการต่อสู้): ตราบใดที่ Wizard ยังมีชีวิต เมื่อพันธมิตรคนใด (รวม Wizard) กำลังจะพ่ายแพ้หลังดูดซับโล่ ให้ตั้ง HP เป็น 1 แล้วฟื้นฟู 15% ของ Max HP ผู้ได้รับผล',

  // 15. Gaim — Orange Arms
  skill_heisei_15_gaim_base_basic:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_15_gaim_base_active:
    'เพิ่ม DEF 35% และ Block Rate +25 จุดเปอร์เซ็นต์ให้ตนเองเป็นเวลา 10 วินาที (ไม่สร้างโล่หรือ Taunt)',
  skill_heisei_15_gaim_base_ultimate:
    'โจมตีศัตรูที่ยังมีชีวิตทั้งหมด สร้างความเสียหายโดยตรง 250% DEF บวกอีก 25% DEF ต่อ Armor Stack (สูงสุด 5 Stack = 375% DEF) จับภาพค่า Stack และ DEF ก่อนใช้แล้วใช้ Stack ทั้งหมดหลังโจมตีสำเร็จ',
  skill_heisei_15_gaim_base_passive:
    'ได้รับ Armor Stack 1 หน่วย (สูงสุด 5) ต่อการใช้ความสามารถโจมตีโดยตรงของศัตรูที่โดน Gaim สำเร็จ (หลาย Hit นับสูงสุด 1; ไม่รวม DoT) เพิ่ม DEF 5% ต่อ Stack สูงสุด 25% (ทรัพยากรชั่วคราว)',

  // 16. Drive — Type Speed
  skill_heisei_16_drive_base_basic:
    'ฟันศัตรู 1 ตัวด้วย Handle-Ken สร้างความเสียหายโดยตรง 100% ATK (ใช้ระบบเล็งเป้าแบบถ่วงน้ำหนักเดิม)',
  skill_heisei_16_drive_base_active:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 240% ATK หลังสร้างความเสียหายพยายามทำให้ติด SPD Down (-30% SPD) เป็นเวลา 8 วินาที (โอกาสพื้นฐาน 100% เฉพาะเป้าหมายที่รอดชีวิต)',
  skill_heisei_16_drive_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 480% ATK หากเป้าหมายติด SPD Down จะสร้างความเสียหายเพิ่มขึ้น 25% (ตรวจเงื่อนไขก่อนคำนวณและไม่คิดซ้ำ สูงสุด 480% × 1.25 = 600% ATK)',
  skill_heisei_16_drive_base_passive:
    'หลังใช้โจมตีปกติหรือสกิลใช้งานสำเร็จ ได้รับ Gear Stack 1 หน่วย (สูงสุด 5; หลาย Hit และ DoT ไม่เพิ่มซ้ำ) เพิ่ม SPD 5% ต่อ Stack สูงสุด 25% (เช่น 125 × 1.25 = 156.25 SPD) คงอยู่จนจบการต่อสู้เท่านั้น',

  // 17. Ghost — Ore Damashii
  skill_heisei_17_ghost_base_basic:
    'ฟันศัตรู 1 ตัวด้วย Gan Gun Saber สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_17_ghost_base_active:
    'ฟื้นฟู HP ให้พันธมิตรที่ยังมีชีวิตทุกคน (รวม Ghost) เท่ากับ 12% ของ Max HP ของ Ghost ต่อเป้าหมาย (ใช้ Healing Bonus; ไม่ชุบชีวิต) และเพิ่ม Effect Resistance +20 จุดเปอร์เซ็นต์ เป็นเวลา 8 วินาที',
  skill_heisei_17_ghost_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 400% ATK จากนั้นฟื้นฟู HP ให้พันธมิตรที่ยังมีชีวิตที่มีสัดส่วน HP ปัจจุบันต่ำสุด (รวม Ghost) เท่ากับ 20% ของ Max HP ของ Ghost',
  skill_heisei_17_ghost_base_passive:
    'ฟื้นคืนชีพตนเองเท่านั้น (Self-Revive — ห้ามชุบชีวิตพันธมิตรคนอื่น; 1 ครั้งต่อการต่อสู้): เมื่อ Ghost เข้าสู่สถานะพ่ายแพ้ครั้งแรก ให้ฟื้นคืนชีพที่ 30% ของ Max HP ของ Ghost (เช่น 1350 → 405 HP) ล้างบัฟ/ดีบัฟที่ลบได้และโล่ รีเซ็ต Action Timer เต็ม 1 รอบ คงคูลดาวน์สกิลเดิม ไม่มอบอมตะหรือแอคชั่นเสริม ตรวจหลัง The Last Hope ของ Wizard',

  // 18. Ex-Aid — Action Gamer Level 2
  skill_heisei_18_ex_aid_base_basic:
    'โจมตีศัตรู 1 ตัวด้วย Gashacon Breaker สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_18_ex_aid_base_active:
    'ฟื้นฟู HP ให้พันธมิตรที่ยังมีชีวิตทุกคน (รวม Ex-Aid) เท่ากับ 18% ของ Max HP ของ Ex-Aid ต่อเป้าหมาย (ไม่ฟื้นฟูผู้ที่พ่ายแพ้)',
  skill_heisei_18_ex_aid_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 420% ATK จากนั้นลดคูลดาวน์คงเหลือของ Active Skill ของพันธมิตรที่ยังมีชีวิตคนอื่นทั้งหมด (ยกเว้น Ex-Aid) ลง 5 วินาที (ต่ำสุด 0s ไม่ลดคูลดาวน์ไม้ตาย และไม่ใช้สกิลอัตโนมัติ)',
  skill_heisei_18_ex_aid_base_passive:
    'ออร่าทีม: ตราบใดที่ Ex-Aid ยังมีชีวิต พันธมิตรที่ยังมีชีวิตทุกคน (รวม Ex-Aid) ได้รับ Healing Bonus +15 จุดเปอร์เซ็นต์ (ไม่ทับซ้อนเมื่อรีเฟรช หายเมื่อพ่ายแพ้ และกลับมาเมื่อได้รับการชุบชีวิตในอนาคต)',

  // 19. Build — RabbitTank
  skill_heisei_19_build_base_basic:
    'ฟันศัตรู 1 ตัวด้วย Drill Crusher สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_19_build_base_active:
    'สร้างโล่ป้องกันให้ตนเองเท่ากับ 25% ของ Max HP ของ Build เป็นเวลา 10 วินาที และพยายามทำให้ศัตรูที่ยังมีชีวิตทั้งหมดติด Taunt เป็นเวลา 5 วินาที (โอกาสพื้นฐาน 100% ก่อนหักต้านทาน)',
  skill_heisei_19_build_base_ultimate:
    'โจมตีศัตรู 1 ตัว สร้างความเสียหายโดยตรง 400% DEF จากนั้นสร้างโล่ป้องกันให้พันธมิตรที่ยังมีชีวิตทุกคน (รวม Build) เท่ากับ 10% ของ Max HP ของ Build เป็นเวลา 8 วินาที',
  skill_heisei_19_build_base_passive:
    'หลังได้รับความเสียหายจากการโจมตีโดยตรงสำเร็จ ได้รับ Analysis Stack 1 หน่วย (สูงสุด 5; หลาย Hit นับสูงสุด 1; ไม่รวม DoT; ไม่มีผลย้อนหลังกับ Hit ที่กระตุ้น) ลดความเสียหายที่ได้รับ 4% ต่อ Stack สูงสุด 20% (เช่น 500 → 400 ก่อนโล่; ไม่ใช่ DEF)',

  // 20. Zi-O — Zi-O Base Form
  skill_heisei_20_zi_o_base_basic:
    'ฟันศัตรู 1 ตัวด้วย Zikan Girade สร้างความเสียหายโดยตรง 100% ATK',
  skill_heisei_20_zi_o_base_active:
    'หน่วงเวลาแอคชั่น (Action Delay) ศัตรูที่ยังมีชีวิตทั้งหมด 25% ของ Action Interval เต็มของเป้าหมาย (ไม่ใช่ลด SPD) และลดความเสียหายที่พันธมิตรที่ยังมีชีวิตทุกคน (รวม Zi-O) ได้รับ 15% เป็นเวลา 8 วินาที',
  skill_heisei_20_zi_o_base_ultimate:
    'โจมตีศัตรูที่ยังมีชีวิตทั้งหมด สร้างความเสียหายโดยตรง 320% DEF ต่อเป้าหมาย จากนั้นหน่วงเวลาแอคชั่นศัตรูที่รอดชีวิต 30% ของ Action Interval เต็มของเป้าหมาย',
  skill_heisei_20_zi_o_base_passive:
    'หลังใช้ Active Skill หรือ Ultimate Skill สำเร็จ ได้รับ Time Stack 1 หน่วย (สูงสุด 5; AoE นับสูงสุด 1; สกิลที่ถูกยกเลิกไม่ได้ Stack; มีผลหลังสกิลที่กระตุ้นจบ) เพิ่ม DEF 8% ต่อ Stack สูงสุด 40% (เช่น 235 × 1.40 = 329 DEF)',
};

export const STATUS_DESC_TH: Readonly<Partial<Record<StatusId, string>>> = {
  BURN: 'สร้างความเสียหายต่อเนื่อง 20% ของ ATK ผู้ใช้ทุก 2 วินาที เป็นเวลา 6 วินาที (ค่าชั่วคราว) การติดซ้ำจะรีเฟรชเวลาและแทนที่ผู้สร้างสถานะเดิม',
  BLEED: 'สร้างความเสียหายต่อเนื่อง 15% ของ ATK ผู้สร้างต่อ Stack ทุก 2 วินาที เป็นเวลา 10 วินาที (สูงสุด 5 Stack) ไม่ติดคริติคอล ไม่ถูกบล็อก คำนวณ DEF และไม่คิดธาตุแพ้ทาง การติดซ้ำจะรีเฟรชเวลาและคงค่า ATK ของแต่ละ Stack',
  SHOCK: 'ลด SPD ของเป้าหมายลง 15% เป็นเวลา 5 วินาที (ค่าชั่วคราว) การติดซ้ำจะรีเฟรชเวลา',
  SLOW: 'ลด SPD ของเป้าหมายตามเปอร์เซ็นต์ที่กำหนดตามระยะเวลาของดีบัฟ',
  TAUNT: 'บังคับให้การโจมตีเป้าหมายเดี่ยวของศัตรูหันมาที่ผู้ใช้ Taunt เป็นเวลา 5 วินาที (ไม่มีผลกับการโจมตีหมู่)',
  SHIELD: 'ดูดซับความเสียหายที่ได้รับตามค่าโล่คงเหลือ รองรับการตั้งระยะเวลาและผู้สร้างสถานะ',
  DAMAGE_REDUCTION: 'ลดความเสียหายที่ได้รับตามเปอร์เซ็นต์ที่กำหนดตามระยะเวลาของบัฟ',
  ATK_UP: 'เพิ่ม ATK ตามเปอร์เซ็นต์ที่กำหนด รองรับเงื่อนไขและการสะสม Stack สูงสุด 5 Stack',
  DEF_UP: 'เพิ่ม DEF ตามเปอร์เซ็นต์ที่กำหนด รองรับผลแบบมีเงื่อนไข',
  SPD_UP: 'เพิ่ม SPD ตามเปอร์เซ็นต์ที่กำหนด ไม่สะสมทับซ้อน การติดซ้ำจะรีเฟรชเวลา',
};

export const SKILL_SLOT_LABELS_TH: Readonly<Record<SkillSlotKey, { label: string; shortLabel: string }>> = {
  basicAttack: { label: 'โจมตีปกติ', shortLabel: 'ปกติ' },
  activeSkill: { label: 'สกิลใช้งาน', shortLabel: 'สกิล' },
  ultimateSkill: { label: 'ท่าไม้ตาย', shortLabel: 'ไม้ตาย' },
  passiveSkill: { label: 'สกิลติดตัว', shortLabel: 'ติดตัว' },
};

export const SKILL_TARGET_LABELS_TH: Readonly<Record<SkillTargetType, string>> = {
  SELF: 'ตนเอง',
  SINGLE_ENEMY: 'ศัตรู 1 ตัว',
  ALL_ENEMIES: 'ศัตรูทั้งหมด',
  ALL_OTHER_ENEMIES: 'ศัตรูตัวอื่นทั้งหมด',
  RANDOM_ENEMY: 'ศัตรูสุ่ม',
  MULTIPLE_ENEMIES: 'ศัตรูหลายตัว',
  LOWEST_HP_ENEMY: 'ศัตรู HP ต่ำสุด',
  SINGLE_ALLY: 'พันธมิตร 1 ตัว',
  ALL_ALLIES: 'สมาชิกทีมทุกคน',
  LOWEST_HP_ALLY: 'พันธมิตร HP ต่ำสุด',
  HIGHEST_ATK_ALLY: 'พันธมิตร ATK สูงสุด',
};

export const PASSIVE_TRIGGER_LABELS_TH: Readonly<Record<PassiveTriggerType, string>> = {
  BATTLE_START: 'เริ่มการต่อสู้',
  WHILE_SOURCE_ALIVE: 'ตราบใดที่ผู้ใช้ยังมีชีวิต',
  BEFORE_BASIC_ATTACK: 'ก่อนโจมตีปกติ',
  AFTER_BASIC_ATTACK: 'หลังโจมตีปกติ',
  BEFORE_SKILL_USE: 'ก่อนใช้สกิล',
  AFTER_SKILL_USE: 'หลังใช้สกิล',
  AFTER_ULTIMATE_USE: 'หลังใช้ท่าไม้ตาย',
  ON_CONDITIONAL_DAMAGE_EVAL: 'เมื่อคำนวณโบนัสตามเงื่อนไข',
  ON_DAMAGE_DEALT: 'เมื่อใช้ความสามารถโจมตีสำเร็จ',
  ON_DAMAGE_RECEIVED: 'เมื่อได้รับความเสียหาย',
  ON_CRITICAL_HIT: 'เมื่อโจมตีติดคริติคอล',
  ON_ALLY_DAMAGE_RECEIVED: 'เมื่อพันธมิตรได้รับความเสียหาย',
  ON_HP_THRESHOLD: 'เมื่อ HP ถึงเกณฑ์ที่กำหนด',
  ON_ENEMY_DEFEAT: 'เมื่อกำจัดศัตรูได้',
  ON_SOURCE_DEFEAT: 'เมื่อผู้ใช้พ่ายแพ้',
  ON_BATTLE_END: 'เมื่อจบการต่อสู้',
  ON_STATUS_EFFECT_APPLIED: 'เมื่อติดสถานะ',
  ON_HEALING_RECEIVED: 'เมื่อได้รับการฟื้นฟู',
};

export const SKILL_EFFECT_LABELS_TH: Readonly<Record<SkillEffectType, string>> = {
  DAMAGE: 'ความเสียหาย',
  HEAL: 'ฟื้นฟู HP',
  SHIELD: 'โล่ป้องกัน',
  APPLY_BUFF: 'มอบบัฟ',
  APPLY_DEBUFF: 'ทำให้ติดดีบัฟ',
  CLEANSE: 'ล้างดีบัฟ',
  DISPEL: 'ลบบัฟศัตรู',
  MODIFY_COOLDOWN: 'ปรับคูลดาวน์',
  MODIFY_STAT: 'ปรับค่าสถานะ',
  CONDITIONAL_EFFECT: 'โบนัสตามเงื่อนไข',
  ADDITIONAL_ATTACK: 'โจมตีเพิ่มเติม',
  ACTION_ADVANCE: 'เร่งรอบแอคชั่น',
  TEAM_AURA: 'ออร่าทีม',
  RESOURCE_GAIN: 'ได้รับทรัพยากร',
  RESOURCE_CONSUME: 'ใช้ทรัพยากร',
  DEATH_PREVENTION: 'ป้องกันความตาย',
  SELF_REVIVE: 'ฟื้นคืนชีพตนเอง',
  ACTION_DELAY: 'หน่วงเวลาแอคชั่น',
};

export const ATTRIBUTE_LABELS_TH: Readonly<Record<RiderAttribute, string>> = {
  FORCE: 'พลัง',
  TECH: 'เทค',
  NATURE: 'ธรรมชาติ',
  COSMIC: 'จักรวาล',
  MYSTIC: 'เร้นลับ',
};

/** @deprecated Use ATTRIBUTE_LABELS_TH */
export const ELEMENT_LABELS_TH: Readonly<Record<RiderAttribute, string>> =
  ATTRIBUTE_LABELS_TH;

export const CLASS_LABELS_TH: Readonly<Record<RiderClassId, string>> = {
  DPS: 'โจมตี (DPS)',
  TANK: 'ป้องกัน (Tank)',
  SUPPORT: 'สนับสนุน (Support)',
};

export const UI_STRINGS = {
  en: {
    riderArchive: 'RIDER ARCHIVE',
    riderDetails: 'RIDER DETAILS',
    archive: 'Archive',
    home: 'Home',
    back: 'Back',
    close: 'Close',
    ok: 'OK',
    done: 'DONE',
    reset: 'RESET',
    owned: 'Owned',
    notOwned: 'NOT OWNED',
    level: 'Level',
    ascension: 'Ascension',
    exp: 'EXP',
    cap: 'Cap',
    unset: 'Unset',
    progression: 'PROGRESSION',
    progressionUnowned: 'NOT OWNED — Progression unavailable in read-only preview.',
    baseStats: 'LV.1 BASE STATS',
    characterStats: 'CHARACTER STATS',
    provisional: 'Provisional',
    advanced: 'Advanced',
    advancedStats: 'ADVANCED STATS',
    levelUp: 'LEVEL UP',
    underDev: 'Under Development',
    abilitiesHeader: 'ABILITIES (4 SLOTS)',
    cooldownBased: 'Cooldown-based',
    target: 'Target',
    secondary: 'Secondary',
    cooldown: 'Cooldown',
    initialCd: 'Initial CD',
    activation: 'Activation',
    autoNoCd: 'Automatic (No CD)',
    trigger: 'Trigger',
    internalCd: 'Internal CD',
    maxActivations: 'Max Activations',
    condition: 'Condition',
    effects: 'EFFECTS',
    baseChance: 'Base Chance',
    duration: 'Duration',
    maxStacks: 'Max Stacks',
    secondsSuffix: 's',
    skillDataUnderDev: 'SKILL DATA UNDER DEVELOPMENT',
    skillReservation: 'SKILL RESERVATION',
    reservedCount: 'Reserved',
    reservationHelp:
      'Reserve up to {max} Active or Ultimate Skills in execution order. Reserved skills do not loop and remain subject to individual Cooldowns. Basic Attacks and Passive Skills cannot be reserved.',
    reservationSubtitle: 'Max 3 Riders · Active & Ultimate only',
    reservationInstruction:
      'Long-press a skill icon (or click i / right-click) to inspect Skill details without reserving.',
    skillQueueLabel: 'SKILL QUEUE',
    skillQueueTitle: 'PRE-BATTLE SKILL QUEUE',
    apply: 'APPLY',
    resetQueue: 'RESET QUEUE',
    moveEarlier: 'Move earlier',
    moveLater: 'Move later',
    removeFromQueue: 'Remove',
    emptyQueueSlot: 'Empty Slot',
    queueLimitNote:
      'Advance reserve up to 3 Active or Ultimate skills in FIFO order. Cooldowns and targets resolve in live combat.',
    emptySlot: 'Empty',
    systemUnderDev: 'SYSTEM UNDER DEVELOPMENT',
    equipmentDesc: 'Rider equipment slots and loadouts are reserved for a future development phase.',
    crestDesc: 'Rider Crest progression and passive bonuses are reserved for a future development phase.',
    potentialDesc: 'Potential upgrades and stat nodes are reserved for a future development phase.',
    currentBaseForm: 'CURRENT BASE FORM',
    unlockableForms: 'UNLOCKABLE FORMS',
    independentVariants: 'INDEPENDENT RIDER VARIANTS',
    additionalFormsUnderDev: 'ADDITIONAL FORMS UNDER DEVELOPMENT',
    languageLabel: 'LANGUAGE',
    visualQuality: 'VISUAL QUALITY',
    settings: 'SETTINGS',
    returnToTitle: 'RETURN TO TITLE',
    changeRider: 'Change Rider',
    titleBtn: 'Title',
    tabs: {
      STATUS: 'Status',
      SKILLS: 'Skills',
      EQUIPMENT: 'Equipment',
      CARD: 'Card',
      CREST: 'Crest',
      POTENTIAL: 'Potential',
      FORMS: 'Forms',
    },
    tabsShort: {
      STATUS: 'Status',
      SKILLS: 'Skills',
      EQUIPMENT: 'Equip',
      CARD: 'Card',
      CREST: 'Crest',
      POTENTIAL: 'Potent.',
      FORMS: 'Forms',
    },
    all: 'All',
    ridersCount: 'Riders',
    framePreview: 'Preview',
    maxBtn: 'MAX',
    maxLevel: 'MAX LEVEL',
    capReached: 'CAP REACHED',
    limitBreak: 'LIMIT BREAK',
    pendingBattleExp: 'Pending Battle EXP',
    remainingPendingExp: 'Remaining Pending',
    projectedLevel: 'Projected Level',
    expCredit: 'EXP Credit',
    creditShort: 'Credit',
    acceptedExp: 'Accepted EXP',
    refundedExp: 'Refunded EXP',
    requiredGold: 'Required Gold',
    availableGold: 'Available Gold',
    goldLabel: 'Gold',
    txFailed: 'Transaction failed.',
    saveFailed: 'Failed to save progression.',
    rarityUpgrade: 'RARITY UPGRADE',
    upgradeRarity: 'UPGRADE RARITY',
    confirmUpgrade: 'CONFIRM UPGRADE',
    cancel: 'CANCEL',
    maxRarity: 'MAX RARITY',
    exclusiveRarity: 'EXCLUSIVE RARITY',
    originalRarity: 'Original',
    currentRarity: 'Current',
    successRate: 'Success Rate',
    requirements: 'Requirements',
    requiredLevel: 'Required Level',
    requiredLimitBreak: 'Limit Break',
    missingGold: 'Missing Gold',
    insufficientMaterials: 'Insufficient Materials',
    rarityBonusLabel: 'Rarity Bonus',
    upgradeSuccess: 'Rarity upgraded to',
    starEnhancement: 'STAR ENHANCEMENT',
    enhanceStar: 'ENHANCE STAR',
    confirmEnhance: 'CONFIRM ENHANCE',
    maxStarLevel: 'MAX STAR LEVEL',
    starEnhancementUnavailable: 'STAR ENHANCEMENT UNAVAILABLE',
    riderCard: 'Rider Card',
    universalCard: 'Universal Rider Card',
    universalWarning: 'Warning: Universal Rider Cards will be consumed for missing Rider Cards (5:1 ratio).',
    starBonusLabel: 'Star Bonus',
    starEnhanceSuccess: 'Star enhanced to',
    awakeningHeader: 'RIDER AWAKENING',
    upgradeSkill: 'UPGRADE SKILL',
    skillLevel: 'Skill Level',
    requiredMaterials: 'Required Materials',
    insufficientGold: 'Insufficient Gold',
    requiredRiderLevel: 'Required Rider Level',
    currentLevel: 'Current Level',
    targetLevel: 'Target Level',
    maxAvailableLevel: 'Max Available Level',
    skillUpgradePreview: 'SKILL PREVIEW',
    skillPreviewLaunch: 'SKILL PREVIEW',
    skillPreviewReplay: 'REPLAY',
    skillPreviewPause: 'PAUSE',
    skillPreviewResume: 'RESUME',
    skillPreviewClose: 'CLOSE',
    skillPreviewSkip: 'SKIP',
    skillPreviewUltimateKicker: 'ULTIMATE FINISH',
    skillPreviewPassiveKicker: 'PASSIVE SKILL',
    skillPreviewStackLabel: 'STACK',
    skillPreviewFallbackNotice: 'FALLBACK VISUALS',
    skillPreviewReadOnlyLabel: 'PREVIEW',
    skillPreviewModeNormal: 'NORMAL',
    skillPreviewModeQuick: 'QUICK',
    skillPreviewSpeedLimitedHint: 'Quick Mode shortens Ultimate cinematics only and does not affect battle speed.',
    skillPreviewNextModePrefix: 'NEXT',
    skillScalingPending: 'Skill Scaling pending (Phase 03.5.4-D). Current parameters remain unchanged.',
    unchangedLabel: 'Unchanged',
    levelLockedLabel: 'Level Locked',
    processingLabel: 'PROCESSING...',
    skillUpgradeSuccess: 'Skill upgraded to',
    singleStepLabel: '+1 Level',
    readOnlyUnownedSkill: 'Not owned — read-only preview. Upgrade transactions are disabled.',
    stalePreviewRefreshed: 'Preview updated due to changed state. Review and confirm again.',
    missingLabel: 'Missing',
    noUpgradeNeeded: 'Already at maximum level (LV.10 / 10).',
    awakeningOverridesLabel: 'Awakening Overrides',
    conditionalEffectsLabel: 'Conditional Effects (Separate)',
    scalingPendingBadge: 'Scaling Mapping Pending (D1–D4)',
    combatPendingBadge: 'Combat Execution Pending (04.4)',
    protectedUnchangedLabel: 'Protected',
    conditionalScalingLabel: 'Conditional Scaling (Metadata Only)',
    photonBloodCritDmgLabel: 'CRIT DMG Bonus',
    primaryTargetShort: 'Primary',
    splashTargetShort: 'Splash',
    percentagePointsSuffix: 'pp',
    includesAwakeningLabel: 'Awakening',
    skillLevelBonusLabel: 'Skill Lv.',
    stackUnitLabel: 'Stack',
    tickUnitLabel: 'tick',
    sourceScopedStatusNote: 'Source-scoped only · Does not modify global status',
    casterMaxHpLabel: 'Caster Max HP',
    recipientMaxHpLabel: 'Recipient Max HP',
    sharedTeamLimitLabel: '1× Team/Battle',
    cleanseLabel: 'Cleanse',
    awakeningBaseLabel: 'Awakening Base',
  },
  th: {
    riderArchive: 'คลังไรเดอร์',
    riderDetails: 'รายละเอียดไรเดอร์',
    archive: 'คลัง',
    home: 'หน้าหลัก',
    back: 'ย้อนกลับ',
    close: 'ปิด',
    ok: 'ตกลง',
    done: 'เสร็จสิ้น',
    reset: 'รีเซ็ต',
    owned: 'ครอบครองแล้ว',
    notOwned: 'ยังไม่มีตัวละคร',
    level: 'เลเวล',
    ascension: 'เลื่อนขั้น',
    exp: 'EXP',
    cap: 'เพดาน',
    unset: 'ยังไม่กำหนด',
    progression: 'ความคืบหน้า',
    progressionUnowned: 'ยังไม่ได้ครอบครอง — ดูข้อมูลแบบอ่านอย่างเดียวเท่านั้น',
    baseStats: 'ค่าสถานะพื้นฐาน LV.1',
    characterStats: 'ค่าสถานะตัวละคร',
    provisional: 'ค่าชั่วคราว',
    advanced: 'ขั้นสูง',
    advancedStats: 'ค่าสถานะขั้นสูง',
    levelUp: 'อัปเลเวล',
    underDev: 'กำลังพัฒนา',
    abilitiesHeader: 'ความสามารถ (4 ช่อง)',
    cooldownBased: 'ระบบคูลดาวน์',
    target: 'เป้าหมาย',
    secondary: 'เป้าหมายรอง',
    cooldown: 'คูลดาวน์',
    initialCd: 'คูลดาวน์เริ่มต้น',
    activation: 'การใช้งาน',
    autoNoCd: 'อัตโนมัติ (ไม่มีคูลดาวน์)',
    trigger: 'เงื่อนไขทำงาน',
    internalCd: 'คูลดาวน์ภายใน',
    maxActivations: 'จำนวนทำงานสูงสุด',
    condition: 'เงื่อนไข',
    effects: 'ผลลัพธ์',
    baseChance: 'โอกาสพื้นฐาน',
    duration: 'ระยะเวลา',
    maxStacks: 'สะสมสูงสุด',
    secondsSuffix: ' วินาที',
    skillDataUnderDev: 'ข้อมูลสกิลอยู่ระหว่างการพัฒนา',
    skillReservation: 'จองสกิลล่วงหน้า',
    reservedCount: 'จองแล้ว',
    reservationHelp:
      'จองสกิลใช้งานหรือท่าไม้ตายล่วงหน้าได้สูงสุด {max} สกิลตามลำดับ สกิลที่จองจะไม่วนลูปและยังขึ้นอยู่กับคูลดาวน์ของแต่ละสกิล โจมตีปกติและสกิลติดตัวไม่สามารถจองได้',
    reservationSubtitle: 'สูงสุด 3 ตัวละคร · เฉพาะสกิลใช้งานและท่าไม้ตาย',
    reservationInstruction:
      'แตะค้างที่ไอคอนสกิล (หรือกดปุ่ม i / คลิกขวา) เพื่อดูรายละเอียดโดยไม่จองสกิล',
    skillQueueLabel: 'จองสกิล',
    skillQueueTitle: 'จัดคิวสกิลก่อนออกรบ',
    apply: 'บันทึก',
    resetQueue: 'ล้างคิว',
    moveEarlier: 'เลื่อนก่อนหน้า',
    moveLater: 'เลื่อนถัดไป',
    removeFromQueue: 'นำออก',
    emptyQueueSlot: 'ช่องว่าง',
    queueLimitNote:
      'จองสกิลใช้งานและท่าไม้ตายล่วงหน้าได้สูงสุด 3 สกิลตามลำดับ (1 → 2 → 3) ระบบจะตรวจสอบคูลดาวน์และเลือกเป้าหมายจริงขณะต่อสู้',
    emptySlot: 'ว่าง',
    systemUnderDev: 'ระบบอยู่ระหว่างการพัฒนา',
    equipmentDesc: 'ช่องอุปกรณ์และเซตสวมใส่เตรียมไว้สำหรับเฟสถัดไป',
    crestDesc: 'ระบบตราและโบนัสติดตัวเตรียมไว้สำหรับเฟสถัดไป',
    potentialDesc: 'ระบบปลดล็อกศักยภาพเตรียมไว้สำหรับเฟสถัดไป',
    currentBaseForm: 'ร่างพื้นฐานปัจจุบัน',
    unlockableForms: 'ร่างที่ปลดล็อกได้',
    independentVariants: 'ไรเดอร์ร่างแยกอิสระ',
    additionalFormsUnderDev: 'ร่างเพิ่มเติมอยู่ระหว่างการพัฒนา',
    languageLabel: 'ภาษา / LANGUAGE',
    visualQuality: 'คุณภาพกราฟิก',
    settings: 'ตั้งค่า',
    returnToTitle: 'กลับหน้าไตเติล',
    changeRider: 'เปลี่ยนไรเดอร์',
    titleBtn: 'หน้าไตเติล',
    tabs: {
      STATUS: 'สถานะ',
      SKILLS: 'สกิล',
      EQUIPMENT: 'อุปกรณ์',
      CARD: 'การ์ด',
      CREST: 'ตรา',
      POTENTIAL: 'ศักยภาพ',
      FORMS: 'ร่างแปลง',
    },
    tabsShort: {
      STATUS: 'สถานะ',
      SKILLS: 'สกิล',
      EQUIPMENT: 'อุปกรณ์',
      CARD: 'การ์ด',
      CREST: 'ตรา',
      POTENTIAL: 'พลัง',
      FORMS: 'ร่าง',
    },
    all: 'ทั้งหมด',
    ridersCount: 'ตัวละคร',
    framePreview: 'ตัวอย่างกรอบ',
    maxBtn: 'สูงสุด',
    maxLevel: 'เลเวลสูงสุด',
    capReached: 'ถึงเพดานเลเวล',
    limitBreak: 'ปลดล็อกเพดาน',
    pendingBattleExp: 'EXP ต่อสู้คงค้าง',
    remainingPendingExp: 'คงค้างที่เหลือ',
    projectedLevel: 'เลเวลคาดการณ์',
    expCredit: 'เครดิต EXP',
    creditShort: 'เครดิต',
    acceptedExp: 'EXP ที่ใช้จริง',
    refundedExp: 'EXP ที่คืน',
    requiredGold: 'Gold ที่ใช้',
    availableGold: 'Gold ที่มี',
    goldLabel: 'Gold',
    txFailed: 'ทำรายการไม่สำเร็จ',
    saveFailed: 'บันทึกความคืบหน้าไม่สำเร็จ',
    rarityUpgrade: 'อัปเกรดความหายาก',
    upgradeRarity: 'อัปเกรดความหายาก',
    confirmUpgrade: 'ยืนยันการอัปเกรด',
    cancel: 'ยกเลิก',
    maxRarity: 'ความหายากสูงสุด',
    exclusiveRarity: 'ความหายากพิเศษ',
    originalRarity: 'ดั้งเดิม',
    currentRarity: 'ปัจจุบัน',
    successRate: 'โอกาสสำเร็จ',
    requirements: 'เงื่อนไข',
    requiredLevel: 'เลเวลที่ต้องการ',
    requiredLimitBreak: 'ปลดล็อกเพดาน',
    missingGold: 'Gold ไม่พอ',
    insufficientMaterials: 'วัตถุดิบไม่พอ',
    rarityBonusLabel: 'โบนัสความหายาก',
    upgradeSuccess: 'อัปเกรดความหายากเป็น',
    starEnhancement: 'เสริมดาว',
    enhanceStar: 'ยืนยันเสริมดาว',
    confirmEnhance: 'ยืนยันการใช้ทรัพยากร',
    maxStarLevel: 'ระดับดาวสูงสุด',
    starEnhancementUnavailable: 'ไม่สามารถเสริมดาวได้',
    riderCard: 'การ์ดไรเดอร์',
    universalCard: 'การ์ดไรเดอร์อเนกประสงค์',
    universalWarning: 'คำเตือน: ระบบจะใช้การ์ดไรเดอร์อเนกประสงค์แทนการ์ดที่ขาด (อัตรา 5:1)',
    starBonusLabel: 'โบนัสดาว',
    starEnhanceSuccess: 'เสริมดาวสำเร็จเป็น',
    awakeningHeader: 'การปลุกพลังไรเดอร์',
    upgradeSkill: 'อัปเกรดสกิล',
    skillLevel: 'ระดับสกิล',
    requiredMaterials: 'วัสดุที่ต้องใช้',
    insufficientGold: 'Gold ไม่เพียงพอ',
    requiredRiderLevel: 'ระดับ Rider ที่ต้องการ',
    currentLevel: 'ระดับปัจจุบัน',
    targetLevel: 'ระดับเป้าหมาย',
    maxAvailableLevel: 'ระดับสูงสุดที่อัปได้ตอนนี้',
    skillUpgradePreview: 'ตัวอย่างผลสกิล',
    skillPreviewLaunch: 'ตัวอย่างสกิล',
    skillPreviewReplay: 'เล่นซ้ำ',
    skillPreviewPause: 'หยุด',
    skillPreviewResume: 'เล่นต่อ',
    skillPreviewClose: 'ปิด',
    skillPreviewSkip: 'ข้าม',
    skillPreviewUltimateKicker: 'ท่าไม้ตาย',
    skillPreviewPassiveKicker: 'สกิลติดตัว',
    skillPreviewStackLabel: 'สแต็ก',
    skillPreviewFallbackNotice: 'แสดงผลโหมดสำรอง',
    skillPreviewReadOnlyLabel: 'ตัวอย่าง',
    skillPreviewModeNormal: 'ปกติ',
    skillPreviewModeQuick: 'เร็ว',
    skillPreviewSpeedLimitedHint: 'โหมดเร็วใช้ย่อฉากคัตอินท่าไม้ตายเท่านั้น และไม่มีผลต่อความเร็วการต่อสู้',
    skillPreviewNextModePrefix: 'ถัดไป',
    skillScalingPending: 'การปรับสเกลสกิลอยู่ระหว่างการพัฒนา (Phase 03.5.4-D) — ค่าความสามารถปัจจุบันยังไม่เปลี่ยนแปลง',
    unchangedLabel: 'ไม่เปลี่ยนแปลง',
    levelLockedLabel: 'ติดเพดานเลเวล',
    processingLabel: 'กำลังดำเนินการ...',
    skillUpgradeSuccess: 'อัปเกรดสกิลสำเร็จเป็น',
    singleStepLabel: '+1 ระดับ',
    readOnlyUnownedSkill: 'ยังไม่ได้ครอบครอง — ดูข้อมูลแบบอ่านอย่างเดียวเท่านั้น ไม่สามารถอัปเกรดได้',
    stalePreviewRefreshed: 'ข้อมูลมีการเปลี่ยนแปลง กรุณาตรวจสอบและยืนยันอีกครั้ง',
    missingLabel: 'ขาด',
    noUpgradeNeeded: 'ถึงระดับสูงสุดแล้ว (LV.10 / 10)',
    awakeningOverridesLabel: 'ค่าปรับจาก Awakening',
    conditionalEffectsLabel: 'ผลตามเงื่อนไข (แยกส่วน)',
    scalingPendingBadge: 'รอผูกค่าสเกลสกิล (D1–D4)',
    combatPendingBadge: 'รอเชื่อมต่อระบบต่อสู้ (04.4)',
    protectedUnchangedLabel: 'ค่าคงที่',
    conditionalScalingLabel: 'สเกลตามเงื่อนไข (ข้อมูลเท่านั้น)',
    photonBloodCritDmgLabel: 'โบนัส CRIT DMG',
    primaryTargetShort: 'เป้าหมายหลัก',
    splashTargetShort: 'กระจาย',
    percentagePointsSuffix: 'pp',
    includesAwakeningLabel: 'Awakening',
    skillLevelBonusLabel: 'เลเวลสกิล',
    stackUnitLabel: 'สแต็ก',
    tickUnitLabel: 'ติ๊ก',
    sourceScopedStatusNote: 'เฉพาะแหล่งที่ระบุ · ไม่กระทบสถานะกลาง',
    casterMaxHpLabel: 'Max HP ผู้ร่าย',
    recipientMaxHpLabel: 'Max HP ผู้รับผล',
    sharedTeamLimitLabel: 'ทีม 1 ครั้ง/การต่อสู้',
    cleanseLabel: 'ล้างดีบัฟ',
    awakeningBaseLabel: 'ฐาน Awakening',
  },
} as const;
