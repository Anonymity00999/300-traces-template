export type FilmDescriptionCue = { start: number; end: number; zh: string; en: string };
export const MAIN_FILM_SECONDS = 243.8827;
export const FILM_DESCRIPTION_AUDIO = {
  zh: "/accessibility/film-description/main-film-described.zh.mp3",
  en: "/accessibility/film-description/main-film-described.en.mp3",
};

// Descriptions name visible actions, not the artwork's meaning. The anticipation
// before the sustained narration preserves both the beach transition and speech.
export const FILM_DESCRIPTION_CUES: FilmDescriptionCue[] = [
  { start: 8, end: 18, zh: "阳光下，一个戴浅色帽子的人背向镜头，站在树木和石块旁。身后是一座玻璃建筑。", en: "In sunlight, a person in a pale hat stands back to camera, beside trees and rocks. A glass building stands behind them." },
  { start: 23, end: 33, zh: "打印机里，印着网页文字和图像的纸逐渐露出。", en: "Pages carrying web text and images emerge from a printer." },
  { start: 46, end: 55, zh: "几张打印的网页和图像交叠在一起。", en: "Printed web pages and images lie in an overlapping stack." },
  { start: 56, end: 67.5, zh: "一枚小蜡烛在黑暗中亮着。接下来，画面转到海边，有人蹲在沙地。", en: "A small candle glows in darkness. Next, a person crouches on a beach." },
  { start: 104, end: 118, zh: "镜头俯视沙地上的圆形凹处。一只手把印有网页图像的纸逐张叠放进去。", en: "Seen from above, a hand stacks printed web images inside a round hollow in the sand." },
  { start: 125, end: 138, zh: "更多纸张被放进沙坑，边角交错，露出不同的网页和照片。", en: "More sheets are laid in the hollow. Their edges overlap, leaving parts of different pages and photographs visible." },
  { start: 151, end: 165, zh: "手从四周拨来沙子，逐渐盖住纸张。仍有一角图像露在沙面上。", en: "A hand draws sand in from the edges, gradually covering the pages. One corner of an image remains exposed." },
  { start: 178, end: 190, zh: "沙面又露出几张图像。随后，一只蓝色的手提袋出现在凹处上方。", en: "Several images are visible again. A blue carrier bag then appears over the hollow." },
  { start: 201, end: 215, zh: "远景里，那个人仍蹲在海边。随后，沙地上放射状的纹路围着中央，周围几盏小灯发出暖光。", en: "In a wide view, the person is still crouched by the sea. Radiating marks then surround a centre in the sand, with small warm lights around them." },
  { start: 220, end: 233.5, zh: "黑色画面上出现片名：为三月的第三个星期作见证。下方是英文片名。", en: "On black, the Chinese title appears, with the English title below: Bearing Witness to the Third Week of March." },
];

export const FILM_ENGLISH_NARRATION = "When we long to be understood, we have already lost. We have already given up on receiving love that trusts us wholeheartedly, and lost hope of it. Only then do we long to be understood. And the reason we prefer unconditional love to forgiveness that depends on understanding is that we do not want our inability to bear loneliness to force us to endure a trial. Seeking understanding means volunteering a confession and accepting a verdict. And forgiveness is merely a trial in which we have not lost: a leniency that spares us punishment.";
