export interface FimTemplate {
  prefix: string
  suffix: string
  middle: string
}

export const FIM_TEMPLATES: Record<string, FimTemplate> = {
  codestral: { prefix: '<PRE>', suffix: '<SUF>', middle: '<MID>' },
  qwen: { prefix: '<|fim_prefix|>', suffix: '<|fim_suffix|>', middle: '<|fim_middle|>' },
  deepseek: { prefix: '<｜fim▁begin｜>', suffix: '<｜fim▁hole｜>', middle: '<｜fim▁end｜>' },
}

export function getFimTemplate(model: string): FimTemplate {
  const lower = model.toLowerCase()
  if (lower.includes('codestral')) return FIM_TEMPLATES.codestral
  if (lower.includes('qwen')) return FIM_TEMPLATES.qwen
  if (lower.includes('deepseek-coder')) return FIM_TEMPLATES.deepseek
  return FIM_TEMPLATES.qwen
}

export interface FimPromptInput {
  schemaContext: string
  beforeCursor: string
  afterCursor: string
}

export function buildFimPrompt(input: FimPromptInput, model: string): { system: string, user: string } {
  const fim = getFimTemplate(model)
  const system = `You are a SQL autocomplete assistant. Complete the SQL query that fits between the prefix and suffix below. Use only the tables and columns listed in the schema. Return raw SQL only — no markdown, no backticks, no explanation.`
  const user = `Available schema (only these tables and columns exist):
${input.schemaContext}

${fim.prefix}${input.beforeCursor}${fim.suffix}${input.afterCursor}${fim.middle}`
  return { system, user }
}

export function cleanCompletion(text: string): string {
  return text
    .replace(/^```sql\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
}
