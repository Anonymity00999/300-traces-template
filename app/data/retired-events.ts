import type { PeriodEvent } from "./period-events";

// History only. Keep these IDs reserved so a past visit can never mark a new story as read.
type EventReference = Pick<PeriodEvent, "id" | "titleZh" | "titleEn" | "sourceUrl">;
export const RETIRED_EVENTS: readonly EventReference[] = [
  {
    id: "global-fraud-summit-closes-2026-03-17",
    titleZh: "全球诈骗问题峰会以协作呼吁收束",
    titleEn: "The Global Fraud Summit closes with a call for cooperation",
    sourceUrl: "https://www.interpol.int/en/News-and-Events/News/2026/INTERPOL-UNODC-global-summit-ends-with-call-to-action-against-fraud-surge",
  },
  {
    id: "public-transport-protection-guide-2026-03-18",
    titleZh: "联合国反恐办公室发布公共交通保护指南",
    titleEn: "The UN Office of Counter-Terrorism releases a guide to protecting public transport",
    sourceUrl: "https://www.un.org/counterterrorism/sites/default/files/2026-03/20260318_UNOCT_Remarks_%20Launch_TransportGuide_Vulnerable_targets.pdf",
  },
  {
    id: "world-water-report-launch-2026-03-19",
    titleZh: "联合国世界水发展报告在水日活动中发布",
    titleEn: "UN releases its World Water Development Report at a World Water Day event",
    sourceUrl: "https://www.unwater.org/news/world-water-day-celebration-event",
  },
  {
    id: "csw70-final-day-2026-03-19",
    titleZh: "第70届妇女地位委员会进入最后一天",
    titleEn: "The Commission on the Status of Women enters the final day of its 70th session",
    sourceUrl: "https://ecosoc.un.org/en/events/2026/commission-status-women",
  },
  {
    id: "happiness-report-2026-03-20",
    titleZh: "世界幸福报告在数字时代的主题下发布",
    titleEn: "The World Happiness Report explores wellbeing in the digital age",
    sourceUrl: "https://www.un.org/en/observances/happiness-day",
  },
  {
    id: "french-language-day-2026-03-20",
    titleZh: "法语日让语言成为跨越边界的相遇",
    titleEn: "French Language Day brings people together across borders",
    sourceUrl: "https://indonesia.un.org/en/311688-french-language-day-2026-secretary-generals-message-ant%C3%B3nio-guterres",
  },
  {
    id: "world-poetry-day-2026-03-21",
    titleZh: "世界诗歌日让语言重新成为相遇的地方",
    titleEn: "On World Poetry Day, language once again becomes a meeting place",
    sourceUrl: "https://www.unesco.org/en/days/poetry?hub=66432",
  },
  {
    id: "forests-day-2026-03-21",
    titleZh: "国际森林日把森林与水放在一起观看",
    titleEn: "International Day of Forests highlights the link between forests and water",
    sourceUrl: "https://www.un.org/en/events/forestsday/",
  },
  {
    id: "down-syndrome-day-2026-03-21",
    titleZh: "世界唐氏综合征日谈及共同抵抗孤独",
    titleEn: "World Down Syndrome Day calls on us to tackle loneliness together",
    sourceUrl: "https://www.un.org/en/node/240950",
  },
  {
    id: "world-glaciers-day-2026-03-21",
    titleZh: "世界冰川日把冰冻圈与水联系起来",
    titleEn: "World Day for Glaciers highlights how much we rely on ice for fresh water",
    sourceUrl: "https://www.un-glaciers.org/en/world-day-glaciers",
  },
  {
    id: "nowruz-2026-03-21",
    titleZh: "国际诺鲁孜节把更新与文化多样性带入春天",
    titleEn: "International Nowruz Day celebrates spring, renewal and cultural diversity",
    sourceUrl: "https://www.unesco.org/en/days/nowruz?hub=68184",
  },
  {
    id: "racial-discrimination-day-2026-03-21",
    titleZh: "消除种族歧视国际日呼吁行动",
    titleEn: "A call to action on the International Day for the Elimination of Racial Discrimination",
    sourceUrl: "https://www.un.org/en/observances/end-racism-day",
  },
  {
    id: "world-water-day-2026-03-22",
    titleZh: "世界水日把水与性别平等联系起来",
    titleEn: "World Water Day links water with gender equality",
    sourceUrl: "https://www.un.org/en/node/240876",
  },
];
