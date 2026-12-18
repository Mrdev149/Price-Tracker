const CLIENT_ERROR_MESSAGES = new Map([
  [400, 'Bad request'],
  [404, 'Not found'],
  [409, 'Conflict'],
  [413, 'Payload too large'],
  [429, 'Too many requests'],
])

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    return next(error)
  }

  const candidateStatus = Number(error.statusCode ?? error.status)
  const status =
    Number.isInteger(candidateStatus) &&
    candidateStatus >= 400 &&
    candidateStatus <= 599
      ? candidateStatus
      : 500
  const message =
    status < 500
      ? typeof error.safeMessage === 'string'
        ? error.safeMessage
        : (CLIENT_ERROR_MESSAGES.get(status) ?? 'Request failed')
      : 'Internal server error'

  return response.status(status).json({ error: message })
}
