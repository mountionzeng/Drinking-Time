type ShotTransitionTechnique = {
  name: string;
  purpose: string;
  cue: string;
  before: string;
  after: string;
  constraint: string;
};

export const SHOT_TRANSITION_LIBRARY = {
  hold: {
    name: "原构图停留",
    purpose: "让观众有时间看清关系，或让变化在同一空间里发生。",
    cue: "现有构图里的动作、停顿或可见区域出现变化。",
    before: "保留人物、道具和空间关系。",
    after: "机位和景别可保持，只呈现有依据的变化。",
    constraint: "靠停留就能讲清时，允许全程静止。",
  },
  hardCut: {
    name: "直接切换",
    purpose: "前一拍已交代够，下一拍要直接给观众一个新信息。",
    cue: "动作完成、话音收住，或叙事所需的停顿结束。",
    before: "留住上一拍最后需要看清的状态。",
    after: "下一画面第一眼就能认出新重点。",
    constraint: "跨空间时给方位线索；并置的因果须有依据。",
  },
  eyeline: {
    name: "视线匹配",
    purpose: "让观众跟随一个人物的注意力去发现目标。",
    cue: "人物的视线转移或停住。",
    before: "交代是谁在看和看向哪里。",
    after: "目标处于合理的视线、方向与距离。",
    constraint: "只有人物看得到且有理由看时，才使用该视点。",
  },
  reaction: {
    name: "切到反应",
    purpose: "重要的是这件事落到谁身上、带来了怎样的变化。",
    cue: "对被看见或听见的事件出现可辨认的反应。",
    before: "交代反应所对应的事件或动作。",
    after: "给读得出的表情、姿态或停顿。",
    constraint: "沿用原文或作者认可的反应，留住未说明的心理。",
  },
  action: {
    name: "动作匹配",
    purpose: "换视角后仍让观众感觉同一个动作在继续。",
    cue: "动作运行到双方都可辨认的阶段。",
    before: "保留发力、速度、手和道具的位置。",
    after: "从相接的动作阶段和屏幕方向接住。",
    constraint: "核对动作的时间、轴线和参与者，避免重做一拍。",
  },
  sound: {
    name: "声音桥",
    purpose: "让声音先引向下一处，或让上一处的声音过了切点还留一会儿。",
    cue: "下一场声源先入，或上一场声音延留。",
    before: "画面停在原本的叙事重点。",
    after: "按意图揭示声源，或让视觉变化先行。",
    constraint: "声音须有来源并留在声音轨；书分镜用可见线索或格序表达。",
  },
  graphic: {
    name: "形态匹配",
    purpose: "用可辨认的轮廓、构图位置或动势联系两个画面。",
    cue: "两帧里的形态或运动方向形成呼应。",
    before: "把呼应元素放在清楚的位置。",
    after: "匹配位置或动势，同时交代新物件或新空间。",
    constraint: "呼应应服务叙事，保持两个事物各自的身份。",
  },
  obstruction: {
    name: "遮挡切",
    purpose: "用原场景里的遮挡掩护合理的空间或视角交接。",
    cue: "真实前景短暂挡住需要接续的主体。",
    before: "保留遮挡物的位置、尺度和移动方向。",
    after: "从能解释的遮挡边缘或移动方向接出。",
    constraint: "需要可成立的遮挡过程，沿用场内已有物件。",
  },
  ellipsis: {
    name: "跳时空省略",
    purpose: "略过中间过程，让观众在下一拍发现时间或处境的改变。",
    cue: "原先的段落收住，而后果或新处境值得直接看。",
    before: "保留离开上一时刻所需的最后信息。",
    after: "用地点、光线、道具状态或人物位置标出跃迁。",
    constraint: "以故事证据为准，留意观众是否会把两处误读成同时。",
  },
} as const satisfies Record<string, ShotTransitionTechnique>;

export const SHOT_TRANSITION_PROMPT = [
  "【镜头切换提示词库】先根据全段情绪走势确定观众该在什么时候知道什么，再按相邻画面的实际证据选择。作者明确指定的拍法优先。主手法选一个，声音有依据时可作为配合。证据不足时可先保留当前构图，把尚待核对的条件说清楚。",
  ...Object.values(SHOT_TRANSITION_LIBRARY).map(technique => [
    technique.name,
    technique.purpose,
    `节拍依据 ${technique.cue}`,
    `前一画面 ${technique.before}`,
    `后一画面 ${technique.after}`,
    technique.constraint,
  ].join(" ")),
  "用一句话交代所选手法、切或停的具体落点、为什么此刻把注意力交出去、下一眼先认出什么。单帧只写该时刻可画内容。相邻两条视频之间的剪辑放在衔接说明里。",
].join("\n");
