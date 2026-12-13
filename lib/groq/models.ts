// Groq retires models without warning in the app: llama-3.1-8b-instant began returning 404,
// which silently turned every report into a fallback. Override with env vars if it recurs.
export const MODELS = {
  classify: process.env.GROQ_MODEL_CLASSIFY || 'openai/gpt-oss-20b',
  analysis: process.env.GROQ_MODEL_ANALYSIS || 'openai/gpt-oss-120b',
} as const

export function modelForPass(passName: string): string {
  return passName === 'pass1_classify' ? MODELS.classify : MODELS.analysis
}
