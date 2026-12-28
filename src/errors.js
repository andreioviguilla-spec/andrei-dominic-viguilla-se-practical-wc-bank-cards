// An error whose message is safe to show to the customer.
export class AppError extends Error {
  constructor(httpStatus, code, message) {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

// The CMS gave no usable answer. For a write, the change may or may not have happened.
export class CmsUnavailableError extends Error {}
