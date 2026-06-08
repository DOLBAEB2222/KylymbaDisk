import type { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../lib/errors.js';
import { ZodError } from 'zod';

const eh: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      reply.code(err.statusCode);
      return reply.send({
        error: err.code,
        message: err.message,
        details: err.details,
        requestId: req.id,
      });
    }
    if (err instanceof ZodError) {
      reply.code(400);
      return reply.send({
        error: 'VALIDATION_ERROR',
        message: 'Ошибка валидации',
        details: err.flatten(),
        requestId: req.id,
      });
    }
    if ((err as any).statusCode && (err as any).statusCode < 500) {
      const status = (err as any).statusCode;
      reply.code(status);
      return reply.send({
        error: (err as any).code ?? 'ERROR',
        message: (err as Error).message,
        requestId: req.id,
      });
    }
    if ((err as any).validation) {
      reply.code(400);
      return reply.send({
        error: 'VALIDATION_ERROR',
        message: (err as Error).message,
        details: (err as any).validation,
        requestId: req.id,
      });
    }
    req.log.error({ err }, 'Unhandled error');
    reply.code(500);
    return reply.send({
      error: 'INTERNAL_ERROR',
      message: 'Внутренняя ошибка сервера',
      requestId: req.id,
    });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.code(404);
    return reply.send({
      error: 'NOT_FOUND',
      message: 'Маршрут не найден',
      path: req.url,
    });
  });
};

export default fp(eh, { name: 'kylymba-errors' });
