import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import { config } from '../config/index.js';

const rl: FastifyPluginAsync = async (app) => {
  await app.register(rateLimit, {
    global: false,
    max: config.rateLimit.globalPerMin,
    timeWindow: '1 minute',
    cache: 10_000,
    allowList: [],
    keyGenerator: (req) => req.ip,
  });
};

export default fp(rl, { name: 'kylymba-ratelimit' });
