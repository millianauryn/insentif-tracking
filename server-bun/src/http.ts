export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message: string, code = 'VALIDATION_ERROR') => new ApiError(400, code, message);
export const unauthorized = (code = 'AUTH_MISSING', message = 'Authentication required') => new ApiError(401, code, message);
export const forbidden = (code = 'AUTH_FORBIDDEN', message = 'Insufficient permissions') => new ApiError(403, code, message);
export const notFound = (message = 'Not found') => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);
export const unprocessable = (message: string, code = 'VALIDATION_ERROR') => new ApiError(422, code, message);
export const serverError = (message = 'Internal server error') => new ApiError(500, 'SERVER_ERROR', message);

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}
