import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CheckInRuleError } from '@platform/shared';

/** Turns domain-rule and database errors into clear HTTP responses. */
@Catch(CheckInRuleError, Prisma.PrismaClientKnownRequestError)
export class DomainErrorFilter implements ExceptionFilter {
  catch(err: CheckInRuleError | Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof CheckInRuleError) {
      return res.status(HttpStatus.CONFLICT).json({ statusCode: 409, code: err.code, message: err.message });
    }
    if (err.code === 'P2002') {
      return res.status(HttpStatus.CONFLICT).json({
        statusCode: 409,
        code: 'DUPLICATE',
        message: `A record with this ${String((err.meta?.target as string[] | undefined)?.join(', ') ?? 'value')} already exists.`,
      });
    }
    if (err.code === 'P2025') {
      return res.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, code: 'NOT_FOUND', message: 'Record not found.' });
    }
    if (err.code === 'P2003') {
      return res
        .status(HttpStatus.BAD_REQUEST)
        .json({ statusCode: 400, code: 'INVALID_REFERENCE', message: 'A linked record does not exist.' });
    }
    return res.status(500).json({ statusCode: 500, message: 'Database error.' });
  }
}
