import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

import { DomainError } from '../../domain/errors.js';
import { GqlContextType } from '@nestjs/graphql';
import { RateLimitedError } from '../../lib/rate-limit/rate-limit.errors.js';

@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter<DomainError> {
  private readonly logger = new Logger(DomainErrorFilter.name);

  catch(exception: DomainError, host: ArgumentsHost) {
    // we ignore graphql errors and let apollo handle it, to conform to github spec
    if (host.getType<GqlContextType>() === 'graphql') throw exception;
    // A 4xx is an expected answer; a 5xx is ours to look into.
    if (exception.status >= 500) this.logger.error(exception);
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    if (exception instanceof RateLimitedError) response.set(exception.headers);
    response.status(exception.status).json({
      ...exception.details,
      statusCode: exception.status,
      error: exception.name,
      message: exception.message,
      code: exception.code,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
