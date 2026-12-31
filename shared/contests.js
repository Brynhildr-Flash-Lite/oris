/* ================================================================
 * contests.js — 竞赛（征文）登记表 + 纯函数（辞渊计划，共享模块）
 *
 * 用它的页面：
 *   · /tools/contests.html —— 征文总览（卡片列表：阶段 / 倒计时 / 摘要 / 前几篇作品）
 *   · /contest.html        —— 竞赛明细（单场：赛程节点 / 导语 / 规则 / 奖项设置 / 全部参赛作品）
 * **维护入口只有本文件的 CONTESTS_CONFIG**：新增一场竞赛＝往数组里加一个对象，两个页面同时生效。
 * 本模块只放**数据与纯函数**（不碰 DOM、不发请求），页面与离线核对脚本都能直接 import。
 * ================================================================ */
/* 「竞赛页本身」= 带「竞赛」或「活动」标签的页面——这两个标签本身就构成排除理由。
 * 「中心」与判定无关，不参与（万一有带「中心」的参赛作品也不会被误伤）。
 * 本站 7 个竞赛页：6 个带「竞赛」，2024 那场（/queenmaker-event）带「活动」；
 * 参赛作品（/vive-la-reine、/rpc-cn-017、/rpc-cn-074、/rpc-cn-021、/rpc-cn-621）
 * 这两个标签一个都不带，所以排除它们既盖住 7 个竞赛页、又不碰任何作品。 */
export const HUB_MARKS = ["竞赛", "活动"];
// 配置预设排序（spec：rating:desc + rating_votes:desc 或 created_at:desc）
export const SORTS = {
  rating: ["rating:desc", "rating_votes:desc"],
  date: ["created_at:desc"],
};
/* ---------- 竞赛配置----------
 * 字段：id / name / start / end / tags / summary
 *       + 可选 summaryItalic / sort / accent / image / imagePos / tint
 *       + 可选 detail（**竞赛明细页 /contest.html 的内容**：submitOpen / submitClose /
 *         voteClose 三个赛程节点——写 `YYYY-MM-DD HH:MM`（**北京时间**；分钟为 59 的
 *         自动补成 59 秒，即23:59）或只写 `YYYY-MM-DD`（只到日）、
 *         theme 主题、type 投稿类型（**用标签名那套词**：故事 / RPC / 文档 / 艺作——
 *         别自造「项目」「项目文档」「图像作品」这类说法）、intro 竞赛导语、
 *         introItalic 导语是否斜体（引文）、rules[] 竞赛规则、
 *         **prizes[] 奖项设置**（奖品 / 奖金 / 成就奖项 / 获胜线，逐条原文）、
 *         **prizes[] 里的表格行用 ` | ` 分隔单元格**（明细页会按「标签 + 内容」的行渲染，
 *         别把表格行原样塞成一句散文）；**awards[] 只放站上明确颁奖的条目**——有名次就写名次，
 *         **没有名次但有奖项名（成就奖/特别奖之类）也照收**。
 *         名次列是定宽的，缺名次时留空即可。
 *         **awards[] 获奖作品**（获奖名单，每项 { place 名次（没有名次的奖项留空）, title 作品名, authors[] 作者,
 *         rating 星级, votes 评分次数 }）、notes[] 其他细则。
 *         **prizes是「奖什么」，awards是「谁得了奖」——
 *         站上把奖品清单写在奖项设置里、把名次写在名次奖项里，抄录时也要各归各位。
 *         detail 整块可缺；缺哪段，明细页就隐藏哪段。
 *         **精度分工**：总览页卡片只用上面的 start / end（**只到日**，够用就好）；
 *         明细页的赛程节点用 detail 里的三个时间戳（**精确到分钟**，截止时刻取到秒）。
 * 可选视觉字段（没有就退回默认样式，缺一项不影响其它项）：
 *   accent  卡片描边色 + 底图滤镜色，取**该竞赛版式的题头色**（#rrggbb）
 *   image   悬浮底图：本地文件放 /assets/contests/，文件名建议与竞赛页 slug 同名
 *   imagePos 可选，底图竖直对齐 top（默认）/ center / bottom——题头主体在图片下半部时用
 *           bottom（水印、山脊这类横构图常见）；水平一律贴右，与左上渐隐的方向配套
 *   tint    可选，底图滤镜色，默认同 accent
 * 新增一场竞赛时：配色 / 题图与压缩字段照同文件既有条目补齐。
 * 空数组 = 空态：本页不发送任何查询、不启动倒计时；页面空态里有可照抄的注释示例。
 * **不得编造真实竞赛信息**：名称 / 起止时间 / 标签一律以站内竞赛页为准。
 * start / end 同时留空 = 常驻（无倒计时）；只填其一按常驻处理并在页面顶部提示。 */
export const CONTESTS_CONFIG = [
/* 来源：站内归档页 /contest-archive-cn（清单与起止时间）+ 逐个竞赛页正文（作品标签）。归档页把 2019 年秋季征文记作「延期举行」，起止时间改用竞赛页上的实际投稿 / 计票日期；排序一律用默认 rating（评分降序 + 评分人数降序）——竞赛按星级排名，不需要逐条写 sort。 */
  {
    id: "2026akicon",                                    // 竞赛页 /2026akicon
    name: "「时刻」竞赛",
    start: "2026-09-10",
    end: "2027-02-25",
    accent: "#8a7430",   // 版式「幻世」(/theme:zawarudo)：题头金，也是该版式 --basic-border 的颜色
    image: "/assets/contests/2026akicon.jpg",
    tags: ["2026时刻竞赛"],
    detail: {
      submitOpen: "2026-09-10 00:00",
      submitClose: "2027-02-10 23:59",
      voteClose: "2027-02-25 23:59",
      theme: "时刻",
      type: "故事 / RPC / 文档",
      intro: "时刻存在于我们每个人的人生中，它有时是流动的，有时又是凝滞的。它在人们口中往往是伟大的，在人们身上又是平凡的。有些对我们来说可能是久远的，有些却又是此时此刻正在发生的……总之，「时刻」竞赛已经拉开了帷幕，等待着各位写手的到来，无论如何：创作你所铭记的，铭记你所创作的。",
      introItalic: false,
      rules: [
        "本次竞赛允许以“故事”、“RPC”或“文档”投稿，且必须围绕「时刻」这个主题来展开你的文本。",
        "导语及题图仅作为启发思考以及装饰作用，不代表主办方的任何限制创作的意见，请参赛选手自由发挥。",
        "参赛文章在发布的半小时内需添加「2026时刻竞赛」的标签。",
        "竞赛期间参赛文章禁止使用任何HTML以及javascript，且禁止任何改变管理局基本版式以及其他非正文区域元素的class之CSS。如果你不确定这是什么意思，请在应用CSS前询问技术人员。",
        "为本竞赛而创建的幻世版式不受此限制，但仍不允许自行对上一条所述区域做出额外修改。",
        "参赛文章内的主要使用语言必须为中文，可使用文言文、诗歌等形式自由创作。",
        "公平起见，在竞赛结束计票前，禁止在其他wiki页面上链接你的投稿。（意思是不要另外写 / 编辑一篇文档链接到你的参赛文章，这是犯规的。作者页不受此限制。）",
        "参赛文章不得自删重投。",
        "在竞赛的进行时间内，参赛文章中不得包含外部链接。",
        "竞赛截稿后、投票阶段结束前，禁止对参赛文章进行纠错以外的修改。",
        "参赛者可以发布的作品数量不限，但每一名作者在竞赛之中仅能以一篇参赛文章作为评奖作品。",
        "为保证比赛评奖公正，如遇任何有违上述原则的情形，评选方法将以站务裁定为准，通过赛后更改作者信息等方法绕过此规则同样会被判违规。",
        "若是合著，则仅页面创建者作为奖项获得者。合著作者须自行商讨分配事宜。",
        "在计票结束后，分数未达到合格线和投票人数未达到最低值（6人）的参赛文章不参与评奖。",
        "评奖顺序首先按照分数排列，分数相同时，则投票人数更多的一方顺序更高。",
      ],
      prizes: [
        "本次竞赛设冠亚季军奖励各一名，按照评奖顺序排列名次颁奖，奖品将在计票截止并公布排名后发放。",
        "冠军 | Nintendo Switch Lite动森限定版（绿松石色） 破解机",
        "亚军 | SwissEye射击护目镜，纳丽德P80手电筒",
        "季军 | PaperBlanks笔记本宝匣礼盒",
        "本次竞赛另有若干成就奖项，分数达到合格线、投票人数超过6人的作品可在达成特定成就要求后获得成就。在达成成就且计票截止后可联系赞助人领取奖励。",
        "落烬成牢 | 文中出现主角一直被某一时刻困扰导致停滞不前，直到故事结尾仍然没有摆脱对此时刻的记忆。 | 《烟火》与《三伏》",
        "最光辉者 | 文中出现一个如国家，社会组织， 文明等群体的光辉时刻相关的内容。 | Sid Meier's Civilization VI",
        "一刻永恒 | 文中出现一对生死与共的组合，且到文章结尾时仍保持共事关系。 | 银制戒指",
        "不响之枪 | 文中出现一个不可靠的叙述者，且成功带偏了某个角色的行为。 | 锈湖：Servant of the Lake",
        "奥德赛 | 文中主角经历一段十分漫长的旅程，并不少于560公里。 | Vianasa's“诸神的黄昏”系列酒杯",
        "此次竞赛允许赞助，如有意愿请通过QQ、站内信或Discord联系主办人Parismay_Mochi或站长Brynhildr Juliansk。",
      ],
      awards: [
      ],
      notes: [
        "有意参赛的作者在主题公布后可即刻着手进行写作，投稿期有充足的空间。",
        "对于参赛文章的宣传不做限制，但禁止于讨论区洗版。",
        "如在竞赛中有任何不正当竞争行为，经主办方查实后将被剥夺其参赛资格，并采取警告、取消成员资格等措施。如在竞赛结束后，获奖者被举报以不正当竞争手段获奖，或者有其他违反规则之行为，并且经主办方查实的，主办方也有权撤销其参赛资格及所获奖项并采取措施，在其排名之后的参赛者将对奖项进行递补。",
        "在竞赛期内因其他原因受到网站纪律处理的参赛者也将同样被一并取消参赛资格及所获奖项。",
        "若对于以上竞赛规则有细节问题需要解答，可联系主办方以取得进一步信息。",
        "如果有其他的规则变动，将于此即时更新，规则解释权归主办方所有。",
      ],
    },
    summary: "时刻存在于我们每个人的人生中，它有时是流动的，有时又是凝滞的。它在人们口中往往是伟大的，在人们身上又是平凡的。有些对我们来说可能是久远的，有些却又是此时此刻正在发生的……",
  },
  {
    id: "halloween-contest-2025",                        // 竞赛页 /halloween-contest-2025
    name: "2025万圣节竞赛",
    start: "2025-10-31",
    end: "2025-11-20",
    accent: "#e47412",   // 版式「孤独漫步」(/theme:lonely-halloween)：题头紫 #36013f 过暗，取其链接橙
    tags: ["2025万圣节竞赛"],
    detail: {
      submitOpen: "2025-10-31 12:00",
      submitClose: "2025-11-13 23:59",
      voteClose: "2025-11-20 23:59",
      theme: "万圣节",
      type: "故事 / RPC / 文档",
      intro: "假面在我们的文明下悄然生长，网络又模糊了现实的边界。化妆的狂欢催生了戏剧，亡灵的记忆滋养了祭典，奇幻的妄想构建了蒂姆·波顿的梦境。睡谷的传说已在篝火旁代代相传，管理局的大楼彻夜灯火通明，不知名的糖果散发着诱人的危险，当午夜的钟声敲响之际，所有化装游行的队伍都将转向那片月光照耀的南瓜田中……欢迎来到万圣节创作竞赛。装点好屋子，记得准备糖果，别忘了南瓜灯……出发吧，去书写属于万圣节的故事。",
      introItalic: false,
      rules: [
        "本次竞赛允许以“故事”、“RPC”或“文档”投稿，且必须与「万圣节」有关。",
        "导语仅作为启发思考以及装饰作用，不代表主办方的任何限制创作的意见，请参赛选手自由发挥。",
        "参赛文章在发布的半小时内需添加「2025万圣节竞赛」的标签。",
        "参赛文章内的主要使用语言必须为中文，可使用文言文、诗歌等形式自由创作。",
        "公平起见，在竞赛结束计票前，禁止在其他wiki页面上链接你的投稿。（意思是不要另外写 / 编辑一篇文档链接到你的参赛文章，这是犯规的。作者页不受此限制。）",
        "参赛文章不得自删重投。",
        "在竞赛的进行时间内，参赛文章中不得包含外部链接。",
        "竞赛截稿后、投票阶段结束前，禁止对参赛文章进行纠错以外的修改。",
        "参赛文章可以使用此前已存在的草稿，只要它们从未被正式发布。",
        "参赛者可以发布的作品数量不限，但每一名作者在竞赛之中仅能以一篇参赛文章作为评奖作品。",
        "为保证比赛评奖公正，如遇任何有违上述原则的情形，评选方法将以站务裁定为准，通过赛后更改作者信息等方法绕过此规则同样会被判违规。",
        "若是合著，则仅页面创建者作为奖项获得者。合著作者须自行商讨分配事宜。",
        "在计票结束后，分数未达到合格线和投票人数未达到最低值（6人）的参赛文章不参与评奖。",
        "评奖顺序首先按照分数排列，分数相同时，则投票人数更多的一方顺序更高。",
      ],
      prizes: [
        "本次竞赛设冠军奖励一名，奖品将在计票截止并公布排名后发放。",
        "冠军 | Steam游戏《恐怖的世界》",
        "若奖品是获奖者已有的，获奖者也可以选择将其替换为价格近似 / 等价的其他物品。",
        "本次竞赛另有若干成就奖项，分数达到合格线、投票人数超过6人的作品可在达成特定成就要求后获得成就。在达成成就且计票截止后可联系赞助人领取奖励。",
        "不给糖就捣蛋 | 合格参赛文。 | 蜘蛛幽灵挂件",
      ],
      awards: [
      ],
      notes: [
        "有意参赛的作者在主题公布后可即刻着手进行写作，不建议在正式投稿阶段赶稿。",
        "对于参赛文章的宣传不做限制，但禁止于讨论区洗版。",
        "如在竞赛中有任何不正当竞争行为，经主办方查实后将被剥夺其参赛资格，并采取警告、取消成员资格等措施。如在竞赛结束后，获奖者被举报以不正当竞争手段获奖，或者有其他违反规则之行为，并且经主办方查实的，主办方也有权撤销其参赛资格及所获奖项并采取措施，在其排名之后的参赛者将对奖项进行递补。",
        "在竞赛期内因其他原因受到网站纪律处理的参赛者也将同样被一并取消参赛资格及所获奖项。",
        "若对于以上竞赛规则有细节问题需要解答，可联系主办方以取得进一步信息。",
        "如果有其他的规则变动，将于此即时更新，规则解释权归主办方所有。",
      ],
    },
    summary: "管理局的大楼彻夜灯火通明，不知名的糖果散发着诱人的危险，当午夜的钟声敲响之际，所有化装游行的队伍都将转向那片月光照耀的南瓜田中……",
  },
  {
    id: "return-to-pasta-creepy-contest",                // 竞赛页 /return-to-pasta-creepy-contest
    name: "「重返蠕行意面」竞赛",
    start: "2025-08-07",
    end: "2025-10-21",
    accent: "#b22222",   // 版式「恍惚旧日」(/theme:hot-pixel)：题头底色 #522522 过暗，取其主文字色
    image: "/assets/contests/return-to-pasta-creepy-contest.jpg",
    tags: ["2025重返蠕行意面竞赛"],
    detail: {
      submitOpen: "2025-08-07 00:00",
      submitClose: "2025-10-07 23:59",
      voteClose: "2025-10-21 23:59",
      theme: "恐怖 / CreepyPasta",
      type: "故事 / RPC / 文档",
      intro: "恐怖在我们的岁月中阴魂不散，摧毁又塑造着我们的文明。风雨雷电的恐怖诞生了神话，无常荒诞的恐怖诞生了哲学，不可名状的恐怖诞生了洛夫克拉夫特的宇宙。厄舍府已成一片残垣断壁，奥特兰托城堡摇摇欲坠，亮瀑镇的湖面下暗流涌动，雷雨交加之际，眺望酒店缓缓敞开大门，迎接着远道而来的新的恐怖作家……欢迎来到“重返蠕行意面”竞赛。今夜，创作你所恐惧的，恐惧你所创作的。",
      introItalic: false,
      rules: [
        "本次竞赛允许以“故事”、“RPC”或“文档”投稿，且必须围绕「恐怖」或「CreepyPasta」进行。",
        "导语及题图仅作为启发思考以及装饰作用，不代表主办方的任何限制创作的意见，请参赛选手自由发挥。",
        "参赛文章正文及其迭代、掩藏页、子页面内的字符数合计不得超过5500 。",
        "统计时，主办方将从“页面源代码”功能呈现的文本中计算字符数。单个汉字或全角符号算作1 字符，注意在计算时不要因为统计方式不同导致出现错误的结果。",
        "参赛文章在发布的半小时内需添加「2025重返蠕行意面竞赛」的标签。",
        "竞赛期间参赛文章禁止使用任何HTML以及javascript，且禁止任何改变管理局基本版式以及其他非正文区域元素的class之CSS。如果你不确定这是什么意思，请在应用CSS前询问技术人员。",
        "为本竞赛而创建的恍惚旧日版式不受此限制，但仍不允许自行对上一条所述区域做出额外修改。",
        "参赛文章内的主要使用语言必须为中文，可使用文言文、诗歌等形式自由创作。",
        "公平起见，在竞赛结束计票前，禁止在其他wiki页面上链接你的投稿。（意思是不要另外写 / 编辑一篇文档链接到你的参赛文章，这是犯规的。作者页不受此限制。）",
        "参赛文章不得自删重投。",
        "在竞赛的进行时间内，参赛文章中不得包含外部链接。",
        "竞赛截稿后、投票阶段结束前，禁止对参赛文章进行纠错以外的修改。",
        "参赛者可以发布的作品数量不限，但每一名作者在竞赛之中仅能以一篇参赛文章作为评奖作品。",
        "为保证比赛评奖公正，如遇任何有违上述原则的情形，评选方法将以站务裁定为准，通过赛后更改作者信息等方法绕过此规则同样会被判违规。",
        "若是合著，则仅页面创建者作为奖项获得者。合著作者须自行商讨分配事宜。",
        "在计票结束后，分数未达到合格线和投票人数未达到最低值（6人）的参赛文章不参与评奖。",
        "评奖顺序首先按照分数排列，分数相同时，则投票人数更多的一方顺序更高。",
      ],
      prizes: [
        "本次竞赛设冠亚季军奖励各一名，按照评奖顺序排列名次颁奖，奖品将在计票截止并公布排名后发放。",
        "冠军 | Steam游戏《密教模拟器》、《无光之海》和《无光之空》",
        "亚军 | 黄衣之王雕像骰塔",
        "季军 | 《克苏鲁神话》1-4四册套装",
        "若奖品是获奖者已有的，获奖者也可以选择将其替换为价格近似 / 等价的其他物品。",
        "本次竞赛另有若干成就奖项，分数达到合格线、投票人数超过6人的作品可在达成特定成就要求后获得成就。在达成成就且计票截止后可联系赞助人领取奖励。",
        "不再孤独 | 文中出现主角被某一鬼怪或人物缠身的情节，且到结尾时未能解决。 | 《漫长的告别》",
        "长而无物 | 字符数合计不得少于4000字，且文中不得出现伴侣动物或邮政业元素。 | 鲨叉公仔挂件",
        "短而有猫 | 字符数合计不得超过2000字，且文中必须出现至少一只猫。 | 黑檀木黑猫项链",
        "旱涝保收 | 评分最低的参赛文章。 | 20元内Steam游戏",
        "一无是处 | 未在本次竞赛中取得任何成就，且并非竞赛前三名之外的评分最高者。 | 《人类一败涂地》",
        "此次竞赛允许赞助，如有意愿请通过QQ、站内信或Discord联系Brynhildr Juliansk。",
      ],
      awards: [
        { place: "冠军", title: "她心之烬", authors: ["Parismay_Mochi", "Paradise Lasting"], rating: "4.6星", votes: "12次评分" },
        { place: "并列亚军", title: "互联网传说背后不怎么黑暗的阴谋", authors: ["zenghanliang"], rating: "4.3星", votes: "10次评分" },
        { place: "并列亚军", title: "失传媒体：黑暗漫游", authors: ["ZENZENZEN"], rating: "4.3星", votes: "10次评分" },
        { place: "赞助成就奖项：不再孤独", title: "她心之烬", authors: [], rating: "", votes: "" },
        { place: "赞助成就奖项：长而无物", title: "她心之烬、幻觉二人组、互联网传说背后不怎么黑暗的阴谋、RPC-CN-092", authors: [], rating: "", votes: "" },
        { place: "赞助成就奖项：短而有猫", title: "我从这世上的河边经过，所要留下的痕迹", authors: [], rating: "", votes: "" },
        { place: "赞助成就奖项：旱涝保收", title: "收件箱", authors: [], rating: "", votes: "" },
        { place: "赞助成就奖项：一无是处", title: "墙", authors: [], rating: "", votes: "" },
      ],
      notes: [
        "有意参赛的作者在主题公布后可即刻着手进行写作，不建议在正式投稿阶段赶稿。",
        "对于参赛文章的宣传不做限制，但禁止于讨论区洗版。",
        "如在竞赛中有任何不正当竞争行为，经主办方查实后将被剥夺其参赛资格，并采取警告、取消成员资格等措施。如在竞赛结束后，获奖者被举报以不正当竞争手段获奖，或者有其他违反规则之行为，并且经主办方查实的，主办方也有权撤销其参赛资格及所获奖项并采取措施，在其排名之后的参赛者将对奖项进行递补。",
        "若对于以上竞赛规则有细节问题需要解答，可联系主办方以取得进一步信息。",
        "如果有其他的规则变动，将于此即时更新，规则解释权归主办方所有。",
      ],
    },
    summary: "萧瑟的街道，死寂的河流，还有刺眼的空洞骄阳。「重返蠕行意面」竞赛已经开幕，用你的灵感为这夏日增添一道冰冷的阴影，描绘出属于此刻的昏黄遐想。",
  },
  {
    id: "queenmaker-event",                              // 竞赛页 /queenmaker-event
    name: "2024年新年征文竞赛「拥女王者」",
    start: "2024-02-19",
    end: "2024-10-27",
    accent: "#6441A4",   // 版式内联在本页源码里：<style> 的 :root 里 --primary-text-color / --link-color / --nav-hover-background 都是它
    image: "/assets/contests/queenmaker-event.png",   // 底图同样来自那份内联样式：:root 的 --header-background（喜马拉雅题头图，原图 362x167，小图原样用）
    imagePos: "bottom",  // 该图上半是夜空、山脊在下半，贴顶只会看到夜色 → 贴底取山脊

    tags: ["2024中文新年竞赛"],
    detail: {
      submitOpen: "2024-02-19 00:00",
      submitClose: "2024-10-13 23:59",
      voteClose: "2024-10-27 23:59",
      theme: "拥女王者",
      type: "故事 / RPC / 文档",
      intro: "管理局每四年进行一届选举，在2024年初的RPC管理局全球督察轮换中，长期执掌管理局亚洲指挥部权柄的原GD-ASIA“羽翼”以1:2票落败于中华-喜马拉雅行动区伦理审查厅监督“獬豸”，令后者当选为新任GD-ASIA，并于2月10日宣誓就职。獬豸异军突起并成功当选的消息在亚洲指挥部管辖境内诡异地没有激起任何公开讨论的声浪。不明就里的人们猜测着她获得中华-喜马拉雅行动区地域总监青睐的原因，关于如何拿到关键选票的各种阴谋论更是层出不穷。与此同时，各方或明面或暗中的势力则在观望——观望着这位亚洲指挥部新任女皇的登基。",
      introItalic: false,
      rules: [
        "本次主题为“拥女王者”。参赛作品中必须体现出亚洲指挥部，特别是中华-喜马拉雅行动区内不同派系的斗争以及如何成功使獬豸当选新任GD-ASIA。",
        "体裁不限，可以以故事、项目及文档形式写作，但必须与主题有关。",
        "允许合著，您可以将合作作者列入评论区。但仅有第一作者能够作为奖项获得者。",
        "本次竞赛投稿不需要遵守草稿规则即可直接发布页面。",
        "请各位参赛者在参赛文档的tag栏内打上“2024中文新年竞赛”标签，否则读者无法在此竞赛中心页看到您的页面，该页面也将不被视为参赛投稿。",
        "竞赛结束前禁止在其他wiki页面上链接您的投稿。也就是说，除本页面外，参赛页面于竞赛期间不得拥有任何反向链接。",
        "禁止非大量改稿性质的自删重投，须知在删除后您的分数并不会被保留，如有需要请在原文中或在沙盒中修改。",
      ],
      prizes: [
        "本次竞赛奖项按照评分规则排序。",
        "仅设冠军奖项与隐藏奖项若干。",
        "冠军奖项为以下四种自选其一：",
        "博德之门3",
        "脑叶公司+废墟图书馆",
        "无光之海+密教模拟器",
        "240元奖金",
        "奖品将在计票截止并公布排名后发放。",
      ],
      awards: [
        { place: "冠军", title: "Vive la Reine!", authors: ["Brynhildr Juliansk"], rating: "4.7星", votes: "" },
      ],
      notes: [
        "参赛作品的评定将先以合格线决定是否入围，满足本次竞赛要求合格分数（6人评价且总分超过3.2分）的页面将根据所获的分数及评分人数做综合评定。请谨慎评分。",
        "鉴于RPC管理局所特有的五星评分制，为避免平分情况，最终排序方式将相对复杂化。",
        "参赛作品首先以具体得分（即平均分数）降序排列；",
        "在得分相等的作品间将以方差升序排列作为排序方式。",
        "因目前评分模组尚无办法取消评分，故得到参赛作者自我评分的作品必须更改为1星评分，或直接取消该页面的参赛资格。",
        "集体恶意低分一经查实将被公示，并将取消参与恶意评分的作者参赛资格。",
        "竞赛计分结束后，未能达到本次竞赛要求合格分数的页面将被取消竞赛标签。",
        "对于参赛文档的宣传不做限制，但禁止于讨论区洗板。",
        "参赛者如有任何不正当竞争行为（通过不正当手段拉票及抄袭等行径），经站务组查实后将被剥夺其参赛资格。也请积极举报此类行为。",
        "参与本竞赛的文档与本站其他条目的删除规则相同：若处于删除线下（2.7分及以下）、且未能在删除宣告48小时内宣布重写即会遭删除。",
        "参赛者可以发布的作品数量不限，但为增加获奖人数起见，同一名作者在征文竞赛之中能获得一次奖项。因此如果同一作者多个页面入围前三名，作者应当指定其中一篇为获奖作品并放弃其余奖项。",
        "如对于以上竞赛规则有细节问题需要解答，可以通过站内信或通过QQ联系站务以取得进一步信息。",
      ],
    },
    summaryItalic: true,   // 站务指定：这一条按引文排斜体
    summary: "……应当同时效法狐狸与狮子。因为狮子不能防止自己避免落入陷阱，而狐狸不能保护自己抵御豺狼。",
  },
  {
    id: "autumn-contest-2019",                           // 竞赛页 /autumn-contest-2019
    name: "2019年秋季征文竞赛「狼人杀」",
    start: "2019-11-14",
    end: "2020-01-23",
    tags: ["2019中文秋季竞赛"],
    detail: {
      submitOpen: "2019-11-14 00:00",
      submitClose: "2020-01-13 23:59",
      voteClose: "2020-01-23 23:59",
      theme: "狼人杀",
      type: "RPC / 故事",
      intro: "本次的竞赛主题为“狼人杀”，该词源于一款考验玩家的分析判断及表述能力的TRPG游戏。在游戏中玩家必须不断揣测身处相同或不同阵营的其他玩家的行为与发言，并对其作出相应的对策以取得最后的胜利。在RPC管理局的故事里也存在着不同的阵营或立场。在人物的交集之间是否也会出现类似于“狼人杀”游戏中的互相试探与猜疑呢？",
      introItalic: false,
      rules: [
        "本次主题为“狼人杀”。参赛作品中必须体现出出场角色间的互相猜疑与证实猜疑的过程。作品内应留有足够线索供读者推测真相。",
        "体裁不限，项目文档或故事皆可，但不建议使用搞笑项目文档即J文档。",
        "允许合著，您可以将合作作者列入评论区。但仅有第一作者能够作为奖项获得者。",
        "本次竞赛投稿不需要遵守草稿规则即可直接发布页面。",
        "请各位参赛者在参赛文档的tag栏内打上“2019中文秋季竞赛”标签，否则读者无法在此竞赛中心页看到您的页面，该页面也将不被视为参赛投稿。",
        "内容为RPC项目的投稿需以“rpc-cn-xxx(数字)-用户名”作为网址（例如：Von Pincier可以以\"rpc-cn-722-von-pincier”为投稿地址）。竞赛结束后参赛项目文档将由参赛者自行决定分配一个RPC-CN收容物编号。",
        "竞赛结束前禁止在其他wiki页面上链接您的投稿。也就是说，除本页面外，参赛页面于竞赛期间不得拥有任何反向链接。",
        "禁止非大量改稿性质的自删重投，须知在删除后您的分数并不会被保留，如有需要请在原文中或在沙盒中修改。",
      ],
      prizes: [
        "在合格参赛人数大于等于6人时，将按照前述排序方式确定排名并为前三名赠与下述奖项。",
        "第一名奖项：洛夫克拉夫特全集精装本《死灵之书》",
        "第二名奖项：Steam平台《奇异人生》全章节(Life is Strange Complete Season)",
        "第三名奖项：一套TRPG跑团骰子，带收纳袋",
        "在合格参赛人数小于6人时，仅为第一名提供《Life is Strange》作为奖品。",
        "由DHLMMM赞助，满足本次竞赛要求合格分数但未获奖的作者将得到SteamCDK。",
        "由GalaxyDevil赞助，本次竞赛中得分最高的项目文档的作者将获得死亡搁浅PS4典藏版。",
      ],
      awards: [
      ],
      notes: [
        "参赛作品的评定将先以合格线决定是否入围，满足本次竞赛要求合格分数（6人评价且总分超过3.2分）的页面将根据所获的分数及评分人数做综合评定。请谨慎评分。",
        "鉴于RPC管理局所特有的五星评分制，为避免平分情况，最终排序方式将相对复杂化。",
        "参赛作品首先以具体得分（即平均分数）降序排列；",
        "在得分相等的作品间将以方差升序排列作为排序方式。",
        "因目前评分模组尚无办法取消评分，故得到参赛作者自我评分的作品必须更改为1星评分，或直接取消该页面的参赛资格。",
        "集体恶意低分一经查实将被公示，并将取消参与恶意评分的作者参赛资格。",
        "竞赛计分结束后，未能达到本次竞赛要求合格分数的页面将被取消竞赛标签。",
        "对于参赛文档的宣传不做限制，但禁止于讨论区洗板。",
        "参赛者如有任何不正当竞争行为（通过不正当手段拉票及抄袭等行径），经站务组查实后将被剥夺其参赛资格。也请积极举报此类行为。",
        "参与本竞赛的文档与本站其他条目的删除规则相同：若处于删除线下（2.7分及以下）、且未能在删除宣告48小时内宣布重写即会遭删除。",
        "参赛者可以发布的作品数量不限，但为增加获奖人数起见，同一名作者在征文竞赛之中能获得一次奖项。因此如果同一作者多个页面入围前三名，作者应当指定其中一篇为获奖作品并放弃其余奖项。",
        "如对于以上竞赛规则有细节问题需要解答，可以通过站内信或通过QQ联系站务以取得进一步信息。",
      ],
    },
    summary: "本次的竞赛主题为“狼人杀”，该词源于一款考验玩家的分析判断及表述能力的TRPG游戏。在游戏中玩家必须不断揣测身处相同或不同阵营的其他玩家的行为与发言，并对其作出相应的对策以取得最后的胜利。",
  },
  {
    id: "2019-contest-1",                                // 竞赛页 /2019-contest-1
    name: "2019年拓荒竞赛",
    start: "2019-03-04",
    end: "2019-04-21",
    tags: ["拓荒竞赛"],
    detail: {
      submitOpen: "2019-03-04 22:00:00",
      submitClose: "2019-04-11 01:59:59",
      voteClose: "2019-04-21 19:59:59",
      theme: "无主题",
      type: "RPC / 故事",
      intro: "欢迎来到管理局“2019年拓荒竞赛”页面，本竞赛由人力资源科支持。我们将开展一项作品征集竞赛！竞赛没有主题。没有主题的意思是，竞赛没有任何主题，并不是说竞赛的主题是“无主题”。",
      introItalic: false,
      rules: [
        "等到提交日期开始的时候再上传你的页面！",
        "所有人都可以参加！前提是你必须成为RPC管理局中国的会员。",
        "你必须给你的作品打上“拓荒竞赛”标签，否则不算参赛。",
        "你可以通过任何方式寻求草稿的意见，不仅限于RPC管理局的论坛。",
        "发表过后你依旧可以像普通文章那样编辑/重写/自行删除后重新发布。",
        "只有发表在RPC管理局中国Wikidot上的文章才算数。",
        "你可以且仅限于提交RPC，故事。",
        "本次比赛禁止提交“搞笑”页面。",
        "允许合著！只要给作品打上“合著”标签，并且在评论区留下参与合著的人员。",
        "只要它们从未发布到维基，就允许使用预先存在的草稿。",
        "必须与RPC管理局的世界有关！可以不需要出现异常，但必须是RPC管理局世界中才会发生的事。",
        "最重要的：和其它文档一样，你需要将你的作品提前发到草稿区得到其它用户的讨论。",
      ],
      prizes: [
        "获胜规则：十分残酷，只有处于3.8星及以上，并且投票人数最多的文档才具备排名及获胜资格。",
        "奖金池：200元",
        "故事冠军：50%",
        "RPC冠军：50%",
        "次级奖金池：100元",
        "总排名第二：50%",
        "总排名第三：50%",
        "冠军奖励：总排名第一：Devil May Cry 5或 200元现金奖励",
      ],
      awards: [
        { place: "冠军", title: "", authors: ["readeiier"], rating: "", votes: "" },
      ],
      notes: [
        "时间偏差：作品提交日期与提交截止日期允许产生半个小时之内的偏差。",
        "Q：如何发表一篇RPC参赛文章？A：中国分部的RPC编号为RPC-CN-XXX，在RPC-CN系列I页面选择除001及已经占用之外的编号即可。别忘记打上“RPC”标签喔。",
        "Q：我想提交001提案？A：如果你想提交一份001提案？请将你的网址重新命名为RPC-CN-001-X，X为从1开始的编号。打个比方，有人写了RPC-CN-001-1，你就需要把你写的RPC-CN-001的网址更改成RPC-CN-001-2。与SCP基金会的提案不同，RPC系列提案并不是以“XXX的提案”为名，你可以任意选择一个名称。",
        "Q：我想写故事！A：为你的作品打上“故事”标签。",
        "Q：除此之外呢？A：所有的文章都要加上“原创”和“拓荒竞赛”两个标签！",
      ],
    },
    summary: "欢迎来到管理局“2019年拓荒竞赛”页面，本竞赛由人力资源科支持。",
  },
  {
    id: "logo-contest-2019",                             // 竞赛页 /logo-contest-2019
    name: "2019年中国分部logo竞赛",
    start: "2019-02-28",
    end: "2019-03-28",
    tags: ["logo竞赛"],
    detail: {
      submitOpen: "2019-02-28 00:00",
      submitClose: "2019-03-28 00:00",
      voteClose: "",
      theme: "分部LOGO设计",
      type: "艺作",
      intro: "",
      introItalic: false,
      rules: [
        "本次竞赛获胜者设计的LOGO将暂时作为RPC中国分部的官方LOGO，直到下次竞赛开始。",
        "参加此次竞赛的作品必须将版权以CC BY-SA协议发布。",
        "参赛作品将归因为RPC管理局中国社区。",
        "你可以发布多个作品。",
        "对于优胜者的评选将通过整个RPC社区的意见决定。",
        "优质参赛者的LOGO可能在每个月的1日当天得到展示。",
        "更多规则将会在之后补充。",
      ],
      prizes: [
        "除此之外，第一名将获得150元人民币，第二名将获得50元人民币。",
      ],
      awards: [
        { place: "并列亚军", title: "", authors: ["Etinjat", "breaddddd"], rating: "", votes: "" },
      ],
      notes: [
      ],
    },
    summary: "本次竞赛获胜者设计的LOGO将暂时作为RPC中国分部的官方LOGO，直到下次竞赛开始。",
  },
];
/* ---------- 纯函数（配置规整 + 阶段判定；不依赖 DOM，便于离线核对） ---------- */
function isoOk(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v == null ? "" : v)); }

/** 日差（UTC 零点对齐，避免夏令时/时区噪声）。 */
function dayDiff(fromIso, toIso) {
  return Math.round((Date.parse(toIso + "T00:00:00Z") - Date.parse(fromIso + "T00:00:00Z")) / 86400000);
}

import { quoteFilter } from "/shared/search.js";

/** #rrggbb → rgba(r, g, b, a)：描边用配置色压一点透明度，深色 / 浅色主题下都不刺眼。 */
export function rgbaOf(hex, alpha) {
  const h = String(hex).replace("#", "");
  const n = parseInt(h, 16);
  return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + alpha + ")";
}

/** 明细页内容规整：detail 整块可缺；坏日期 / 坏奖项一律忽略并进 warnings。 */
function normalizeDetail(raw, key, warnings) {
  const d = (raw && typeof raw === "object") ? raw : {};
  /* 赛程时间戳：`YYYY-MM-DD`（只到日）或 `YYYY-MM-DD HH:MM[:SS]`（北京时间）。
   * **分钟为 59 的补成 59 秒**——站上的截止时间指的就是那个分钟的最后一刻，
   * 23:59 与 23:59:59 不能混为一谈；其余补 :00。归一后统一是 `YYYY-MM-DD HH:MM:SS`。 */
  const stampOrEmpty = (name) => {
    const v = d[name];
    if (v == null || v === "") return "";
    const s = String(v).trim().replace("T", " ");
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m || Number.isNaN(Date.parse(m[1] + "-" + m[2] + "-" + m[3] + "T00:00:00+08:00"))) {
      warnings.push(key + " 的detail." + name + " 不是「YYYY-MM-DD」或「YYYY-MM-DD HH:MM」（已忽略：" + s + "）");
      return "";
    }
    const date = m[1] + "-" + m[2] + "-" + m[3];
    if (m[4] == null) return date;                                  // 只到日：原样留，页面按整天处理
    const hh = String(m[4]).padStart(2, "0");
    const ss = m[6] != null ? m[6] : (m[5] === "59" ? "59" : "00");
    return date + " " + hh + ":" + m[5] + ":" + ss;
  };
  const strList = (v) => (Array.isArray(v) ? v : [])
    .map((x) => String(x == null ? "" : x).trim()).filter(Boolean);
  const awards = (Array.isArray(d.awards) ? d.awards : []).map((a) => {
    const s = (a && typeof a === "object") ? a : {};
    return {
      place: String(s.place == null ? "" : s.place).trim(),
      title: String(s.title == null ? "" : s.title).trim(),
      authors: strList(s.authors),
      rating: String(s.rating == null ? "" : s.rating).trim(),
      votes: String(s.votes == null ? "" : s.votes).trim(),
    };
  }).filter((a) => a.place || a.title);
  return {
    submitOpen: stampOrEmpty("submitOpen"),
    submitClose: stampOrEmpty("submitClose"),
    voteClose: stampOrEmpty("voteClose"),
    theme: String(d.theme == null ? "" : d.theme).trim(),
    type: String(d.type == null ? "" : d.type).trim(),
    intro: String(d.intro == null ? "" : d.intro),
    introItalic: d.introItalic === true,
    rules: strList(d.rules),
    prizes: strList(d.prizes),
    awards,
    notes: strList(d.notes),
  };
}

/** 配置规整 + 校验：站务维护入口不能静默——坏配置一律进 warnings（页面顶部 note-bar）。
 *  返回 { contests, warnings }；不改动 CONTESTS_CONFIG 本身。 */
export function normalizeConfig(raw) {
  const warnings = [];
  const seen = new Set();
  const contests = [];
  const list = Array.isArray(raw) ? raw : [];
  list.forEach((c, i) => {
    const src = c || {};
    const at = "第 " + (i + 1) + " 条配置";
    const id = String(src.id == null ? "" : src.id).trim();
    const name = String(src.name == null ? "" : src.name).trim();
    const key = id || "contest-" + (i + 1);
    if (!id) warnings.push(at + "缺少id（已用 " + key + " 占位）");
    if (id && seen.has(id)) warnings.push(at + "的id（" + id + "）与前面重复");
    seen.add(key);
    if (!name) warnings.push(key + " 缺少name");
    const tags = (Array.isArray(src.tags) ? src.tags : [])
      .map((t) => String(t == null ? "" : t).trim()).filter(Boolean);
    if (!tags.length) warnings.push(key + " 没有可用标签（tags为空）：该竞赛不查询作品");
    const start = isoOk(src.start) ? String(src.start) : "";
    const end = isoOk(src.end) ? String(src.end) : "";
    if (src.start && !start) warnings.push(key + " 的start不是YYYY-MM-DD（已忽略：" + String(src.start) + "）");
    if (src.end && !end) warnings.push(key + " 的end不是YYYY-MM-DD（已忽略：" + String(src.end) + "）");
    if ((start && !end) || (!start && end)) warnings.push(key + " 只填了start / end之一：按常驻处理（无倒计时）");
    if (start && end && start > end) warnings.push(key + " 的start晚于end（配置无效：按常驻处理，无倒计时）");
    let sortKey = String(src.sort == null ? "rating" : src.sort);
    if (sortKey !== "rating" && sortKey !== "date") {
      warnings.push(key + " 的sort（" + sortKey + "）未知：按rating处理");
      sortKey = "rating";
    }
    // 可选视觉字段：#rrggbb 之外的写法一律忽略并进 warnings（配置入口不能静默）
    const accentRaw = String(src.accent == null ? "" : src.accent);
    const accent = /^#[0-9a-fA-F]{6}$/.test(accentRaw) ? accentRaw : "";
    if (accentRaw && !accent) warnings.push(key + " 的accent不是 #rrggbb（已忽略：" + accentRaw + "）");
    const tintRaw = String(src.tint == null ? "" : src.tint);
    const tint = /^#[0-9a-fA-F]{6}$/.test(tintRaw) ? tintRaw : "";
    if (tintRaw && !tint) warnings.push(key + " 的tint不是 #rrggbb（已忽略：" + tintRaw + "）");
    const posRaw = String(src.imagePos == null ? "" : src.imagePos).trim();
    const imagePos = ["top", "center", "bottom"].includes(posRaw) ? posRaw : "top";
    if (posRaw && posRaw !== imagePos) warnings.push(key + " 的imagePos（" + posRaw + "）未知：按top处理（可用top / center / bottom）");
    contests.push({
      id: key,
      name: name || "（未命名竞赛）",
      detail: normalizeDetail(src.detail, key, warnings),
      image: String(src.image == null ? "" : src.image),
      imagePos,
      accent,
      tint: tint || accent,
      start,
      end,
      timed: Boolean(start && end && start <= end),   // 只有完整且合法的起止才参与倒计时
      tags,
      summary: String(src.summary == null ? "" : src.summary),
      summaryItalic: src.summaryItalic === true,   // 引文式摘要 → 斜体
      sort: sortKey,
      workTag: tags[0] || "",
      works: [],
      worksState: tags.length ? "idle" : "notag",
      total: null,
      phase: { key: "standing", label: "常驻", clock: "" },   // data() 里按北京日界首帧填好
    });
  });
  return { contests, warnings };
}

/** 阶段与倒计时（北京日界；文案一律不含「今天 / 昨天」）：
 *  未开始 → 距开始 N 天（N = start - today）；进行中 → 剩余 N 天（含当日，N = end - today + 1）；
 *  已结束 → 已结束 N 天（N = today - end）；无完整 / 合法起止 → 常驻（无倒计时）。 */
export function contestPhase(c, today) {
  if (!c.timed) return { key: "standing", label: "常驻", clock: "无倒计时" };
  if (today < c.start) return { key: "upcoming", label: "未开始", clock: "距开始 " + dayDiff(today, c.start) + " 天" };
  if (today > c.end) return { key: "ended", label: "已结束", clock: "已结束 " + dayDiff(c.end, today) + " 天" };
  return { key: "running", label: "进行中", clock: "剩余 " + (dayDiff(today, c.end) + 1) + " 天" };
}
const CONFIG = normalizeConfig(CONTESTS_CONFIG);

/** 规整后的竞赛列表（坏配置逐条进 CONTEST_WARNINGS；显示由页面负责）。 */
export const CONTESTS = CONFIG.contests;
/** 配置校验警告（页面顶部 note-bar 用；空数组 = 配置干净）。 */
export const CONTEST_WARNINGS = CONFIG.warnings;

/** 按 id（= 竞赛页 slug）取一场竞赛；找不到返回 null。 */
export function contestById(id) {
  const key = String(id == null ? "" : id).trim();
  return CONTESTS.find((c) => c.id === key) || null;
}

/** 某场竞赛「参赛作品」的过滤条件（两个页面共用；调用方自行套 withPageStatus）。
 *  第一条按该竞赛标签过滤，后两条排除竞赛页本身（见 HUB_MARKS 的说明）。 */
export function contestWorkFilter(c) {
  const conds = [];
  if (c && c.workTag) conds.push('tags = "' + quoteFilter(c.workTag) + '"');
  HUB_MARKS.forEach((m) => conds.push('NOT tags = "' + quoteFilter(m) + '"'));
  return conds;
}
