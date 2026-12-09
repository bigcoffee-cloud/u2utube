const STOPWORDS = new Set(
  `a an the and or but if then else of to for in on at by from with as is are was were be been being it this that these those i you we they he she them his her their our your not no yes do does did doing done can could should would will just than too very into over under about after before up down out so such own same other more most some any each few both because while during without within again further once here there when where why how what which who whom whose all also only own not nor so than too very s t don now d ll m o re ve y ain aren couldn didn doesn hadn hasn haven isn ma mightn mustn needn shan shouldn wasn weren won wouldn video youtube watch https http www com`.split(
    /\s+/,
  ),
);

const CJK = /[\u3400-\u9fff]/;

export interface WeightedText {
  text: string;
  weight: number;
}

export function extractKeywords(parts: WeightedText[], limit = 8): string[] {
  const scores = new Map<string, number>();
  const add = (token: string, weight: number) => {
    const key = token.toLowerCase();
    if (key.length < 2 || STOPWORDS.has(key)) return;
    if (/^\d+$/.test(key)) return;
    scores.set(key, (scores.get(key) ?? 0) + weight);
  };

  for (const part of parts) {
    const text = part.text || "";
    for (const token of text.toLowerCase().match(/[a-z0-9][a-z0-9'+-]{1,}/g) ?? []) {
      add(token.replace(/^'+|'+$/g, ""), part.weight);
    }
    const chars = [...text].filter((char) => CJK.test(char));
    for (let i = 0; i < chars.length - 1; i++) {
      add(chars[i] + chars[i + 1], part.weight);
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([token]) => token);
}
