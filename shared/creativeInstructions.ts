/** Separate actionable clauses from discussion before interpreting a setting. */
export function creativeInstructionClauses(text: string, scope: "history" | "round" | "correction") {
  const clauses: string[] = [];
  let trial = false;
  for (const sentence of text.match(/[^。；;！!\n？?]+[？?]?/gu) ?? []) {
    if (/待核实|记不清|不确定|没有依据|can't confirm/iu.test(sentence)) continue;
    if (/[，,]\s*(?:你觉得(?:呢|如何|怎么样)?|可以吗|行吗|行不行|好吗|好不好|合适吗|怎么样|效果如何)[？?]?$/u.test(sentence.trim())) continue;
    let hypothetical = false;
    for (const part of sentence.split(/[，,]/u)) {
      let clause = part.trim();
      if (!clause) continue;
      // An explicit change of subject can end a preceding example or experiment.
      if (/^(?:但(?:是)?|不过|正式(?:决定|确定))/u.test(clause)) {
        hypothetical = false;
        trial = false;
        clause = clause.replace(/^(?:但是|但|不过)/u, "").trim();
      }
      if (/^(?:以后|后续|从现在起)/u.test(clause)) trial = false;
      if (/如果|假如|假设|比如|例如|举例|打个比方|要是|或许|也许|建议|考虑一下|可以考虑/u.test(clause)) hypothetical = true;
      if (/试(?:试|一下|一试|试看)|^(?:这次|这一轮|本轮|这回)|仅(?:限|用于)(?:这|本)|只(?:限|在|用于|用在|改|用)(?:这|本)(?:一)?(?:次|轮|张|镜)/u.test(clause)) trial = true;
      if (hypothetical || (scope !== "round" && trial)) continue;
      if (/[？?]|是否|会不会|要不要|能不能|可不可以|怎么样|如何|[吗么呢]$/u.test(clause)) continue;
      if (scope !== "correction" && /(?:不要|别|不想|无需|不用|禁止|不准|不必|不需要|不希望|暂不|不再)(?:再|把|将|让|去|调整|改|换|用|做|动|调|设|变|是|画|试)|^(?:请|也|先)?(?:不要|别|不用|不必)|(?:画幅|画风|风格|人物|光线|灯光|时间)(?:先)?(?:不动|不变|照旧|不改|不换)/u.test(clause)) continue;
      if (scope === "round" && trial)
        clause = clause.replace(/^(?:(?:这|本)(?:一)?(?:次|轮))?(?:只|先)?试(?:试|一下|一试|试看)/u, "").trim();
      if (clause) clauses.push(clause);
    }
  }
  return clauses;
}
