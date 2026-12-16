import OpenAI from 'openai'

export const DEFAULT_OPENROUTER_EMBEDDING_MODEL = 'openai/text-embedding-3-small'
const OPENROUTER_EMBEDDINGS_URL = 'https://openrouter.ai/api/v1/embeddings'

export interface CorpusEmbedder {
  provider: 'openrouter' | 'openai'
  model: string
  embedBatch(inputs: string[]): Promise<number[][]>
}

async function embedWithOpenRouterBatch(
  apiKey: string,
  model: string,
  inputs: string[],
  maxRetries = 2,
): Promise<number[][]> {
  let attempt = 0
  while (true) {
    try {
      const response = await fetch(OPENROUTER_EMBEDDINGS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-OpenRouter-Title': 'LegalLens',
        },
        body: JSON.stringify({
          model,
          input: inputs,
          provider: {
            zdr: true,
            data_collection: 'deny',
          },
        }),
        signal: AbortSignal.timeout(30_000),
      })

      if (!response.ok) {
        const text = await response.text().catch(() => '')
        const statusErr = new Error(`OpenRouter embeddings returned HTTP ${response.status}: ${text.slice(0, 200)}`)
        if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
          throw statusErr
        }
        throw statusErr
      }

      const payload = (await response.json()) as {
        data?: Array<{ index?: number; embedding?: number[] }>
      }
      const rows = payload.data
      if (!Array.isArray(rows) || rows.length !== inputs.length) {
        throw new Error('OpenRouter embeddings returned an unexpected vector count')
      }

      const vectors: number[][] = new Array(inputs.length)
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]
        const idx = typeof row?.index === 'number' ? row.index : i
        if (!Array.isArray(row?.embedding) || row.embedding.length !== 1536) {
          throw new Error('OpenRouter returned an embedding incompatible with 1536 dimensions')
        }
        vectors[idx] = row.embedding
      }
      return vectors
    } catch (error) {
      attempt += 1
      if (attempt > maxRetries) throw error
      const delayMs = 500 * (2 ** (attempt - 1))
      console.warn(`  OpenRouter embedding batch failed (attempt ${attempt}/${maxRetries}); retrying in ${delayMs}ms...`)
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
}

async function embedWithOpenAiBatch(
  openai: OpenAI,
  model: string,
  inputs: string[],
  maxRetries = 2,
): Promise<number[][]> {
  let attempt = 0
  while (true) {
    try {
      const response = await openai.embeddings.create({
        model,
        input: inputs,
      })
      return response.data.map((item) => item.embedding)
    } catch (error) {
      attempt += 1
      if (attempt > maxRetries) throw error
      const delayMs = 500 * (2 ** (attempt - 1))
      console.warn(`  OpenAI embedding batch failed (attempt ${attempt}/${maxRetries}); retrying in ${delayMs}ms...`)
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
}

export function createCorpusEmbedder(env: NodeJS.ProcessEnv = process.env): CorpusEmbedder {
  const openRouterKey = env.OPENROUTER_API_KEY?.trim()
  if (openRouterKey) {
    const model = env.OPENROUTER_EMBEDDING_MODEL?.trim() || DEFAULT_OPENROUTER_EMBEDDING_MODEL
    return {
      provider: 'openrouter',
      model,
      embedBatch: (inputs: string[]) => embedWithOpenRouterBatch(openRouterKey, model, inputs),
    }
  }

  const openaiKey = env.OPENAI_API_KEY?.trim()
  if (openaiKey) {
    const model = 'text-embedding-3-small'
    const openai = new OpenAI({ apiKey: openaiKey })
    return {
      provider: 'openai',
      model,
      embedBatch: (inputs: string[]) => embedWithOpenAiBatch(openai, model, inputs),
    }
  }

  throw new Error('Missing required environment variable: OPENROUTER_API_KEY (or legacy OPENAI_API_KEY)')
}
