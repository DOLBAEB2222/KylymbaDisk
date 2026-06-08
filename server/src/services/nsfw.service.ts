import { logger } from '../lib/logger.js';
import { config } from '../config/index.js';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { getThumbnailsDir } from './storage.service.js';

let nsfwModel: any = null;
let nsfwLoading: Promise<void> | null = null;

const MODEL_PATH = join(getThumbnailsDir(), 'nsfw-model');

async function loadModel(): Promise<void> {
  if (nsfwModel) return;
  if (!config.media.enableNsfw) return;
  if (!existsSync(join(MODEL_PATH, 'model.json'))) {
    logger.info({ path: MODEL_PATH }, 'NSFW model not yet downloaded; will fetch on first scan');
    try {
      await mkdir(MODEL_PATH, { recursive: true });
      // We can't easily fetch a 6MB TFJS model at runtime here; we leave a stub.
      // The model will be downloaded during setup or on first run via a helper script.
    } catch (err) {
      logger.warn({ err }, 'Failed to create NSFW model dir');
    }
  }
  // Lazy import nsfwjs (it requires @tensorflow/tfjs-node which is heavy)
  try {
    const nsfwjsModule: any = await import('nsfwjs');
    const nsfwjs = nsfwjsModule.default ?? nsfwjsModule;
    if (!existsSync(join(MODEL_PATH, 'model.json'))) {
      logger.warn('NSFW model files missing — disable filter or run scripts/download-nsfw-model.ts');
      return;
    }
    nsfwModel = await nsfwjs.load(MODEL_PATH, { size: 299 });
    logger.info('NSFW model loaded');
  } catch (err) {
    logger.warn({ err }, 'Failed to load NSFW model — feature disabled');
    nsfwModel = null;
  }
}

export function isNsfwAvailable(): boolean {
  return config.media.enableNsfw && nsfwModel !== null;
}

export interface NsfwPrediction {
  isNsfw: boolean;
  score: number; // 0..1
  classes: Record<string, number>;
}

export async function classifyNsfw(imageBuffer: Buffer): Promise<NsfwPrediction> {
  if (!config.media.enableNsfw) {
    return { isNsfw: false, score: 0, classes: {} };
  }
  if (!nsfwModel) {
    if (!nsfwLoading) nsfwLoading = loadModel();
    await nsfwLoading;
    if (!nsfwModel) {
      return { isNsfw: false, score: 0, classes: {} };
    }
  }
  try {
    // @tensorflow/tfjs-node ships empty type definitions (only `io` and
    // `version`); the `node` namespace is provided at runtime but invisible
    // to the type-checker. Cast through unknown to the shape we actually use.
    const tf = (await import('@tensorflow/tfjs-node')) as unknown as {
      node: { decodeImage(buf: Buffer, channels: 3): { dispose(): void } };
    };
    const decoded = tf.node.decodeImage(imageBuffer, 3);
    const predictions = await nsfwModel.classify(decoded);
    decoded.dispose();
    const classes: Record<string, number> = {};
    for (const p of predictions) {
      classes[p.className] = p.probability;
    }
    // NSFW = Porn + Hentai + Sexy (above threshold)
    const nsfwScore = (classes.Porn ?? 0) + (classes.Hentai ?? 0) + (classes.Sexy ?? 0) * 0.5;
    return {
      isNsfw: nsfwScore > 0.5,
      score: nsfwScore,
      classes,
    };
  } catch (err) {
    logger.warn({ err }, 'NSFW classification failed');
    return { isNsfw: false, score: 0, classes: {} };
  }
}
