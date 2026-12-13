export type AudioCue = { start: number; end: number; zh: string; en: string };
export type AudioCaptionSource =
  | { kind: "inline"; cues: readonly AudioCue[] }
  | { kind: "files"; zh: string; en: string; automatic?: boolean };

export type MediaAlternative = {
  kind: "transcript" | "programme-summary" | "event-preview" | "sound-description" | "spoken-word" | "visual-description";
  sourceUrl: string;
  sourceLabel: string;
  language?: "en" | "zh" | "de" | "yue" | "es" | "tpi";
  transcriptUrl?: string;
  subtitlesUrl?: string;
  captionCoverage?: "narration-and-sound";
  captionSourceUrl?: string;
  audioCues?: readonly AudioCue[];
  relatedText?: { url: string; titleZh: string; titleEn: string }[];
  localizedAssets?: Partial<Record<"zh" | "en", { transcriptUrl: string; subtitlesUrl: string }>>;
  textZh: string;
  textEn: string;
  // This is content provenance, not a claim that a summary is a full transcript.
  evidence: "publisher-description" | "source-transcript" | "file-metadata" | "local-film" | "audio-assisted-summary" | "publisher-and-related-text";
};

export function mediaTextAssets(alternative: MediaAlternative | undefined, locale: "zh" | "en") {
  const translated = alternative?.localizedAssets?.[locale];
  if (translated) return { ...translated, language: locale };
  if (alternative?.transcriptUrl) return { transcriptUrl: alternative.transcriptUrl, subtitlesUrl: alternative.subtitlesUrl, language: alternative.language };
  return undefined;
}

export const MEDIA_ALTERNATIVES: Record<string, MediaAlternative> = {
  "shengdong-ai-fatigue-2026-03-16": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.ximalaya.com/sound/963134533", sourceLabel: "声动早咖啡",
    textZh: "节目从AI工具与编程自动化的热潮出发，追问为什么工具越强，使用者反而可能更疲惫。它关注效率提升的许诺与人的实际感受之间的落差。",
    textEn: "Why do some people feel more tired as AI tools get more powerful? Against the backdrop of the rush to automate coding, the programme explores the gap between promised gains in productivity and what users actually experience.",
  },
  "shengdong-shanghai-f1-2026-03-17": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.ximalaya.com/sound/963331872", sourceLabel: "声动早咖啡",
    textZh: "这期商业与科技节目讨论F1上海站的热度和赛事带动的消费，以及京东把国内电商经验带到欧洲的动向。",
    textEn: "This business and technology programme looks at the buzz around Shanghai’s Formula One race, the spending it generates and how JD plans to apply what it has learnt in China to online retail in Europe.",
  },
  "weknownothing-spring-2026-03-17": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/69b80971caaea1fb3b98d522", sourceLabel: "文化有限 · Vol.326",
    textZh: "星光、超哥和大壹以春天为线索分享音乐、电影、剧集和书。片单包括《情感价值》《哈姆奈特》和《非穷尽列举》，阅读涉及余秀华等作者。原节目包含品牌合作内容。",
    textEn: "Xingguang, Chaoge and Dayi share the music, films, TV series and books they associate with spring. Their choices include Sentimental Value, Hamnet and Inter Alia. They also discuss work by Yu Xiuhua and other writers. The programme includes sponsored content.",
  },
  "bannatie-315-openclaw-2026-03-17": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/69b905b6caaea1fb3bb5d84f", sourceLabel: "半拿铁·周刊 · No.32",
    textZh: "刘飞和潇磊讨论苹果应用商店佣金、历年3·15被曝光企业的后续，以及OpenClaw带来的期待和焦虑。后半程延伸到马斯克的AI设想与灭绝物种复活的争议。",
    textEn: "Liu Fei and Xiaolei discuss Apple’s App Store commissions, what became of the companies exposed on China’s annual 15 March consumer rights programme and the hopes and fears surrounding OpenClaw. They go on to discuss Musk’s vision for AI and the controversy over efforts to bring extinct species back to life.",
  },
  "shengdong-blue-bottle-2026-03-18": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.ximalaya.com/sound/963664796", sourceLabel: "声动早咖啡",
    textZh: "节目围绕蓝瓶咖啡的高价与盈利难题展开，讨论雀巢经营下的品牌处境，以及瑞幸控股股东大钲资本接手门店的商业动机。",
    textEn: "Why has Blue Bottle struggled to make a profit despite its high prices? The programme looks at how the brand has fared under Nestlé and why Centurium Capital, Luckin’s controlling shareholder, would want to take over its cafés.",
  },
  "storyfm-floating-life-2026-03-19": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/69bbc7982d318777c9b5ec77", sourceLabel: "故事FM · E885",
    textZh: "甜甜回忆在河南农村与哥哥留守的童年，以及后来与母亲在南方生活的日子。母亲常年在外工作，支撑两个家庭。节目涉及贫困、父母关系、会所陪酒工作和家庭冲突。",
    textEn: "Tiantian recalls growing up with her older brother in rural Henan while their parents worked away from home, then living with her mother in southern China. Her mother spent years working away to support two families. Tiantian discusses poverty, her parents’ relationship, her mother’s work drinking with customers at a club and conflict within the family.",
  },
  "zhankai-spring-mindset-2026-03-20": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.ximalaya.com/sound/964138501", sourceLabel: "展开讲讲 · 93",
    textZh: "洞姐、康堤和王老师从春天想重新开始的感受，聊到如何面对情绪和不确定性。谈话涉及给情绪命名、整理、晒太阳、散步，以及从日常与兴趣社群建立连接。原节目是一档品牌支持的春日特别企划。",
    textEn: "Dongjie, Kangdi and Wang Laoshi talk about the urge to start afresh in spring and how they cope with uncertainty. They discuss putting feelings into words, tidying up, sitting in the sun, taking walks and getting to know people through daily routines and shared interests. This was a sponsored spring special.",
  },
  "daxiaoma-su7-2026-03-20": {
    kind: "programme-summary", language: "zh", evidence: "publisher-description",
    sourceUrl: "https://www.ximalaya.com/sound/964155962", sourceLabel: "大小马聊科技 · V89",
    textZh: "几位主播与汽车博主高奔讨论小米新SU7的试驾体验、设计变化，以及小米和理想的品牌路线。后半程转向AI工具和跨界自媒体工作。",
    textEn: "The hosts and motoring blogger GoBig discuss their test drive of the new Xiaomi SU7, changes to its design and the different strategies Xiaomi and Li Auto have chosen for their brands. They then turn to AI tools and the experience of creating independent content across different media.",
  },
  "nanhai-equinox-fish-2026-03-20": {
    kind: "programme-summary", language: "zh", evidence: "publisher-and-related-text",
    sourceUrl: "https://vscs.cctv.cn/20260320/a626ccef-6d01-b861-9d4c-c17050848c27.html", sourceLabel: "南海之声 · 沈晓鸣",
    textZh: "沈晓鸣谈春分前后的鱼群。水温回升、日照变长，表层鱼类进入繁殖旺季。密集的鱼群像云一样遮蔽水下视野，也可能改变人从岸上看到的海水颜色。他还谈到与这些观察有关的沿海渔谚。",
    textEn: "Shen Xiaoming describes shoals of fish around the spring equinox. As the water warms and the days grow longer, the breeding season peaks for fish that live near the surface. Dense shoals can block the view underwater like clouds and even change the colour of the sea as seen from shore. He also shares coastal fishing sayings that reflect these observations.",
  },
  "rfi-african-perspectives-2026-03-17": {
    kind: "programme-summary", language: "en", evidence: "publisher-description",
    sourceUrl: "https://www.rfi.fr/en/podcasts/spotlight-on-africa/20260317-spotlight-on-africa-africa-faces-security-worries-as-iran-conflict-spreads", sourceLabel: "RFI · Spotlight on Africa",
    textZh: "这期访谈讨论伊朗冲突对非洲的外溢影响：非洲之角的安全、经济压力，以及在海湾地区工作的移民处境。嘉宾Sunday Dare与Heni Nsaibia分别参与政策与地区安全讨论，也谈到西非国家应对暴力扩散的合作。",
    textEn: "How is the conflict in Iran affecting Africa? Sunday Dare and Heni Nsaibia discuss security in the Horn of Africa, economic pressures and conditions for migrant workers in the Gulf. They also look at how West African countries are working together to contain the spread of violence.",
  },
  "wantok-pacific-2026-03-19": {
    kind: "programme-summary", language: "tpi", evidence: "publisher-description",
    sourceUrl: "https://embeds.rnz.co.nz/audio/2019027644", sourceLabel: "ABC Wantok · RNZ Pacific",
    textZh: "这是3月19日的《Wantok》。这档面向太平洋地区听众的新闻与时事节目使用巴布亚新几内亚的托克皮辛语、所罗门群岛的皮钦语和瓦努阿图的比斯拉马语。",
    textEn: "This is the 19 March edition of Wantok, a news and current affairs programme for Pacific audiences. The programme broadcasts in Papua New Guinea’s Tok Pisin, Solomon Islands Pijin and Vanuatu’s Bislama.",
  },
  "acb-braille-community-2026-03-19": {
    kind: "programme-summary", language: "en", evidence: "publisher-description",
    sourceUrl: "https://acb-community.pinecast.co/episode/9421e9d7/20260319-i-love-braille", sourceLabel: "ACB Community · I Love Braille",
    textZh: "在3月19日播出的视障社群交流节目中，本月嘉宾分享自己学习盲文和在日常生活中使用盲文的经历。活动由East Bay Center for the Blind支持。",
    textEn: "In a discussion broadcast on 19 March, this month’s guest talks to blind and low-vision listeners about learning braille and using it in everyday life. The East Bay Center for the Blind supported the event.",
  },
  "radio-nuevo-mundo-2026-03-20": {
    kind: "programme-summary", language: "es", evidence: "publisher-description",
    sourceUrl: "https://radionuevomundo.cl/2026/03/lo-que-hay-tras-cada-noticia-20-de-marzo-2026/", sourceLabel: "Radio Nuevo Mundo",
    textZh: "《每条新闻的背后》是一档来自智利的西班牙语时事节目。3月20日发布的这一期讨论当天的新闻。",
    textEn: "Behind Each News Story is a Spanish-language current-affairs programme from Chile. The 20 March edition discusses the day’s news.",
  },
  "rnz-polyfest-2026-03-21": {
    kind: "programme-summary", language: "en", evidence: "publisher-description",
    sourceUrl: "https://www.rnz.co.nz/podcast/datelinepacific?share=abd87570-8f64-4a3e-8872-42e83c2f0bd1", sourceLabel: "RNZ Pacific · Pacific Waves",
    textZh: "3月21日的Pacific Waves关注Polyfest第三天吸引的人群、NRL联盟式橄榄球的多元文化轮次，以及赛程接近半程的Super Rugby Pacific。",
    textEn: "The 21 March edition of Pacific Waves reports on the crowds that turned out for day three of Polyfest, the NRL’s Multicultural Round and the Super Rugby Pacific season as it nears the halfway mark.",
  },
  "main-film": {
    kind: "visual-description", sourceUrl: "https://vimeo.com/1219703266", sourceLabel: "300 Traces", evidence: "local-film",
    captionCoverage: "narration-and-sound", captionSourceUrl: "https://www.zhihu.com/question/1990359973813830354/answer/2017843008024888056",
    localizedAssets: {
      zh: { transcriptUrl: "/accessibility/transcripts/main-film.zh.txt", subtitlesUrl: "/accessibility/transcripts/main-film.zh.srt" },
      en: { transcriptUrl: "/accessibility/transcripts/main-film.en.txt", subtitlesUrl: "/accessibility/transcripts/main-film.en.srt" },
    },
    textZh: "这部影像长4分04秒。画面从玻璃建筑、树木与石块旁开始，一个人背向镜头站着。随后出现打印的网页，以及黑暗中亮着的小蜡烛。\n影像转到海边。一个人蹲在沙地上；手把印有网页图像的纸放进沙中的圆形凹处，叠起，再拨沙覆盖。蓝色手提袋出现在沙面。\n接近结尾，沙地上可见放射状纹路，周围摆着发出暖光的小灯。黑底片尾写着“为三月的第三个星期作见证”，下方是英文题名。\n声音由低沉的环境声、反复的机械运转声，转为更响的滚动轰鸣。约1分08秒，中文旁白开始，风声与海浪声在其间起伏。旁白结束后，海浪与风声继续；中段逐渐变轻，留下细碎的窸窣声。约3分20秒，海浪声再次变响，随后降低；最后约10秒接近寂静。",
    textEn: "The film runs for 4 minutes and 4 seconds. In the opening shot, a person stands with their back to the camera near a glass building, trees and rocks. Next come printed web pages, then a small candle burning in the dark.\nThe scene shifts to the beach. A person crouches on the sand. A hand stacks printouts of web pages in a round hollow and draws sand over them. A blue carrier bag appears on the sand.\nNear the end, lines radiate outwards across the sand, surrounded by small lights that give off a warm glow. Against a black background, the Chinese title appears above the English title, “Bearing Witness to the Third Week of March”.\nA low ambient hum and a repeating mechanical whirr give way to a louder rolling rumble. Chinese narration begins around 1:08. Wind and waves rise and fall behind the voice and continue after it stops. Midway through the film, they fade to a faint rustling. Around 3:20, the surf grows louder again, then subsides. The last ten seconds are almost silent.",
  },
  "mainland-cctv-china-news-2026-03-16": {
    kind: "programme-summary", sourceUrl: "https://tv.cctv.com/2026/03/16/VIDEQ6S3oxsf12frGvPu9pvo260316.shtml", sourceLabel: "央视网 · 2026-03-16 19:00", language: "zh", evidence: "publisher-and-related-text",
    textZh: "本期关注德黑兰中午再遭袭、以色列调整防御指引并允许部分学校复课，以及国际能源署准备投放紧急石油储备。国内部分关注2026年前两个月经济运行。据同日的相关经济报道，1—2月制造业投资同比增长3.1%，高技术产业投资增长5.1%，并介绍基础设施项目和设备更新对投资的带动。",
    textEn: "This edition reports on renewed attacks on Tehran at midday, revised Israeli civil defence guidance allowing some schools to reopen and the International Energy Agency’s plans to release emergency oil reserves. It also looks at China’s economy in the first two months of 2026. A separate report that day said investment rose by 3.1% year on year in manufacturing and by 5.1% in high-tech industries. It described how infrastructure projects and equipment upgrades helped drive investment.",
    relatedText: [{"url":"https://news.cctv.com/2026/03/16/ARTIxKufFpae8bbgrGbiOive260316.shtml","titleZh":"中国经济持续向新向优 · 3月16日","titleEn":"China’s economy in January and February · 16 March"}],
  },
  "mainland-cctv-china-news-2026-03-17": {
    kind: "programme-summary", sourceUrl: "https://tv.cctv.com/2026/03/17/VIDEceKduZtKJFtl7uFXeAow260317.shtml", sourceLabel: "央视网 · 2026-03-17 07:00", language: "zh", evidence: "publisher-and-related-text",
    textZh: "本期包括巴黎经贸磋商、神舟二十一号第二次出舱、央行5000亿元买断式逆回购，以及美军中央司令部司令关于摧毁逾百艘伊朗海军舰艇的说法。相关官方正文说明，巴黎磋商于当地时间3月15—16日讨论关税与双边贸易投资；出舱于3月16日19:35结束，历时7小时，任务包括安装空间碎片防护装置。",
    textEn: "The bulletin covers trade talks in Paris, the Shenzhou-21 crew’s second spacewalk, the central bank’s 500 billion yuan in outright reverse repos and a claim by the head of US Central Command that more than 100 Iranian naval vessels had been destroyed. Related official reports say the talks in Paris on 15 and 16 March covered tariffs, bilateral trade and investment. The seven-hour spacewalk ended at 19:35 on 16 March. The crew’s tasks included installing equipment to protect against space debris.",
    relatedText: [{"url":"https://news.cctv.com/2026/03/16/ARTIJ2ExLvBVAvOAi9bCHxY5260316.shtml","titleZh":"中美在法国巴黎举行经贸磋商 · 3月16日","titleEn":"China–US trade talks in Paris · 16 March"},{"url":"https://news.cctv.com/2026/03/17/ARTIHYHiKOc8xQtFboPfCCqc260317.shtml","titleZh":"神舟二十一号第二次出舱 · 3月17日报道","titleEn":"The Shenzhou-21 crew’s second spacewalk · 17 March report"}],
  },
  "mainland-cctv-china-news-2026-03-18": {
    kind: "programme-summary", sourceUrl: "https://tv.cctv.com/2026/03/18/VIDEvdc882GgSdVx7otUuTfI260318.shtml", sourceLabel: "央视网 · 2026-03-18 18:00", language: "zh", evidence: "publisher-and-related-text",
    textZh: "本期报道国防部回应日方有关中国军费的言论、美以打击伊朗进入第十九天、伊朗持续反击，以及日本防卫预算与民众抗议。同日公布的答问中，发言人蒋斌称中国国防支出长期低于GDP的1.5%，并批评日本扩军。节目另有关于中国玩具海外市场与“情绪价值”的新闻观察。",
    textEn: "This edition covers the response from China’s defence ministry to Japanese comments on Chinese military spending. It also reports on the nineteenth day of US and Israeli strikes on Iran, continuing Iranian counterattacks, Japan’s defence budget and public protests. In a Q&A published that day, spokesperson Jiang Bin said China’s defence spending had long remained below 1.5% of GDP and criticised Japan’s military expansion. A separate feature looks at overseas markets for Chinese toys and their emotional appeal.",
    relatedText: [{"url":"https://news.cctv.com/2026/03/18/ARTIq4RuobmnvCzwCOToD5ra260318.shtml","titleZh":"国防部答问 · 3月18日","titleEn":"Defence ministry Q&A · 18 March"}],
  },
  "mainland-cnr-sea-silk-reading-2026-03-19": {
    kind: "event-preview", sourceUrl: "https://news.cnr.cn/dj/20260319/t20260319_527555934.shtml", sourceLabel: "央广网 · 2026-03-19", language: "zh", evidence: "publisher-description",
    textZh: "预告将3月22日19时的总展演安排在福建漳州龙海，由任鲁豫、月亮姐姐、尹颂主持。拟演节目包括舞蹈《海丝新语》、陈建斌独诵《祖国啊，我亲爱的祖国》、陈铎演绎《乡愁》，以及苏扬与龙海儿童合作的《春江花月夜》；张悦将诵读舒婷《到石码去》。",
    textEn: "The preview lists the showcase for 19:00 on 22 March in Longhai, Zhangzhou, Fujian, with Ren Luyu, Yueliang Jiejie and Yin Song as hosts. The programme includes the dance Haishi Xinyu, Chen Jianbin’s solo reading of Motherland, My Dear Motherland and Chen Duo’s rendition of Nostalgia. Su Yang and local children are due to perform A Moonlit Night on the Spring River, and Zhang Yue will read Shu Ting’s To Shima.",
  },
  "mainland-cctv-china-news-2026-03-20": {
    kind: "programme-summary", sourceUrl: "https://tv.cctv.com/2026/03/20/VIDE7NinL2tRnUlrpMVvDQIA260320.shtml", sourceLabel: "央视网 · 2026-03-20 12:00", language: "zh", evidence: "publisher-and-related-text",
    textZh: "本期转述伊朗声称击中美军F-35战机，报道特朗普与高市早苗会晤及欧洲油气价格上涨，并预告“爱达·花城号”当日出坞。据当日下午的后续报道，这艘邮轮设2130间舱房，计划借助9艘拖轮移泊码头；建造周期较首制船缩短近8个月，出坞后转入建造调试阶段。",
    textEn: "This edition relays Iran’s claim that it hit a US F-35. It also covers the meeting between Trump and Takaichi, rising oil and gas prices in Europe and plans for the cruise ship Adora Flora City to leave dry dock that day. A follow-up report that afternoon said the ship had 2,130 cabins and that nine tugs would move it to the quay for further construction and commissioning. The ship took nearly eight months less to build than the first vessel.",
    relatedText: [{"url":"https://news.cctv.com/2026/03/20/ARTIYie5EcvykELOjhBFBJ3n260320.shtml","titleZh":"伊朗革命卫队称击中F-35战机 · 3月20日","titleEn":"Iran’s Revolutionary Guard says it hit an F-35 · 20 March"},{"url":"https://news.cctv.com/2026/03/20/ARTIgURuYkiGxWzB6m8bFIm3260320.shtml","titleZh":"国产大型邮轮建造 · 3月20日下午报道","titleEn":"Cruise ship construction · 20 March afternoon report"}],
  },
  "mainland-cctv-china-news-2026-03-21": {
    kind: "programme-summary", sourceUrl: "https://tv.cctv.com/2026/03/21/VIDEjWU0vTQ2eTkePvZwEgn6260321.shtml", sourceLabel: "央视网 · 2026-03-21 19:00", language: "zh", evidence: "publisher-and-related-text",
    textZh: "本期关注“真实承诺-4”第70波行动、伊朗媒体关于纳坦兹遭袭的报道，以及美国降级表态与地面部队准备之间的矛盾。关于中东以外的导弹目标，同日的相关报道提到，伊朗方面确认向印度洋迪戈加西亚美英基地发射两枚弹道导弹；另据美方消息，两枚均未击中基地。",
    textEn: "This edition covers the seventieth wave of Operation True Promise 4, Iranian media reports of an attack on Natanz and the gap between US statements about de-escalation and preparations by US ground forces. A separate report that day said Iran had confirmed firing two ballistic missiles towards the joint US and UK base on Diego Garcia in the Indian Ocean. According to US sources cited in the report, neither missile hit the base.",
    relatedText: [{"url":"https://news.cctv.com/2026/03/21/ARTIxrk0wyhYXfsTtBuGb2xJ260321.shtml","titleZh":"迪戈加西亚导弹发射报道 · 3月21日","titleEn":"Reports of missile launches towards Diego Garcia · 21 March"}],
  },
  "mainland-cnr-classics-reading-2026-03-22": {
    kind: "event-preview", sourceUrl: "https://news.cnr.cn/dj/20260322/t20260322_527559143.shtml", sourceLabel: "央广网 · 2026-03-22", language: "zh", evidence: "publisher-and-related-text",
    textZh: "3月22日上午的预告将全国总展演暨颁奖盛典定于当晚19时在福建漳州龙海举行，并刊载月亮姐姐、李梓萌、朱迅、尼格买提等人的邀约。当晚22:06的央广网报道确认，张悦在盛典上诵读了舒婷散文《到石码去》的节选，以龙海风土与游子思乡为主题。",
    textEn: "A preview on the morning of 22 March announced that the national showcase and awards ceremony would begin at 19:00 that evening in Longhai, Zhangzhou, Fujian. It featured invitations from Yueliang Jiejie, Li Zimeng, Zhu Xun, Nigmat and others. At 22:06, CNR confirmed that Zhang Yue had read an excerpt from Shu Ting’s essay To Shima about life in Longhai and the longing for home.",
    relatedText: [{"url":"https://news.cnr.cn/dj/20260319/t20260319_527555934.shtml","titleZh":"经典诵读大会预告 · 3月19日","titleEn":"A preview of the Chinese classics recitation event · 19 March"},{"url":"https://news.cnr.cn/dj/20260322/t20260322_527559446.shtml","titleZh":"张悦诵读《到石码去》节选 · 3月22日晚","titleEn":"Zhang Yue reads an excerpt from To Shima · evening of 22 March"}],
  },
  "sbs-for-the-culture-2026-03-19": {
    kind: "programme-summary", sourceUrl: "https://www.sbs.com.au/audio/podcast-episode/fusion-or-regional-expression/q92l9u9ta", sourceLabel: "SBS · Jess Ho · 2026-03-19", language: "en", evidence: "publisher-description",
    textZh: "Jess Ho以移民社会中的粤菜追问“正宗”的界定，并在墨尔本Flower Drum餐厅品尝珍珠贝肉。嘉宾包括Jason Lui与纽约饮食作家Francis Lam。节目把迁徙与地方菜的变化联系起来，追问这些变化何时被称为地域表达，何时又被归为“融合菜”。",
    textEn: "What makes Cantonese cooking ‘authentic’ when people take it abroad? Jess Ho tastes pearl meat at Melbourne’s Flower Drum restaurant. Guests include Jason Lui and New York food writer Francis Lam. They explore how migration changes a regional cuisine and ask why some changes are seen as expressions of local identity while others are called ‘fusion’.",
  },
  "abc-news-briefing-2026-03-16": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/news/2026-03-16/abc-news/106459992", sourceLabel: "ABC News · Perth · 2026-03-16", language: "en", evidence: "audio-assisted-summary",
    textZh: "西澳简报报道一名作家新增儿童剥削材料相关指控，并交代另一名涉案者当时的诉讼情况。随后讨论扩大公路列车额外运载燃油和化肥的适用范围，以缓解偏远地区供应压力。末段关注青年危机住宿不足、露宿与可用床位之间的缺口。",
    textEn: "This Western Australian bulletin reports on further charges against a writer over child exploitation material and on the proceedings against another person in the case. It then looks at a proposal to allow road trains to carry extra fuel and fertiliser in more areas to ease shortages in remote communities. The final item examines the gap between the number of young people sleeping rough and the beds available in crisis accommodation.",
  },
  "abc-news-briefing-2026-03-17": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/listen/programs/abc-news-top-stories/us-president-cyclone-flooding/106464492", sourceLabel: "ABC News Top Stories · 2026-03-17", language: "en", evidence: "publisher-description",
    textZh: "简报报道美国总统批评欧洲盟友不愿协助保障霍尔木兹海峡安全，澳大利亚也排除派舰。按当时预报，气旋可能于周四以三级强度在Cooktown与Lockhart River之间登陆，饱和集水区加重洪水风险。北领地Katherine、Beswick与Jilkminggan进入洪灾恢复阶段；Katherine仍有37户停电，Jilkminggan居民返家须待道路积水退去。",
    textEn: "The US president criticised European allies for their reluctance to help secure the Strait of Hormuz. Australia also ruled out sending ships. Forecasters said a cyclone could make landfall between Cooktown and Lockhart River on Thursday at category 3 strength. Saturated catchments increased the risk of flooding. In the Northern Territory, flood recovery had begun in Katherine, Beswick and Jilkminggan. In Katherine, 37 homes were still without power. Jilkminggan residents had to wait for floodwater to recede from roads before returning home.",
  },
  "abc-news-briefing-2026-03-18": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/news/2026-03-18/abc-news/106467906", sourceLabel: "ABC News · Sydney · 2026-03-18", language: "en", evidence: "audio-assisted-summary",
    textZh: "悉尼简报介绍当时拟议中的学校社区安全令，旨在限制威胁或辱骂师生的成年人在校园、学校活动与线上接触学校人员。另报道新州拟限制公开展示两类被禁组织标志，以及一名悉尼广播主持人在电台合约终止后表示考虑采取法律行动。",
    textEn: "This Sydney bulletin explains a proposal for school community safety orders. Adults who threaten or abuse teachers or pupils could face restrictions on contact with staff at school, at school events and online. It also covers proposed NSW restrictions on the public display of symbols associated with two banned groups. A Sydney radio presenter said they were considering legal action after their contract was terminated.",
  },
  "abc-news-briefing-2026-03-19": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/news/2026-03-19/abc-news/106472476", sourceLabel: "ABC News · Melbourne · 2026-03-19", language: "en", evidence: "audio-assisted-summary",
    textZh: "维多利亚州简报报道墨尔本北部住宅火灾：两名青少年逃生，一名失去意识的女子由消防人员救出送医。州长否认领导地位受到挑战的报道；末段讨论最新犯罪数据，包括加重入室盗窃下降但仍处高位、零售盗窃增加，以及警方对整体趋势的判断。",
    textEn: "Two teenagers escaped a house fire in Melbourne’s north. Firefighters rescued an unconscious woman, who was taken to hospital. The Victorian premier denied reports of a leadership challenge. The bulletin closes with the latest crime figures and the police assessment of wider trends. Aggravated burglaries fell but remained high, while retail theft rose.",
  },
  "abc-news-briefing-2026-03-20": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/news/2026-03-20/abc-news/106478124", sourceLabel: "ABC News · Brisbane · 2026-03-20", language: "en", evidence: "audio-assisted-summary",
    textZh: "昆士兰简报关注热带气旋横穿约克角后的强降雨、灾损与向北领地移动的风险，报道登陆后强度减弱但应急队伍仍在准备。另两则新闻涉及Gympie以北Bruce公路的严重车祸，以及布里斯班西北部无人受伤的住宅火灾和警方调查。",
    textEn: "This Queensland bulletin reports on heavy rain and damage after a tropical cyclone crossed Cape York, and the risk that it could move towards the Northern Territory. The cyclone weakened after landfall, but emergency crews remained on standby. Other items cover a serious crash on the Bruce Highway north of Gympie and a police investigation into a house fire in Brisbane’s north-west. No one was hurt in the fire.",
  },
  "abc-news-briefing-2026-03-21": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/listen/programs/abc-news-top-stories/abc-news/106482518", sourceLabel: "ABC News Top Stories · 2026-03-21", language: "en", evidence: "audio-assisted-summary",
    textZh: "简报开篇提到，初步预测显示工党有望在南澳连任，并讨论自由党与一国党当时的计票形势。国际报道涉及美国一边表示考虑缩减中东军事行动、一边增派军力，以及战事和油价。末段追忆一位第一民族艺术领袖在广播、节庆与悉尼大型文化活动中的贡献。",
    textEn: "Early projections put Labor on course for re-election in South Australia. The bulletin also looks at the count for the Liberals and One Nation. Overseas, the US said it was considering scaling back military operations in the Middle East even as it sent more forces to the region. Coverage of the fighting and oil prices is followed by a tribute to a First Nations arts leader’s work in broadcasting, festivals and major cultural events in Sydney.",
  },
  "abc-news-briefing-2026-03-22": {
    kind: "programme-summary", sourceUrl: "https://www.abc.net.au/listen/programs/abc-news-top-stories/abc-news/106484142", sourceLabel: "ABC News Top Stories · 2026-03-22", language: "en", evidence: "audio-assisted-summary",
    textZh: "据简报介绍，当时的南澳选举预测显示，一国党有望首次在昆士兰以外的州选举中赢得下议院席位，工党则有望保持多数。国际部分转述沙特方面的导弹与无人机拦截消息，以及阿联酋附近商船遭遇爆炸的报告；末段关注北领地在既有洪灾清理和新一轮洪水风险下请求国防军支援。",
    textEn: "Early projections suggested One Nation could win its first seat in a state lower house outside Queensland, with Labor set to keep its majority in South Australia. The bulletin relays Saudi reports of missile and drone interceptions and separate reports of an explosion near a merchant ship off the UAE. It closes with the Northern Territory’s request for military help as communities clean up after floods and face the risk of further flooding.",
  },
  "nga-wear-and-tear-2026-03-20": {
    kind: "programme-summary", sourceUrl: "https://nga.gov.au/on-demand/wear-tear-blaklash/", sourceLabel: "National Gallery of Australia · 2026-03-20", language: "en", evidence: "publisher-description",
    textZh: "策展人Adam Ford主持，与Blaklash的Amanda Hayman、Troy Casey讨论以Country为中心的设计与文化场所营造。对谈以装置空间ALWAYS remember the rain为现场，涉及Magpie Goose、Aboriginal Art Co等实践，以及如何把第一民族知识带入当代设计，延续文化、联系与反思。",
    textEn: "Curator Adam Ford hosts a conversation with Amanda Hayman and Troy Casey of Blaklash in the installation ALWAYS remember the rain. They discuss what it means to put Country at the centre of design and the creation of cultural spaces. Drawing on the work of Magpie Goose and Aboriginal Art Co, they explore how First Nations knowledge can inform contemporary design, sustain cultural traditions, strengthen ties and invite reflection.",
  },
  "sbs-culture-360-cat-2026-03-22": {
    kind: "programme-summary", sourceUrl: "https://www.sbs.com.au/language/chinese/zh-hant/podcast-episode/culture-360-keeping-a-cat-in-ancient-china-part1/4lxny0dw4", sourceLabel: "SBS 广东话 · 陈玉清 · 2026-03-22", language: "yue", evidence: "publisher-description",
    textZh: "陈玉清从宋代的宠物市场讲到纳猫契，介绍各地用鱼、盐作聘礼，甚至用小轿迎猫的习俗。她还读到黄庭坚和陆游写猫的诗。",
    textEn: "Chan Yuk Ching describes pet markets in the Song dynasty, contracts for adopting cats and regional customs such as offering fish or salt as gifts and carrying a cat home in a small sedan chair. She also shares poems about cats by Huang Tingjian and Lu You.",
  },
  "john-philip-sousa-2026-03-21": {
    audioCues: [
      { start: 0, end: 7.69, zh: "[钢琴独奏。几个重音反复响起，短暂停顿。]", en: "[Solo piano. A short, accented phrase repeats, then pauses.]" },
      { start: 7.69, end: 23.7, zh: "[高音带出轻快的旋律，低音与和弦交替。]", en: "[High notes pick out a brisk tune over alternating bass notes and chords.]" },
      { start: 23.7, end: 39.7, zh: "[同一段旋律再来一遍，以有力的和弦收尾。]", en: "[The melody repeats, closing with emphatic chords.]" },
      { start: 39.7, end: 55.7, zh: "[旋律换了。几个明亮的高音在低音之间跳动。]", en: "[A new tune. Bright high notes skip between low chords.]" },
      { start: 55.7, end: 71.7, zh: "[乐句重复，高音一层层落下。]", en: "[The phrase returns, the high notes stepping down.]" },
      { start: 71.7, end: 87.7, zh: "[旋律转向中低音区，伴奏保持均匀的步点。]", en: "[The tune moves lower. The accompaniment keeps a steady marching pulse.]" },
      { start: 87.7, end: 103.7, zh: "[这一段再次响起，和弦逐渐加重。]", en: "[The passage repeats with stronger accents on the chords.]" },
      { start: 103.7, end: 111.69, zh: "[清亮的高音和低沉的和弦一问一答，稍停。]", en: "[Ringing high notes and low chords trade phrases. A brief pause.]" },
      { start: 111.69, end: 127.7, zh: "[高音引出熟悉的旋律，和弦更密集。]", en: "[High notes lead back into a familiar tune, now with fuller chords.]" },
      { start: 127.7, end: 135.69, zh: "[高低音再次交替，短暂停顿。]", en: "[High and low notes answer each other again, then pause.]" },
      { start: 135.69, end: 149.7, zh: "[旋律再次响起，低音稳稳地向前推进。]", en: "[The tune returns over a steady bass pulse.]" },
      { start: 149.7, end: 152.45, zh: "[几下短促的和弦，最后一个重音落下。]", en: "[Short chords and a final accented note.]" },
    ],
    kind: "sound-description", sourceUrl: "https://commons.wikimedia.org/wiki/File:John_Philip_Sousa_-_Washington_Post_March_(1889).ogg", sourceLabel: "Gnissah · Wikimedia Commons · CC BY-SA 3.0", evidence: "audio-assisted-summary",
    textZh: "约2分33秒的钢琴进行曲。较高的旋律与较低的伴奏交织，节拍清晰，短小的乐句反复推进；没有歌唱或旁白。曲目为苏萨的《华盛顿邮报进行曲》，演奏者为Gnissah。",
    textEn: "Gnissah plays The Washington Post March by Sousa on the piano. The recording lasts about 2 minutes and 33 seconds. A high melody weaves through the lower accompaniment as short phrases repeat over a steady beat. There is no singing or narration.",
  },
  "commons-red-star-terminal-2026-03-22": {
    kind: "sound-description", sourceUrl: "https://commons.wikimedia.org/wiki/File:Paisaje_sonoro_en_la_terminal_de_estrella_roja.wav", sourceLabel: "Luisalvaz · Wikimedia Commons · CC BY-SA 4.0", language: "es", evidence: "audio-assisted-summary",
    textZh: "Luisalvaz于2026年3月14日在墨西哥城Estrella Roja客运站录制的约8分20秒环境声音。远近人声与持续的交通轰鸣交叠，间或有人声较为突出；后段滚动与连续震动声更突出。没有单一讲述者。",
    textEn: "Luisalvaz recorded these sounds at the Estrella Roja bus terminal in Mexico City on 14 March 2026. Over the course of about 8 minutes and 20 seconds, voices near and far mingle with the steady rumble of traffic. Now and then, one voice stands out. Rolling and rattling sounds become more prominent towards the end. There is no single narrator.",
  },
  "commons-de-finalduelle-2026-03-22": {
    audioCues: [
      { start: 0, end: 2.3, zh: "Finalduelle（德语，决赛对决）", en: "Finalduelle (German for “final duels”)" },
    ],
    kind: "spoken-word", language: "de", sourceUrl: "https://commons.wikimedia.org/wiki/File:De-Finalduelle.ogg", sourceLabel: "Jeuwre · Wikimedia Commons · CC BY-SA 4.0", evidence: "file-metadata",
    textZh: "德语发音：Finalduelle（决赛对决，复数）。Jeuwre录制的单个词语，约2.3秒。",
    textEn: "Jeuwre pronounces a single German word, Finalduelle (final duels, plural). The recording lasts about 2.3 seconds.",
  },
  "commons-de-frequenzgang-2026-03-22": {
    audioCues: [
      { start: 0, end: 2.3, zh: "Frequenzgang（德语，频率响应）", en: "Frequenzgang (German for “frequency response”)" },
    ],
    kind: "spoken-word", language: "de", sourceUrl: "https://commons.wikimedia.org/wiki/File:De-Frequenzgang.ogg", sourceLabel: "Jeuwre · Wikimedia Commons · CC BY-SA 4.0", evidence: "file-metadata",
    textZh: "德语发音：Frequenzgang（频率响应）。Jeuwre录制的单个词语，约2.3秒。",
    textEn: "Jeuwre pronounces a single German word, Frequenzgang (frequency response). The recording lasts about 2.3 seconds.",
  },
};

const hprSummaries = [
  ["Ken Fallon介绍如何用Piper将电影SRT字幕转成合成语音，再作为配音轨道与影像一起播放。他从不熟悉外语、阅读字幕容易错过画面的问题出发，说明字幕文件、语音生成与电影音轨之间的转换。", "Ken Fallon explains how reading subtitles can make it easy to miss what’s happening on screen, especially in an unfamiliar language. He shows how to use Piper to convert a film’s SRT subtitles into synthetic speech and play the resulting voice-over in sync with the film."],
  ["Vance介绍fgrep：把搜索词当作固定字符串，而不是正则表达式。他把grep、egrep与fgrep作对照，讨论元字符、可移植的命令脚本，以及不需要复杂表达式时更直接的文本查找。", "Vance introduces fgrep, which treats search terms as fixed strings. He compares it with grep and egrep, explains metacharacters and portable shell scripts, and shows how to find text directly when there’s no need for regular expressions."],
  ["Shane（StrandedOutput）分享播客和口述录音经验：需要什么硬件、如何对着话筒说话、怎样选择开源录音与编辑工具，以及如何让声音清楚、贴近且有存在感。内容也涉及有声书、旁白与影像中的口述音轨。", "Shane (StrandedOutput) shares tips on recording podcasts and spoken word. He discusses the equipment you need, how to speak into a microphone, which open-source tools to use for recording and editing, and how to make a voice sound clear and close. He also covers audiobooks, narration and voice-overs for film."],
  ["Dave Hingley在户外用手机录音，背景带有风噪。他谈到参观剑桥计算机历史博物馆的经历，并介绍一项鼓励女性进入数字与游戏领域的活动。", "Dave Hingley records on his phone outdoors, with the wind audible in the background. He recalls visiting a museum of computing history in Cambridge and introduces an event encouraging women to pursue careers in digital technology and gaming."],
  ["Ahuka继续回顾William Hartnell饰演的第一任《神秘博士》，本集收束这一阶段。他从The Celestial Toymaker等故事谈起，描述角色必须遵循规则、完成游戏和谜题才能脱身的情节，再讨论早期连续剧与角色的延续。", "Ahuka wraps up his look at William Hartnell as the First Doctor in Doctor Who. In stories such as The Celestial Toymaker, the characters must follow a set of rules, play games and solve puzzles to escape. He then considers the early serials and how the character lived on."],
];
for (let index = 0; index < hprSummaries.length; index++) {
  const episode = 4596 + index;
  MEDIA_ALTERNATIVES[`hpr${episode}-2026-03-${16 + index}`] = {
    kind: "transcript", language: "en", sourceUrl: `https://hackerpublicradio.org/eps/hpr${episode}/index.html`, sourceLabel: `Hacker Public Radio · ${episode} · CC BY-SA 4.0`, evidence: "source-transcript",
    transcriptUrl: `/accessibility/transcripts/hpr${episode}.txt`, subtitlesUrl: `/accessibility/transcripts/hpr${episode}.srt`,
    localizedAssets: {
      en: { transcriptUrl: `/accessibility/transcripts/hpr${episode}.txt`, subtitlesUrl: `/accessibility/transcripts/hpr${episode}.srt` },
      zh: { transcriptUrl: `/accessibility/transcripts/hpr${episode}.zh.txt`, subtitlesUrl: `/accessibility/transcripts/hpr${episode}.zh.srt` },
    },
    textZh: hprSummaries[index][0], textEn: hprSummaries[index][1],
  };
}

// A publisher's summary and our timed, audio-derived subtitles are distinct assets.
// Only list recordings whose two synchronized files ship with this release.
const broadcastCaptions = new Set([
  "abc-news-briefing-2026-03-16",
  "abc-news-briefing-2026-03-17",
  "abc-news-briefing-2026-03-18",
  "abc-news-briefing-2026-03-19",
  "abc-news-briefing-2026-03-20",
  "abc-news-briefing-2026-03-21",
  "abc-news-briefing-2026-03-22",
  "acb-braille-community-2026-03-19",
  "bannatie-315-openclaw-2026-03-17",
  "daxiaoma-su7-2026-03-20",
  "nanhai-equinox-fish-2026-03-20",
  "radio-nuevo-mundo-2026-03-20",
  "rfi-african-perspectives-2026-03-17",
  "rnz-polyfest-2026-03-21",
  "sbs-culture-360-cat-2026-03-22",
  "sbs-for-the-culture-2026-03-19",
  "shengdong-ai-fatigue-2026-03-16",
  "shengdong-blue-bottle-2026-03-18",
  "shengdong-shanghai-f1-2026-03-17",
  "storyfm-floating-life-2026-03-19",
  "wantok-pacific-2026-03-19",
  "weknownothing-spring-2026-03-17",
  "zhankai-spring-mindset-2026-03-20",
]);

export function audioCaptionSource(id: string): AudioCaptionSource | undefined {
  const item = MEDIA_ALTERNATIVES[id];
  if (!item || item.kind === "event-preview") return;
  if (broadcastCaptions.has(id)) {
    const path = `/accessibility/transcripts/${id}`;
    return { kind: "files", zh: path + ".zh.srt", en: path + ".en.srt", automatic: true };
  }
  if (item.audioCues?.length) return { kind: "inline", cues: item.audioCues };
  const zh = item.localizedAssets?.zh?.subtitlesUrl;
  const en = item.localizedAssets?.en?.subtitlesUrl;
  if (zh && en && zh !== en) return { kind: "files", zh, en };
}
