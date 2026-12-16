import { HuggingFaceService } from './huggingface';
import { embedMany, embed } from 'ai';
import { google } from '@ai-sdk/google';

export type AIProvider = 'huggingface' | 'gemini';

export interface IngestionEmbeddingsResult {
  embeddings: number[][];
  provider: AIProvider;
}

export class AIRouter {
  /**
   * Used during repo ingestion.
   * Prioritizes Google Gemini, falls back to Hugging Face if Gemini fails and HF_TOKEN is configured.
   */
  static async generateIngestionEmbeddings(texts: string[]): Promise<IngestionEmbeddingsResult> {
    try {
      // 1. Try Primary Provider (Gemini)
      // Gemini's gemini-embedding-001 outputs 3072 dimensions
      const { embeddings } = await embedMany({
        model: google.textEmbeddingModel('gemini-embedding-001'),
        values: texts,
      });
      return {
        embeddings,
        provider: 'gemini',
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!process.env.HF_TOKEN) {
        throw error;
      }

      console.warn(`[AI Router] Primary embedding provider (Gemini) failed (${msg}). Falling back to Hugging Face...`);
      const embeddings = await HuggingFaceService.generateEmbeddings(texts);
      return {
        embeddings,
        provider: 'huggingface',
      };
    }
  }

  /**
   * Used during chat querying.
   * MUST strictly use the provider that was used to ingest the repo.
   */
  static async generateQueryEmbedding(text: string, provider: AIProvider): Promise<number[]> {
    if (provider === 'huggingface') {
      try {
        return await HuggingFaceService.generateEmbedding(text);
      } catch (error: any) {
        console.error(`[AI Router] HF Embedding failed during query for HF-bound repo:`, error.message);
        throw new Error('PROVIDER_DOWN'); // Custom error code to trigger graceful failure in chat route
      }
    } else if (provider === 'gemini') {
      try {
        const { embedding } = await embed({
          model: google.textEmbeddingModel('gemini-embedding-001'),
          value: text,
        });
        return embedding;
      } catch (error: any) {
        console.error(`[AI Router] Gemini Embedding failed during query for Gemini-bound repo:`, error.message);
        throw new Error('PROVIDER_DOWN');
      }
    }

    throw new Error(`Unknown provider: ${provider}`);
  }
}
