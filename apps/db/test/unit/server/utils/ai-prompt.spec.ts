import { describe, expect, it } from 'vitest'
import { buildFimPrompt, cleanCompletion, FIM_TEMPLATES, getFimTemplate } from '../../../../server/utils/ai-prompt'

describe('getFimTemplate', () => {
  it('returns Codestral template for Codestral models', () => {
    expect(getFimTemplate('mistralai/codestral-2508')).toEqual(FIM_TEMPLATES.codestral)
    expect(getFimTemplate('mistralai/codestral-2501')).toEqual(FIM_TEMPLATES.codestral)
    expect(getFimTemplate('Codestral')).toEqual(FIM_TEMPLATES.codestral)
  })

  it('returns Qwen template for Qwen models', () => {
    expect(getFimTemplate('qwen/qwen-2.5-coder-32b-instruct')).toEqual(FIM_TEMPLATES.qwen)
    expect(getFimTemplate('qwen/qwen-2.5-coder-7b-instruct')).toEqual(FIM_TEMPLATES.qwen)
    expect(getFimTemplate('Qwen3-Coder')).toEqual(FIM_TEMPLATES.qwen)
  })

  it('returns DeepSeek template for DeepSeek Coder models', () => {
    expect(getFimTemplate('deepseek/deepseek-coder-v2')).toEqual(FIM_TEMPLATES.deepseek)
  })

  it('defaults to Qwen template for unknown models', () => {
    expect(getFimTemplate('some/other-model')).toEqual(FIM_TEMPLATES.qwen)
  })
})

describe('buildFimPrompt', () => {
  it('wraps prefix and suffix in FIM tokens for Codestral', () => {
    const { system, user } = buildFimPrompt({
      schemaContext: 'users:id,name',
      beforeCursor: 'SELECT * ',
      afterCursor: ' FROM users',
    }, 'mistralai/codestral-2508')

    expect(system).toContain('SQL autocomplete assistant')
    expect(user).toContain('users:id,name')
    expect(user).toContain('<PRE>SELECT * <SUF> FROM users<MID>')
  })

  it('wraps prefix and suffix in FIM tokens for Qwen', () => {
    const { user } = buildFimPrompt({
      schemaContext: 'users:id,name',
      beforeCursor: 'SELECT * ',
      afterCursor: ' FROM users',
    }, 'qwen/qwen-2.5-coder-32b-instruct')

    expect(user).toContain('<|fim_prefix|>SELECT * <|fim_suffix|> FROM users<|fim_middle|>')
  })
})

describe('cleanCompletion', () => {
  it('strips SQL markdown fence', () => {
    expect(cleanCompletion('```sql\nSELECT id\n```')).toBe('SELECT id')
  })

  it('strips generic markdown fence', () => {
    expect(cleanCompletion('```\nSELECT id\n```')).toBe('SELECT id')
  })

  it('trims whitespace', () => {
    expect(cleanCompletion('  SELECT id  ')).toBe('SELECT id')
  })

  it('returns empty string for empty input', () => {
    expect(cleanCompletion('')).toBe('')
  })
})
