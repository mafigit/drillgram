/** How the corpus of scenes measures a text (corpus.spec.ts): 0.6 of its font's size a character. */
export const CORPUS_MEASURE = (text: string, font: string) => text.length * Number(/([\d.]+)px/.exec(font)![1]) * 0.6
