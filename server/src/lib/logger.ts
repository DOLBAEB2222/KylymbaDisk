import pino from 'pino';
import { config } from '../config/index.js';

const transport = config.isProduction
  ? undefined
  : pino.transport({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss.l',
        ignore: 'pid,hostname,req,res,responseTime,reqId',
        singleLine: false,
      },
    });

export const logger = pino(
  {
    level: config.logging.level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.totpSecret',
        '*.sessionSecret',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
    base: {
      service: 'kylymba-disk',
      env: config.env,
    },
  },
  transport,
);

export type Logger = typeof logger;
